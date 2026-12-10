import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  LabSimulationState,
  stepLabPhysics,
} from '../simulation/circuitPhysics';
import {
  createArduinoMegaTexture,
  createCncShieldPcbTexture,
  createEsdMatTexture,
  createPsuLabelTexture,
  drawBenchScopeCanvas,
  drawOledCanvas,
} from './proceduralTextures';

export type CameraPreset = 'overview' | 'arm' | 'electronics' | 'scope' | 'human';

export interface SceneCallbacks {
  onSelectComponent: (componentId: string, label: string, detail: string) => void;
  onToggleEStop: () => void;
  onToggleCapacitor: (axis: 'X' | 'Y') => void;
  onAdjustVref: (axis: 'X' | 'Y', delta: number) => void;
  onHudSync: () => void;
}

export interface RoboticsSceneHandle {
  setCameraPreset: (preset: CameraPreset) => void;
  dispose: () => void;
}

interface WirePulseRoute {
  curve: THREE.CatmullRomCurve3;
  tubeMat: THREE.MeshStandardMaterial;
  beads: THREE.Mesh[];
  kind: 'x_step' | 'y_step' | 'servo_pwm' | 'power_24v' | 'i2c';
  baseColor: number;
}

// Pre-allocated math helpers for zero-GC render loop
const _vec3 = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _pointer = new THREE.Vector2();

const CAMERA_PRESETS: Record<CameraPreset, { pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { pos: [0.4, 5.8, 7.6], target: [0.2, 0.7, 0.2] },
  arm: { pos: [-2.2, 3.6, 4.2], target: [-1.7, 1.55, 0.3] },
  electronics: { pos: [2.2, 3.1, 3.1], target: [2.15, 0.35, 0.75] },
  scope: { pos: [3.2, 2.7, 1.4], target: [3.15, 0.9, -2.0] },
  human: { pos: [0.8, 2.6, 5.2], target: [0.8, 0.35, 2.55] },
};

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

export function initRobotics3DScene(
  container: HTMLElement,
  stateRef: { current: LabSimulationState },
  callbacks: SceneCallbacks
): RoboticsSceneHandle {
  const isSoftwareGl = detectSoftwareWebGL();
  const width = Math.max(300, container.clientWidth);
  const height = Math.max(300, container.clientHeight);

  const renderer = new THREE.WebGLRenderer({
    antialias: !isSoftwareGl,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = !isSoftwareGl;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x090d12);
  scene.fog = new THREE.FogExp2(0x090d12, 0.032);

  // Studio environment reflections for aluminum heatsinks, brass trimpots, copper traces
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  scene.environment = pmremGenerator.fromScene(roomEnv, 0.04).texture;
  roomEnv.dispose();
  pmremGenerator.dispose();

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 60);
  camera.position.set(...CAMERA_PRESETS.overview.pos);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !isSoftwareGl;
  controls.dampingFactor = 0.06;
  controls.minDistance = 2.0;
  controls.maxDistance = 15.0;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.target.set(...CAMERA_PRESETS.overview.target);

  // Camera transition state (damped, cancelled if user interacts)
  let cameraTransitionActive = false;
  _targetCamPos.copy(camera.position);
  _targetLookAt.copy(controls.target);

  controls.addEventListener('start', () => {
    cameraTransitionActive = false;
  });

  // 3-Point Studio Lighting Rig (<= 3 shadow casters)
  const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.72);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.85);
  keyLight.position.set(4.5, 8.5, 5.5);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = 22;
  keyLight.shadow.camera.left = -7.5;
  keyLight.shadow.camera.right = 7.5;
  keyLight.shadow.camera.top = 6;
  keyLight.shadow.camera.bottom = -6;
  keyLight.shadow.bias = -0.0005;
  keyLight.shadow.normalBias = 0.02;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.9);
  rimLight.position.set(-6, 4.5, -5.5);
  scene.add(rimLight);

  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  // Shared PBR Materials
  const anodizedBlackMat = new THREE.MeshStandardMaterial({
    color: 0x161b22,
    roughness: 0.42,
    metalness: 0.75,
  });
  const brushedAlumMat = new THREE.MeshPhysicalMaterial({
    color: 0xcbd5e1,
    roughness: 0.22,
    metalness: 0.92,
    clearcoat: 0.1,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.35,
    metalness: 0.85,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.2,
    metalness: 0.92,
  });
  const copperMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    roughness: 0.28,
    metalness: 0.88,
  });
  const plasticDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.65,
    metalness: 0.08,
  });
  const redCapMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.38,
    metalness: 0.12,
  });

  // Track clickable meshes for Raycaster
  const clickables: THREE.Object3D[] = [];
  const registerClickable = (
    mesh: THREE.Object3D,
    id: string,
    label: string,
    detail: string,
    action?: () => void
  ) => {
    mesh.userData = { componentId: id, label, detail, action };
    mesh.layers.enable(1);
    clickables.push(mesh);
  };

  // =========================================================================
  // 1. ESD ANTI-STATIC WORKBENCH (Flush at y = 0)
  // =========================================================================
  const benchGroup = new THREE.Group();
  const deskBase = new THREE.Mesh(
    new THREE.BoxGeometry(13.6, 0.32, 8.6),
    new THREE.MeshStandardMaterial({ color: 0x0b1016, roughness: 0.78, metalness: 0.2 })
  );
  deskBase.position.y = -0.18;
  deskBase.receiveShadow = true;
  benchGroup.add(deskBase);

  const esdTex = createEsdMatTexture(maxAniso);
  const esdMatSurface = new THREE.Mesh(
    new THREE.BoxGeometry(12.8, 0.04, 7.8),
    new THREE.MeshStandardMaterial({
      map: esdTex,
      roughness: 0.72,
      metalness: 0.06,
    })
  );
  esdMatSurface.position.y = -0.02;
  esdMatSurface.receiveShadow = true;
  benchGroup.add(esdMatSurface);

  // ESD Grounding snap on front-left corner
  const groundSnap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.04, 24), brassMat);
  groundSnap.position.set(-5.8, 0.02, 3.4);
  benchGroup.add(groundSnap);
  scene.add(benchGroup);

  // =========================================================================
  // 2. 3D ARTICULATED ROBOTIC ARM (NEMA 17 X/Y + MG996R SERVO + LIMIT SWITCHES)
  // =========================================================================
  const armBasePos = new THREE.Vector3(-1.75, 0, 0.35);
  const armRoot = new THREE.Group();
  armRoot.position.copy(armBasePos);
  scene.add(armRoot);

  // Heavy CNC Machined Base Plate
  const armBasePlate = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.15, 0.14, 36),
    anodizedBlackMat
  );
  armBasePlate.position.y = 0.07;
  armBasePlate.castShadow = true;
  armBasePlate.receiveShadow = true;
  armRoot.add(armBasePlate);

  // Base mounting bolts (6 bolts)
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI * 2) / 6;
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.05, 6), brushedAlumMat);
    bolt.position.set(Math.cos(ang) * 0.92, 0.15, Math.sin(ang) * 0.92);
    armRoot.add(bolt);
  }

  // NEMA 17 X-Axis Stepper Motor mounted under/beside base
  const createNema17 = (labelId: string, title: string, desc: string): { group: THREE.Group; shaft: THREE.Group } => {
    const grp = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.46), anodizedBlackMat);
    body.position.y = 0.26;
    body.castShadow = true;
    grp.add(body);

    const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.08, 0.47), brushedAlumMat);
    topCap.position.y = 0.49;
    grp.add(topCap);

    const botCap = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.07, 0.47), brushedAlumMat);
    botCap.position.y = 0.035;
    grp.add(botCap);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 24), brushedAlumMat);
    collar.position.y = 0.55;
    grp.add(collar);

    // 4 Corner M3 bolts
    [
      [-0.18, -0.18],
      [0.18, -0.18],
      [-0.18, 0.18],
      [0.18, 0.18],
    ].forEach(([bx, bz]) => {
      const m3 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 10), brushedAlumMat);
      m3.position.set(bx, 0.54, bz);
      grp.add(m3);
    });

    const shaft = new THREE.Group();
    shaft.position.y = 0.57;
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 16), brushedAlumMat);
    pin.position.y = 0.11;
    shaft.add(pin);
    // Visible orange rotor tick to clearly see every 1.8° / microstep
    const tick = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.03, 0.03),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4 })
    );
    tick.position.set(0.05, 0.18, 0);
    shaft.add(tick);
    grp.add(shaft);

    registerClickable(body, labelId, title, desc);
    return { group: grp, shaft };
  };

  const nemaX = createNema17(
    'nema_x',
    'NEMA 17 Step Motor (X Ekseni — Gövde)',
    '1.8°/adım (200 adım/tur), Bipolar 4-kablo (1A,1B,2A,2B). Arduino Pin D2 (STEP), D5 (DIR), D8 (ENABLE).'
  );
  nemaX.group.position.set(0.88, 0, -0.52);
  armRoot.add(nemaX.group);

  // X-Min Limit Switch on base perimeter (0° trigger)
  const createLimitSwitch = (id: string, title: string, desc: string) => {
    const swGroup = new THREE.Group();
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.14), plasticDarkMat);
    housing.position.y = 0.07;
    swGroup.add(housing);
    const plunger = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.05), redCapMat);
    plunger.position.set(0, 0.15, 0);
    swGroup.add(plunger);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.015, 0.07), brushedAlumMat);
    lever.position.set(0.02, 0.17, 0);
    lever.rotation.z = 0.18;
    swGroup.add(lever);
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.2,
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 10), ledMat);
    led.position.set(-0.08, 0.15, 0);
    swGroup.add(led);

    registerClickable(housing, id, title, desc);
    return { swGroup, lever, ledMat };
  };

  const xLimitSwitch = createLimitSwitch(
    'limit_x',
    'X-Min Limit Switch (Pin D10)',
    'INPUT_PULLUP mekanik sınır anahtarı. X ekseni 0° noktasına ulaştığında LOW sinyali üretir.'
  );
  xLimitSwitch.swGroup.position.set(0.74, 0.14, 0.15);
  xLimitSwitch.swGroup.rotation.y = Math.PI * 0.5;
  armRoot.add(xLimitSwitch.swGroup);

  // Rotating Turret (X Axis)
  const xTurret = new THREE.Group();
  xTurret.position.y = 0.14;
  armRoot.add(xTurret);

  const turretDisk = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.82, 0.16, 32), darkSteelMat);
  turretDisk.position.y = 0.08;
  turretDisk.castShadow = true;
  xTurret.add(turretDisk);

  // Turret strike tab that hits X-Min Limit Switch near 0°
  const turretTab = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.14), brassMat);
  turretTab.position.set(0.8, 0.08, 0);
  xTurret.add(turretTab);

  // Twin vertical shoulder uprights
  [-0.32, 0.32].forEach((zOff) => {
    const upright = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.85, 0.1), anodizedBlackMat);
    upright.position.set(0, 0.55, zOff);
    upright.castShadow = true;
    xTurret.add(upright);
  });

  // NEMA 17 Y-Axis Shoulder Stepper mounted on turret side
  const nemaY = createNema17(
    'nema_y',
    'NEMA 17 Step Motor (Y Ekseni — Alt Kol)',
    '1.8°/adım yüksek torklu omuz motoru. Arduino Pin D3 (STEP), D6 (DIR), D8 (ENABLE).'
  );
  nemaY.group.rotation.x = Math.PI / 2;
  nemaY.group.position.set(0, 0.82, -0.37);
  xTurret.add(nemaY.group);

  // Y-Min Limit Switch mounted on upright
  const yLimitSwitch = createLimitSwitch(
    'limit_y',
    'Y-Min Limit Switch (Pin D11)',
    'INPUT_PULLUP alt kol alt sınır anahtarı. Y ekseni 0° noktasına indiğinde motoru milisaniyesinde durdurur.'
  );
  yLimitSwitch.swGroup.position.set(0.24, 0.52, 0.18);
  yLimitSwitch.swGroup.rotation.z = Math.PI / 2;
  xTurret.add(yLimitSwitch.swGroup);

  // Shoulder Pivot (Y Axis)
  const yShoulderPivot = new THREE.Group();
  yShoulderPivot.position.set(0, 0.82, 0);
  xTurret.add(yShoulderPivot);

  const shoulderAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.78, 20), brushedAlumMat);
  shoulderAxle.rotation.x = Math.PI / 2;
  yShoulderPivot.add(shoulderAxle);

  // Lower Arm Link (1.45 units = 145mm)
  const L1 = 1.45;
  const lowerArmBar1 = new THREE.Mesh(new THREE.BoxGeometry(L1, 0.18, 0.08), brushedAlumMat);
  lowerArmBar1.position.set(L1 * 0.5, 0, 0.14);
  lowerArmBar1.castShadow = true;
  yShoulderPivot.add(lowerArmBar1);

  const lowerArmBar2 = new THREE.Mesh(new THREE.BoxGeometry(L1, 0.18, 0.08), brushedAlumMat);
  lowerArmBar2.position.set(L1 * 0.5, 0, -0.14);
  lowerArmBar2.castShadow = true;
  yShoulderPivot.add(lowerArmBar2);

  // Cross-brace & cyan accent stripe
  const armBrace = new THREE.Mesh(
    new THREE.BoxGeometry(L1 * 0.65, 0.06, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.45 })
  );
  armBrace.position.set(L1 * 0.5, 0, 0);
  yShoulderPivot.add(armBrace);

  // Elbow Pivot & Forearm (1.35 units = 135mm)
  const elbowPivot = new THREE.Group();
  elbowPivot.position.set(L1, 0, 0);
  yShoulderPivot.add(elbowPivot);

  const elbowJoint = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.38, 20), darkSteelMat);
  elbowJoint.rotation.x = Math.PI / 2;
  elbowPivot.add(elbowJoint);

  const L2 = 1.35;
  const forearm = new THREE.Mesh(new THREE.BoxGeometry(L2, 0.15, 0.2), anodizedBlackMat);
  forearm.position.set(L2 * 0.5, 0, 0);
  forearm.castShadow = true;
  elbowPivot.add(forearm);

  // Wrist & MG996R Metal Gear Servo Gripper
  const wristGroup = new THREE.Group();
  wristGroup.position.set(L2, 0, 0);
  elbowPivot.add(wristGroup);

  const mg996rBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.18), anodizedBlackMat);
  mg996rBody.castShadow = true;
  wristGroup.add(mg996rBody);

  const mg996rLabel = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.14, 0.19),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.4 })
  );
  wristGroup.add(mg996rLabel);

  const servoGearSpline = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.22, 16), brassMat);
  servoGearSpline.rotation.x = Math.PI / 2;
  wristGroup.add(servoGearSpline);

  registerClickable(
    mg996rBody,
    'mg996r',
    'MG996R Metal Dişli Servo (Z Ekseni — Gripper)',
    '50Hz PWM (500µs-2500µs) Pin D9. Harici LM2596 5V 3A üzerinden beslenmelidir; Arduino 5V pini aşırı akım uyarısı verir.'
  );

  // Dual articulated gripper fingers
  const leftFingerPivot = new THREE.Group();
  leftFingerPivot.position.set(0.18, 0.07, 0);
  wristGroup.add(leftFingerPivot);
  const leftJaw = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.12), brushedAlumMat);
  leftJaw.position.set(0.16, 0, 0);
  leftFingerPivot.add(leftJaw);

  const rightFingerPivot = new THREE.Group();
  rightFingerPivot.position.set(0.18, -0.07, 0);
  wristGroup.add(rightFingerPivot);
  const rightJaw = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.12), brushedAlumMat);
  rightJaw.position.set(0.16, 0, 0);
  rightFingerPivot.add(rightJaw);

  // Target Calibration Cube in Pickup Zone
  const calibCube = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, 0.24, 0.24),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.3, metalness: 0.4 })
  );
  calibCube.position.set(-1.75 + 0.35, 0.12, 2.35);
  calibCube.castShadow = true;
  scene.add(calibCube);

  // =========================================================================
  // 3. ARDUINO MEGA 2560 REV3 + CNC SHIELD v3 + 3x A4988 DRIVERS + 100uF CAPS
  // =========================================================================
  const boardGroup = new THREE.Group();
  boardGroup.position.set(2.15, 0, 0.75);
  scene.add(boardGroup);

  // Arduino Mega 2560 Rev3 PCB
  const megaTex = createArduinoMegaTexture(maxAniso);
  const megaPcb = new THREE.Mesh(
    new THREE.BoxGeometry(2.35, 0.06, 1.25),
    new THREE.MeshStandardMaterial({ map: megaTex, roughness: 0.45, metalness: 0.15 })
  );
  megaPcb.position.y = 0.05;
  megaPcb.castShadow = true;
  megaPcb.receiveShadow = true;
  boardGroup.add(megaPcb);

  // USB-B Port & DC Barrel Jack on Arduino Mega
  const usbPort = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.28), brushedAlumMat);
  usbPort.position.set(-1.08, 0.18, -0.22);
  boardGroup.add(usbPort);

  const dcJack = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.2, 0.22), plasticDarkMat);
  dcJack.position.set(-1.08, 0.17, 0.34);
  boardGroup.add(dcJack);

  // ATmega2560 TQFP Chip & 16MHz Crystal
  const mcuChip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.34), plasticDarkMat);
  mcuChip.position.set(0.25, 0.1, 0);
  boardGroup.add(mcuChip);

  const crystal = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.07), brushedAlumMat);
  crystal.position.set(-0.22, 0.1, 0.12);
  boardGroup.add(crystal);

  registerClickable(
    megaPcb,
    'arduino_mega',
    'Arduino Mega 2560 Rev3',
    'ATmega2560 16MHz Ana Denetleyici. D2-D8 Step/Dir/En, D9 Servo PWM, D10-12 Limit/E-Stop, D20-21 I2C OLED, A0-A3 Analog.'
  );

  // CNC Shield v3 stacked on Arduino Mega (featuring Enes Öztürk Copper Silkscreen)
  const shieldPcbTex = createCncShieldPcbTexture(maxAniso);
  const cncShield = new THREE.Mesh(
    new THREE.BoxGeometry(1.95, 0.055, 1.22),
    new THREE.MeshStandardMaterial({ map: shieldPcbTex, roughness: 0.42, metalness: 0.2 })
  );
  cncShield.position.set(0.18, 0.32, 0);
  cncShield.castShadow = true;
  boardGroup.add(cncShield);

  // Stacking pin header risers between Arduino Mega and CNC Shield
  [-0.54, 0.54].forEach((zPos) => {
    const header = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.22, 0.07), plasticDarkMat);
    header.position.set(0.18, 0.18, zPos);
    boardGroup.add(header);
  });

  registerClickable(
    cncShield,
    'cnc_shield',
    'CNC Shield v3 (ENES ÖZTÜRK Özel PCB)',
    '3 Adet A4988 Step Sürücü soketi, MS1/MS2/MS3 mikro-adım jumper blokları ve 100µF 50V dekuplaj kondansatörleri.'
  );

  // Build 3x A4988 Stepper Drivers (X, Y, Z) with Heatsink, Rotating Trimpot & Removable 100uF 50V Cap
  interface DriverMeshes {
    trimpotScrew: THREE.Mesh;
    capGroup: THREE.Group;
    faultLedMat: THREE.MeshStandardMaterial;
    heatsinkMat: THREE.MeshStandardMaterial;
  }

  const driverVisuals: Record<'X' | 'Y' | 'Z', DriverMeshes> = {} as Record<'X' | 'Y' | 'Z', DriverMeshes>;

  const createA4988Slot = (axisId: 'X' | 'Y' | 'Z', xOffset: number) => {
    const drvGroup = new THREE.Group();
    drvGroup.position.set(xOffset, 0.35, -0.05);
    boardGroup.add(drvGroup);

    const carrierPcb = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.04, 0.54),
      new THREE.MeshStandardMaterial({ color: axisId === 'Z' ? 0x1e3a8a : 0x991b1b, roughness: 0.45, metalness: 0.18 })
    );
    carrierPcb.position.y = 0.08;
    carrierPcb.castShadow = true;
    drvGroup.add(carrierPcb);

    // Finned aluminum heatsink
    const heatsinkMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.24,
      metalness: 0.88,
    });
    const hsBase = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.24), heatsinkMat);
    hsBase.position.set(0, 0.12, -0.02);
    drvGroup.add(hsBase);
    for (let f = -2; f <= 2; f++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.018), heatsinkMat);
      fin.position.set(0, 0.18, -0.02 + f * 0.045);
      drvGroup.add(fin);
    }

    // Vref Trimpot Potentiometer + Rotatable Brass Screw
    const trimpotBody = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.09), brushedAlumMat);
    trimpotBody.position.set(0.11, 0.12, 0.18);
    drvGroup.add(trimpotBody);

    const trimpotScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 14), brassMat);
    trimpotScrew.position.set(0.11, 0.15, 0.18);
    drvGroup.add(trimpotScrew);

    if (axisId === 'X' || axisId === 'Y') {
      registerClickable(
        trimpotBody,
        `trimpot_${axisId}`,
        `A4988 ${axisId} Vref Trimpot Vidası`,
        `Tıklayarak Vref ayarını inceleyebilir veya sağdaki tornavida ayarı ile I_max = Vref / (8 * 0.1Ω) limitini değiştirebilirsiniz.`
      );
    }

    // Fault / Thermal LED
    const faultLedMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x10b981,
      emissiveIntensity: 0.5,
    });
    const faultLed = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 10), faultLedMat);
    faultLed.position.set(-0.12, 0.12, 0.18);
    drvGroup.add(faultLed);

    // 100uF 50V Electrolytic Decoupling Capacitor (VMOT-GND)
    const capGroup = new THREE.Group();
    capGroup.position.set(0, 0.05, 0.44);
    drvGroup.add(capGroup);

    const capCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.24, 20),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.35 })
    );
    capCyl.position.y = 0.12;
    capCyl.castShadow = true;
    capGroup.add(capCyl);

    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.015, 20), brushedAlumMat);
    capTop.position.y = 0.245;
    capGroup.add(capTop);

    const capStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.22, 0.02),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.5 })
    );
    capStripe.position.set(0, 0.12, 0.076);
    capGroup.add(capStripe);

    if (axisId === 'X' || axisId === 'Y') {
      registerClickable(
        capCyl,
        `cap_${axisId}`,
        `100µF 50V Elektrolitik Kondansatör (${axisId})`,
        `VMOT–GND dekuplaj koruması. Tıklayarak devreden çıkarıp ani voltaj yükselmesi testini görebilirsiniz!`,
        () => callbacks.onToggleCapacitor(axisId)
      );
    }

    driverVisuals[axisId] = { trimpotScrew, capGroup, faultLedMat, heatsinkMat };
  };

  createA4988Slot('X', -0.34);
  createA4988Slot('Y', 0.2);
  createA4988Slot('Z', 0.74);

  // =========================================================================
  // 4. POWER & TELEMETRY UNIT (24V 10A PSU, LM2596, ACS712, BENCH OSCILLOSCOPE)
  // =========================================================================
  // 24V 10A Industrial PSU
  const psuGroup = new THREE.Group();
  psuGroup.position.set(4.15, 0, -2.05);
  scene.add(psuGroup);

  const psuTex = createPsuLabelTexture(maxAniso);
  const psuBody = new THREE.Mesh(
    new THREE.BoxGeometry(2.1, 0.72, 1.35),
    new THREE.MeshStandardMaterial({ map: psuTex, roughness: 0.35, metalness: 0.72 })
  );
  psuBody.position.y = 0.36;
  psuBody.castShadow = true;
  psuBody.receiveShadow = true;
  psuGroup.add(psuBody);

  const psuLed = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 1.6 })
  );
  psuLed.position.set(0.85, 0.58, 0.68);
  psuGroup.add(psuLed);
  registerClickable(
    psuBody,
    'psu_24v',
    '24V 10A Endüstriyel Güç Kaynağı (240W)',
    'A4988 VMOT hattına 24V DC güç sağlar. LM2596 üzerinden MG996R servo için 5V 3A regülasyonu besler.'
  );

  // LM2596 Step-Down Buck Converter
  const lmGroup = new THREE.Group();
  lmGroup.position.set(4.15, 0, -0.55);
  scene.add(lmGroup);
  const lmPcb = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 0.05, 0.48),
    new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.45, metalness: 0.2 })
  );
  lmPcb.position.y = 0.03;
  lmGroup.add(lmPcb);
  const lmToroid = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.045, 12, 20), copperMat);
  lmToroid.rotation.x = Math.PI / 2;
  lmToroid.position.set(-0.14, 0.1, 0);
  lmGroup.add(lmToroid);
  const lmDisplay = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.06, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x111827, emissive: 0xef4444, emissiveIntensity: 0.7 })
  );
  lmDisplay.position.set(0.18, 0.08, 0);
  lmGroup.add(lmDisplay);
  registerClickable(
    lmPcb,
    'lm2596',
    'LM2596 Step-Down Dönüştürücü (24V -> 5V 3A)',
    'MG996R yüksek torklu servo ve I2C/mantık hattı için harici regüleli 5V 3A sağlar.'
  );

  // ACS712 5A Hall-Effect Current Sensor
  const acsGroup = new THREE.Group();
  acsGroup.position.set(2.5, 0, -0.75);
  scene.add(acsGroup);
  const acsPcb = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.04, 0.36),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.45, metalness: 0.2 })
  );
  acsPcb.position.y = 0.025;
  acsGroup.add(acsPcb);
  const acsTerminal = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.12, 0.24),
    new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.5 })
  );
  acsTerminal.position.set(0.18, 0.1, 0);
  acsGroup.add(acsTerminal);
  registerClickable(
    acsPcb,
    'acs712',
    'ACS712 5A Hall-Effect Akım Sensörü (Pin A3)',
    '185 mV/A hassasiyet ile motorların anlık çektiği toplam akımı (Amper) ölçer.'
  );

  // 3D Dual-Channel Bench Oscilloscope
  const scopeGroup = new THREE.Group();
  scopeGroup.position.set(1.35, 0, -2.25);
  scopeGroup.rotation.y = 0.22;
  scene.add(scopeGroup);

  const scopeChassis = new THREE.Mesh(
    new THREE.BoxGeometry(2.35, 1.35, 1.1),
    new THREE.MeshStandardMaterial({ color: 0xdbeafe, roughness: 0.48, metalness: 0.25 })
  );
  scopeChassis.position.y = 0.68;
  scopeChassis.castShadow = true;
  scopeGroup.add(scopeChassis);

  const scopeBezel = new THREE.Mesh(new THREE.BoxGeometry(2.22, 1.22, 0.08), anodizedBlackMat);
  scopeBezel.position.set(0, 0.68, 0.54);
  scopeGroup.add(scopeBezel);

  const scopeCanvas = document.createElement('canvas');
  scopeCanvas.width = 320;
  scopeCanvas.height = 200;
  const scopeCtx = scopeCanvas.getContext('2d')!;
  const scopeTex = new THREE.CanvasTexture(scopeCanvas);
  scopeTex.colorSpace = THREE.SRGBColorSpace;
  scopeTex.anisotropy = maxAniso;

  const scopeScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(1.38, 0.92),
    new THREE.MeshBasicMaterial({ map: scopeTex })
  );
  scopeScreen.position.set(-0.32, 0.7, 0.59);
  scopeGroup.add(scopeScreen);

  // Oscilloscope Rotary Knobs & BNC Jacks
  for (let k = 0; k < 4; k++) {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.09, 16), brushedAlumMat);
    knob.rotation.x = Math.PI / 2;
    knob.position.set(0.66 + (k % 2) * 0.24, 0.95 - Math.floor(k / 2) * 0.28, 0.59);
    scopeGroup.add(knob);
  }
  [0.64, 0.9].forEach((bx) => {
    const bnc = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.12, 14), brushedAlumMat);
    bnc.rotation.x = Math.PI / 2;
    bnc.position.set(bx, 0.3, 0.6);
    scopeGroup.add(bnc);
  });
  registerClickable(
    scopeChassis,
    'oscilloscope',
    'Çift Kanallı Dijital Osiloskop',
    'CH1 (STEP / Servo PWM) ve CH2 (DIR / 5V) kare dalga frekansını ve görev döngüsünü gerçek zamanlı ölçer.'
  );

  // =========================================================================
  // 5. HUMAN INTERFACE & SAFETY MODULE (E-STOP, OLED, POT, JOYSTICK)
  // =========================================================================
  // E-Stop Mushroom Button (Pin 12)
  const eStopGroup = new THREE.Group();
  eStopGroup.position.set(-0.25, 0, 2.55);
  scene.add(eStopGroup);

  const eStopBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.75, 0.42, 0.75),
    new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.42, metalness: 0.15 })
  );
  eStopBox.position.y = 0.21;
  eStopBox.castShadow = true;
  eStopGroup.add(eStopBox);

  const eStopCap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.18, 28), redCapMat);
  eStopCap.position.y = 0.52;
  eStopCap.castShadow = true;
  eStopGroup.add(eStopCap);

  registerClickable(
    eStopCap,
    'estop',
    'Acil Durum Durdurma Butonu (E-Stop — Pin D12)',
    'Tıklayarak aktif edin veya sıfırlayın. Basıldığında donanım kesmesiyle tüm A4988 ENABLE pinlerini HIGH yaparak gücü anında keser.',
    () => callbacks.onToggleEStop()
  );

  // 0.96" I2C OLED Display (SSD1306 — Pin 20 SDA, Pin 21 SCL)
  const oledGroup = new THREE.Group();
  oledGroup.position.set(0.95, 0, 2.55);
  scene.add(oledGroup);

  const oledStand = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.52), plasticDarkMat);
  oledStand.position.y = 0.06;
  oledGroup.add(oledStand);

  const oledBoard = new THREE.Mesh(
    new THREE.BoxGeometry(0.82, 0.58, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 })
  );
  oledBoard.position.set(0, 0.36, 0);
  oledBoard.rotation.x = -0.35;
  oledGroup.add(oledBoard);

  const oledCanvas = document.createElement('canvas');
  oledCanvas.width = 256;
  oledCanvas.height = 128;
  const oledCtx = oledCanvas.getContext('2d')!;
  const oledTex = new THREE.CanvasTexture(oledCanvas);
  oledTex.colorSpace = THREE.SRGBColorSpace;
  oledTex.anisotropy = maxAniso;

  const oledScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.74, 0.38),
    new THREE.MeshBasicMaterial({ map: oledTex })
  );
  oledScreen.position.set(0, 0.37, 0.036);
  oledScreen.rotation.x = -0.35;
  oledGroup.add(oledScreen);

  registerClickable(
    oledBoard,
    'oled_ssd1306',
    '0.96" I2C OLED Ekran (SSD1306 — 128x64)',
    'SDA (Pin 20), SCL (Pin 21) üzerinden X/Y açılarını, adım sayısını ve ACS712 akım değerini canlı gösterir.'
  );

  // 10k Ohm Potentiometer (Pin A0)
  const potGroup = new THREE.Group();
  potGroup.position.set(2.05, 0, 2.55);
  scene.add(potGroup);
  const potBase = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.14, 24), plasticDarkMat);
  potBase.position.y = 0.07;
  potGroup.add(potBase);
  const potKnob = new THREE.Group();
  potKnob.position.y = 0.15;
  potGroup.add(potKnob);
  const potKnobBody = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.22, 24), anodizedBlackMat);
  potKnobBody.position.y = 0.11;
  potKnob.add(potKnobBody);
  const potTick = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.15), new THREE.MeshStandardMaterial({ color: 0x38bdf8 }));
  potTick.position.set(0, 0.23, 0.06);
  potKnob.add(potTick);
  registerClickable(
    potBase,
    'pot_a0',
    '10kΩ Hız Kontrol Potansiyometresi (Pin A0)',
    'Analog A0 girişi üzerinden motor hız profilini canlı ölçekler.'
  );

  // Dual-Axis Analog Joystick (VRx: A1, VRy: A2, SW: Pin 13)
  const joyGroup = new THREE.Group();
  joyGroup.position.set(3.05, 0, 2.55);
  scene.add(joyGroup);
  const joyPcb = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.68), anodizedBlackMat);
  joyPcb.position.y = 0.03;
  joyGroup.add(joyPcb);
  const joyGimbal = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.38), brushedAlumMat);
  joyGimbal.position.y = 0.15;
  joyGroup.add(joyGimbal);
  const joyStickPivot = new THREE.Group();
  joyStickPivot.position.y = 0.2;
  joyGroup.add(joyStickPivot);
  const joyShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.24, 14), darkSteelMat);
  joyShaft.position.y = 0.12;
  joyStickPivot.add(joyShaft);
  const joyCap = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.15, 0.12, 24), plasticDarkMat);
  joyCap.position.y = 0.26;
  joyStickPivot.add(joyCap);
  registerClickable(
    joyPcb,
    'joystick',
    'Çift Eksenli Analog Joystick (A1/A2/D13)',
    'VRx (A1), VRy (A2) ve SW (Pin 13) ile robotik kolu manuel yönlendirir.'
  );

  // =========================================================================
  // 6. X-RAY WIRE HARNESS (TubeGeometry + Animated Signal/Current Pulses)
  // =========================================================================
  const wireRoutes: WirePulseRoute[] = [];

  const addWire = (
    points: THREE.Vector3[],
    color: number,
    radius: number,
    kind: WirePulseRoute['kind']
  ) => {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, 36, radius, 8, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.45,
      metalness: 0.15,
      transparent: false,
      opacity: 1.0,
    });
    const tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
    scene.add(tubeMesh);

    const beads: THREE.Mesh[] = [];
    const beadGeo = new THREE.SphereGeometry(radius * 2.2, 10, 10);
    const beadMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (let i = 0; i < 4; i++) {
      const bead = new THREE.Mesh(beadGeo, beadMat);
      bead.visible = false;
      scene.add(bead);
      beads.push(bead);
    }

    wireRoutes.push({ curve, tubeMat, beads, kind, baseColor: color });
  };

  // PSU 24V -> CNC Shield VMOT (Thick Red)
  addWire(
    [
      new THREE.Vector3(3.4, 0.18, -1.55),
      new THREE.Vector3(3.15, 0.08, -0.5),
      new THREE.Vector3(2.95, 0.14, 0.4),
      new THREE.Vector3(2.65, 0.36, 0.65),
    ],
    0xef4444,
    0.028,
    'power_24v'
  );

  // CNC Shield X-Driver (1A/1B/2A/2B) -> NEMA 17 X-Axis (Cyan STEP pulse carrier)
  addWire(
    [
      new THREE.Vector3(1.82, 0.36, 0.55),
      new THREE.Vector3(0.85, 0.08, 0.2),
      new THREE.Vector3(0.0, 0.08, -0.1),
      new THREE.Vector3(-0.87, 0.16, -0.18),
    ],
    0x06b6d4,
    0.024,
    'x_step'
  );

  // CNC Shield Y-Driver -> NEMA 17 Y-Axis (Amber)
  addWire(
    [
      new THREE.Vector3(2.35, 0.36, 0.55),
      new THREE.Vector3(0.95, 0.1, 0.65),
      new THREE.Vector3(-0.55, 0.25, 0.45),
      new THREE.Vector3(-1.75, 0.85, 0.0),
    ],
    0xf59e0b,
    0.024,
    'y_step'
  );

  // Pin 9 + LM2596 5V -> MG996R Servo (Orange PWM)
  addWire(
    [
      new THREE.Vector3(1.5, 0.35, 1.18),
      new THREE.Vector3(0.3, 0.08, 1.25),
      new THREE.Vector3(-1.35, 0.5, 0.85),
      new THREE.Vector3(-1.75, 1.05, 0.35),
    ],
    0xf97316,
    0.02,
    'servo_pwm'
  );

  // Arduino Pin 20/21 I2C -> OLED SSD1306 (Emerald)
  addWire(
    [
      new THREE.Vector3(1.9, 0.08, 1.32),
      new THREE.Vector3(1.45, 0.06, 1.95),
      new THREE.Vector3(0.95, 0.12, 2.35),
    ],
    0x10b981,
    0.018,
    'i2c'
  );

  // E-Stop Pin 12 -> Arduino Mega
  addWire(
    [
      new THREE.Vector3(-0.25, 0.1, 2.2),
      new THREE.Vector3(0.65, 0.06, 1.85),
      new THREE.Vector3(1.35, 0.09, 1.25),
    ],
    0xf43f5e,
    0.018,
    'power_24v'
  );

  // =========================================================================
  // 7. RAYCASTING INTERACTION (HOVER & CLICK)
  // =========================================================================
  const raycaster = new THREE.Raycaster();
  raycaster.layers.set(1);

  let pointerDownPos = { x: 0, y: 0 };

  const updatePointer = (ev: PointerEvent) => {
    const rect = renderer.domElement.getBoundingClientRect();
    _pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    _pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
  };

  const onPointerDown = (ev: PointerEvent) => {
    pointerDownPos = { x: ev.clientX, y: ev.clientY };
  };

  const onPointerUp = (ev: PointerEvent) => {
    const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
    if (dist > 6) return; // Ignore orbit drags

    updatePointer(ev);
    raycaster.setFromCamera(_pointer, camera);
    const hits = raycaster.intersectObjects(clickables, false);
    if (hits.length > 0) {
      const hitObj = hits[0].object;
      const { componentId, label, detail, action } = hitObj.userData;
      if (action) action();
      if (componentId) {
        callbacks.onSelectComponent(componentId, label, detail);
      }
    }
  };

  let lastHoverCheck = 0;
  const onPointerMove = (ev: PointerEvent) => {
    const now = performance.now();
    if (now - lastHoverCheck < 50) return;
    lastHoverCheck = now;

    updatePointer(ev);
    raycaster.setFromCamera(_pointer, camera);
    const hits = raycaster.intersectObjects(clickables, false);
    renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab';
  };

  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);
  renderer.domElement.addEventListener('pointermove', onPointerMove);

  // =========================================================================
  // 8. RESIZE & ANIMATION LOOP (With Software WebGL afterDraw Pacing)
  // =========================================================================
  const onResize = () => {
    const w = Math.max(300, container.clientWidth);
    const h = Math.max(300, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', onResize);

  if (!isSoftwareGl) {
    renderer.compile(scene, camera);
  }

  let frameId = 0;
  let disposed = false;
  let lastTime = performance.now();
  let lastCanvasUpdate = 0;
  let lastHudSync = 0;
  const pulsePhases: number[] = wireRoutes.map(() => 0);

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    } else {
      frameId = window.setTimeout(cb, 80);
    }
  }

  const syncVisualsFromState = (dt: number, now: number) => {
    const st = stateRef.current;

    // 1. Robotic Arm Kinematics
    const xRad = THREE.MathUtils.degToRad(st.axes.X.angleDeg - 90);
    xTurret.rotation.y = xRad;
    nemaX.shaft.rotation.y = THREE.MathUtils.degToRad(st.axes.X.angleDeg * 4);

    const yRad = THREE.MathUtils.degToRad(st.axes.Y.angleDeg);
    yShoulderPivot.rotation.z = yRad;
    nemaY.shaft.rotation.y = THREE.MathUtils.degToRad(st.axes.Y.angleDeg * 4);

    // Keep forearm level-ish relative to world for clean robotic arm reach
    elbowPivot.rotation.z = -yRad * 0.85 - 0.35;

    // 2. MG996R Servo Gripper Jaw Angles
    const jawOpenRad = THREE.MathUtils.mapLinear(st.servo.angleDeg, 0, 180, 0.55, 0.04);
    leftFingerPivot.rotation.z = jawOpenRad;
    rightFingerPivot.rotation.z = -jawOpenRad;
    servoGearSpline.rotation.z = THREE.MathUtils.degToRad(st.servo.angleDeg);

    // Calibration Cube tracking if grabbed
    if (st.telemetry.gripperCubeGrabbed) {
      wristGroup.getWorldPosition(_vec3);
      calibCube.position.set(_vec3.x + 0.12, Math.max(0.12, _vec3.y - 0.14), _vec3.z);
    } else {
      calibCube.position.y = THREE.MathUtils.damp(calibCube.position.y, 0.12, 10, dt);
    }

    // 3. Limit Switch Visual Trigger
    xLimitSwitch.lever.rotation.z = st.axes.X.limitMinTriggered ? 0.02 : 0.18;
    xLimitSwitch.ledMat.emissiveIntensity = st.axes.X.limitMinTriggered ? 2.2 : 0.15;
    xLimitSwitch.ledMat.color.setHex(st.axes.X.limitMinTriggered ? 0xef4444 : 0x10b981);
    xLimitSwitch.ledMat.emissive.setHex(st.axes.X.limitMinTriggered ? 0xef4444 : 0x10b981);

    yLimitSwitch.lever.rotation.z = st.axes.Y.limitMinTriggered ? 0.02 : 0.18;
    yLimitSwitch.ledMat.emissiveIntensity = st.axes.Y.limitMinTriggered ? 2.2 : 0.15;
    yLimitSwitch.ledMat.color.setHex(st.axes.Y.limitMinTriggered ? 0xef4444 : 0x10b981);
    yLimitSwitch.ledMat.emissive.setHex(st.axes.Y.limitMinTriggered ? 0xef4444 : 0x10b981);

    // 4. E-Stop Physical Plunge
    const targetCapY = st.eStopActive ? 0.44 : 0.52;
    eStopCap.position.y = THREE.MathUtils.damp(eStopCap.position.y, targetCapY, 18, dt);

    // 5. Potentiometer & Joystick Mechanical Sync
    potKnob.rotation.y = -THREE.MathUtils.mapLinear(st.inputs.potentiometerRaw, 0, 1023, -2.2, 2.2);
    joyStickPivot.rotation.z = -st.inputs.joystickX * 0.38;
    joyStickPivot.rotation.x = st.inputs.joystickY * 0.38;

    // 6. A4988 Trimpot Screw Rotation, Capacitor Presence & Thermal/Fault LEDs
    (['X', 'Y', 'Z'] as const).forEach((ax) => {
      const drv = st.drivers[ax];
      const vis = driverVisuals[ax];
      vis.trimpotScrew.rotation.y = THREE.MathUtils.mapLinear(drv.vref, 0.15, 1.75, 0, Math.PI * 1.8);
      vis.capGroup.position.y = THREE.MathUtils.damp(
        vis.capGroup.position.y,
        drv.capacitorConnected ? 0.05 : 0.38,
        12,
        dt
      );
      vis.capGroup.visible = drv.capacitorConnected;

      const fault = drv.overvoltageFault || drv.thermalShutdown;
      if (fault) {
        vis.faultLedMat.color.setHex(0xef4444);
        vis.faultLedMat.emissive.setHex(0xef4444);
        vis.faultLedMat.emissiveIntensity = 2.5;
        vis.heatsinkMat.color.setHex(0xfca5a5);
      } else if (!drv.enableLow || st.eStopActive) {
        vis.faultLedMat.color.setHex(0xf59e0b);
        vis.faultLedMat.emissive.setHex(0xf59e0b);
        vis.faultLedMat.emissiveIntensity = 0.6;
        vis.heatsinkMat.color.setHex(0xdbeafe);
      } else {
        vis.faultLedMat.color.setHex(0x10b981);
        vis.faultLedMat.emissive.setHex(0x10b981);
        vis.faultLedMat.emissiveIntensity = 0.9;
        const heatRatio = Math.max(0, Math.min(1, (drv.temperatureC - 35) / 115));
        vis.heatsinkMat.color.setRGB(0.85 + heatRatio * 0.15, 0.91 - heatRatio * 0.45, 0.99 - heatRatio * 0.65);
      }
    });

    // 7. X-Ray Wire Mode & Signal Pulses
    const xray = st.config.xRayMode;
    wireRoutes.forEach((route, idx) => {
      route.tubeMat.transparent = xray;
      route.tubeMat.opacity = xray ? 0.25 : 1.0;

      let speed = 0;
      if (route.kind === 'x_step') {
        speed = st.axes.X.stepFrequencyHz > 1 ? 0.7 + Math.min(2.2, st.axes.X.stepFrequencyHz / 280) : 0;
      } else if (route.kind === 'y_step') {
        speed = st.axes.Y.stepFrequencyHz > 1 ? 0.7 + Math.min(2.2, st.axes.Y.stepFrequencyHz / 280) : 0;
      } else if (route.kind === 'servo_pwm') {
        speed = st.eStopActive ? 0 : 0.85;
      } else if (route.kind === 'power_24v') {
        speed = st.eStopActive ? 0 : 0.45;
      } else if (route.kind === 'i2c') {
        speed = 0.55;
      }

      pulsePhases[idx] = (pulsePhases[idx] + dt * speed) % 1;
      route.beads.forEach((bead, bIdx) => {
        const showBead = xray && speed > 0.01;
        bead.visible = showBead;
        if (showBead) {
          const t = (pulsePhases[idx] + bIdx / route.beads.length) % 1;
          route.curve.getPointAt(t, _vec3);
          bead.position.copy(_vec3);
        }
      });
    });

    // 8. Live 3D CanvasTextures (OLED SSD1306 & Bench Oscilloscope) throttled to ~12fps
    if (now - lastCanvasUpdate > 80) {
      lastCanvasUpdate = now;
      drawOledCanvas(oledCtx, st);
      oledTex.needsUpdate = true;

      drawBenchScopeCanvas(scopeCtx, st);
      scopeTex.needsUpdate = true;
    }

    // 9. Smooth Camera Preset Interpolation
    if (cameraTransitionActive) {
      camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 5.5, dt);
      camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 5.5, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 5.5, dt);
      controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, 5.5, dt);
      controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, 5.5, dt);
      controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, 5.5, dt);

      if (camera.position.distanceTo(_targetCamPos) < 0.03) {
        cameraTransitionActive = false;
      }
    }
  };

  function tick() {
    if (disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    stepLabPhysics(stateRef.current, dt);
    syncVisualsFromState(dt, now);
    controls.update();

    if (now - lastHudSync > 90) {
      lastHudSync = now;
      callbacks.onHudSync();
    }

    renderer.render(scene, camera);

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  tick();

  return {
    setCameraPreset(preset: CameraPreset) {
      const cfg = CAMERA_PRESETS[preset];
      _targetCamPos.set(...cfg.pos);
      _targetLookAt.set(...cfg.target);
      cameraTransitionActive = true;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    },
  };
}
