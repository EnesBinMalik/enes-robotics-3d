export type MicrostepMode = 1 | 2 | 4 | 8 | 16;

export type ControlMode = 'gcode' | 'joystick' | 'potentiometer';

export type ServoPowerSource = 'external_lm2596' | 'arduino_5v';

export type HomingPhase =
  | 'idle'
  | 'seeking_x_min'
  | 'backing_off_x'
  | 'seeking_y_min'
  | 'backing_off_y'
  | 'moving_to_park'
  | 'complete';

export interface A4988DriverState {
  id: 'X' | 'Y' | 'Z';
  label: string;
  vref: number; // Volts (0.20V - 1.70V)
  rSense: number; // 0.10 Ohm standard A4988
  iMax: number; // Calculated: Vref / (8 * rSense)
  microstep: MicrostepMode;
  ms1: boolean;
  ms2: boolean;
  ms3: boolean;
  enableLow: boolean; // Active LOW: true = enabled (LOW), false = disabled (HIGH)
  temperatureC: number;
  thermalShutdown: boolean;
  capacitorConnected: boolean; // 100uF 50V VMOT-GND decoupling cap
  overvoltageFault: boolean;
  vmotPeakV: number;
  missedSteps: number;
  coilCurrentA: number;
}

export interface StepperAxisState {
  angleDeg: number; // Current mechanical shaft angle (deg)
  targetAngleDeg: number; // Commanded target angle (deg)
  minDeg: number;
  maxDeg: number;
  velocityDegPerSec: number;
  maxSpeedDegPerSec: number;
  accelDegPerSec2: number;
  stepsCount: number; // Total microsteps from 0 deg
  stepFrequencyHz: number;
  stepPulseHigh: boolean;
  dirHigh: boolean; // true = CW (+), false = CCW (-)
  limitMinTriggered: boolean; // Pin 10 (X) or Pin 11 (Y) INPUT_PULLUP -> LOW when triggered
  stalled: boolean;
  stepAccumulator: number;
  pulseVisualEnergy: number; // 0..1 decay for X-Ray pulse rendering
}

export interface ServoAxisState {
  angleDeg: number; // 0..180 deg (0 = open gripper, 180 = closed)
  targetAngleDeg: number;
  pwmPulseUs: number; // 500..2500 us @ 50Hz
  powerSource: ServoPowerSource;
  currentAmps: number;
  overcurrentWarning: boolean;
}

export interface OscSample {
  t: number;
  ch1Step: number; // 0 or 5V
  ch2DirOrPwm: number; // 0 or 5V
}

export interface LabConfig {
  psuVoltage: number; // 24.0V nominal (8V - 35V)
  maxSpeedDegPerSec: number;
  accelDegPerSec2: number;
  xRayMode: boolean;
  oscProbeTarget: 'X' | 'Y' | 'SERVO';
}

export interface SerialLogEntry {
  id: number;
  timestamp: string;
  direction: 'RX' | 'TX' | 'SYS' | 'ERR' | 'WARN';
  message: string;
}

export interface LabSimulationState {
  initialized: boolean;
  controlMode: ControlMode;
  eStopActive: boolean; // Pin 12 hardware interrupt
  homingPhase: HomingPhase;
  gcodeQueue: Array<{ x?: number; y?: number; z?: number; feed?: number; label?: string }>;
  activeGcodeLabel: string;

  drivers: {
    X: A4988DriverState;
    Y: A4988DriverState;
    Z: A4988DriverState; // Auxiliary / spare slot on CNC Shield v3
  };

  axes: {
    X: StepperAxisState;
    Y: StepperAxisState;
  };

  servo: ServoAxisState;

  inputs: {
    potentiometerRaw: number; // Pin A0 (0..1023)
    joystickX: number; // Pin A1 (-1..1 normalized, raw 0..1023)
    joystickY: number; // Pin A2 (-1..1 normalized, raw 0..1023)
    joystickSwPressed: boolean; // Pin 13
  };

  telemetry: {
    psuVoltage: number;
    logicVoltage: number;
    acs712CurrentAmps: number; // Pin A3 measured current
    acs712VoltageV: number; // 2.5V + 0.185 * I
    acs712AdcRaw: number; // 0..1023
    totalPowerWatts: number;
    gripperCubeGrabbed: boolean;
  };

  config: LabConfig;
  oscBuffer: OscSample[];
  oscSimTime: number;
  serialLogs: SerialLogEntry[];
}

export const MICROSTEP_TABLE: Record<MicrostepMode, { ms1: boolean; ms2: boolean; ms3: boolean; degPerStep: number; stepsPerRev: number }> = {
  1: { ms1: false, ms2: false, ms3: false, degPerStep: 1.8, stepsPerRev: 200 },
  2: { ms1: true, ms2: false, ms3: false, degPerStep: 0.9, stepsPerRev: 400 },
  4: { ms1: false, ms2: true, ms3: false, degPerStep: 0.45, stepsPerRev: 800 },
  8: { ms1: true, ms2: true, ms3: false, degPerStep: 0.225, stepsPerRev: 1600 },
  16: { ms1: true, ms2: true, ms3: true, degPerStep: 0.1125, stepsPerRev: 3200 },
};

export function computeA4988IMax(vref: number, rSense = 0.1): number {
  // Gercek Pololu/Allegro A4988 formulu: I_max = Vref / (8 * R_sense)
  return vref / (8 * rSense);
}

export function createInitialLabState(): LabSimulationState {
  const xVref = 0.8;
  const yVref = 0.88;
  const zVref = 0.64;

  const oscBuffer: OscSample[] = [];
  for (let i = 0; i < 160; i++) {
    oscBuffer.push({ t: i * 0.0005, ch1Step: 0, ch2DirOrPwm: 0 });
  }

  return {
    initialized: true,
    controlMode: 'gcode',
    eStopActive: false,
    homingPhase: 'idle',
    gcodeQueue: [],
    activeGcodeLabel: 'HAZIR (G0 X90 Y45 Z35)',

    drivers: {
      X: {
        id: 'X',
        label: 'A4988 X-Ekseni (Gövde)',
        vref: xVref,
        rSense: 0.1,
        iMax: computeA4988IMax(xVref, 0.1),
        microstep: 16,
        ms1: true,
        ms2: true,
        ms3: true,
        enableLow: true,
        temperatureC: 36.4,
        thermalShutdown: false,
        capacitorConnected: true,
        overvoltageFault: false,
        vmotPeakV: 24.0,
        missedSteps: 0,
        coilCurrentA: 0.42,
      },
      Y: {
        id: 'Y',
        label: 'A4988 Y-Ekseni (Alt Kol)',
        vref: yVref,
        rSense: 0.1,
        iMax: computeA4988IMax(yVref, 0.1),
        microstep: 16,
        ms1: true,
        ms2: true,
        ms3: true,
        enableLow: true,
        temperatureC: 39.2,
        thermalShutdown: false,
        capacitorConnected: true,
        overvoltageFault: false,
        vmotPeakV: 24.0,
        missedSteps: 0,
        coilCurrentA: 0.55,
      },
      Z: {
        id: 'Z',
        label: 'A4988 Z-Aux (Yedek Sürücü)',
        vref: zVref,
        rSense: 0.1,
        iMax: computeA4988IMax(zVref, 0.1),
        microstep: 16,
        ms1: true,
        ms2: true,
        ms3: true,
        enableLow: false,
        temperatureC: 26.0,
        thermalShutdown: false,
        capacitorConnected: true,
        overvoltageFault: false,
        vmotPeakV: 24.0,
        missedSteps: 0,
        coilCurrentA: 0.0,
      },
    },

    axes: {
      X: {
        angleDeg: 90,
        targetAngleDeg: 90,
        minDeg: 0,
        maxDeg: 270,
        velocityDegPerSec: 0,
        maxSpeedDegPerSec: 95,
        accelDegPerSec2: 240,
        stepsCount: Math.round(90 / MICROSTEP_TABLE[16].degPerStep),
        stepFrequencyHz: 0,
        stepPulseHigh: false,
        dirHigh: true,
        limitMinTriggered: false,
        stalled: false,
        stepAccumulator: 0,
        pulseVisualEnergy: 0,
      },
      Y: {
        angleDeg: 45,
        targetAngleDeg: 45,
        minDeg: 0,
        maxDeg: 130,
        velocityDegPerSec: 0,
        maxSpeedDegPerSec: 75,
        accelDegPerSec2: 190,
        stepsCount: Math.round(45 / MICROSTEP_TABLE[16].degPerStep),
        stepFrequencyHz: 0,
        stepPulseHigh: false,
        dirHigh: true,
        limitMinTriggered: false,
        stalled: false,
        stepAccumulator: 0,
        pulseVisualEnergy: 0,
      },
    },

    servo: {
      angleDeg: 35,
      targetAngleDeg: 35,
      pwmPulseUs: 500 + (35 / 180) * 2000,
      powerSource: 'external_lm2596',
      currentAmps: 0.14,
      overcurrentWarning: false,
    },

    inputs: {
      potentiometerRaw: 620,
      joystickX: 0,
      joystickY: 0,
      joystickSwPressed: false,
    },

    telemetry: {
      psuVoltage: 24.0,
      logicVoltage: 5.0,
      acs712CurrentAmps: 1.12,
      acs712VoltageV: 2.5 + 1.12 * 0.185,
      acs712AdcRaw: Math.round(((2.5 + 1.12 * 0.185) / 5.0) * 1023),
      totalPowerWatts: 26.88,
      gripperCubeGrabbed: false,
    },

    config: {
      psuVoltage: 24.0,
      maxSpeedDegPerSec: 95,
      accelDegPerSec2: 240,
      xRayMode: false,
      oscProbeTarget: 'X',
    },

    oscBuffer,
    oscSimTime: 0,

    serialLogs: [
      {
        id: 1,
        timestamp: '00:00.000',
        direction: 'SYS',
        message: '============================================================',
      },
      {
        id: 2,
        timestamp: '00:00.012',
        direction: 'SYS',
        message: 'ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0',
      },
      {
        id: 3,
        timestamp: '00:00.025',
        direction: 'SYS',
        message: 'MCU: Arduino Mega 2560 Rev3 @ 16MHz | Shield: CNC v3',
      },
      {
        id: 4,
        timestamp: '00:00.040',
        direction: 'SYS',
        message: 'A4988 X(Vref=0.80V, 1/16) | Y(Vref=0.88V, 1/16) | OLED SSD1306 OK',
      },
      {
        id: 5,
        timestamp: '00:00.055',
        direction: 'TX',
        message: 'ok POS X:90.00 Y:45.00 Z:35.00 | ACS712:1.12A',
      },
    ],
  };
}

let _logIdCounter = 100;

export function formatTimestamp(simTime: number): string {
  const mins = Math.floor(simTime / 60);
  const secs = simTime % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(3).padStart(6, '0')}`;
}

export function appendSerialLog(
  state: LabSimulationState,
  direction: SerialLogEntry['direction'],
  message: string
): void {
  _logIdCounter += 1;
  state.serialLogs.push({
    id: _logIdCounter,
    timestamp: formatTimestamp(state.oscSimTime),
    direction,
    message,
  });
  if (state.serialLogs.length > 90) {
    state.serialLogs.shift();
  }
}

export function setDriverMicrostep(driver: A4988DriverState, mode: MicrostepMode): void {
  const cfg = MICROSTEP_TABLE[mode];
  driver.microstep = mode;
  driver.ms1 = cfg.ms1;
  driver.ms2 = cfg.ms2;
  driver.ms3 = cfg.ms3;
}

export function setDriverVref(driver: A4988DriverState, vref: number): void {
  driver.vref = Math.max(0.15, Math.min(1.75, vref));
  driver.iMax = computeA4988IMax(driver.vref, driver.rSense);
}

/**
 * 2-DOF Planar Inverse Kinematics for the Robotic Arm
 * Upper & lower arm effective link lengths in mm: L1 = 145mm, L2 = 135mm
 * Maps horizontal reach (r) & height above shoulder pivot (z) to Shoulder Y angle (deg).
 */
export function solveArmInverseKinematics(
  reachMm: number,
  heightMm: number,
  baseAzimuthDeg: number
): { xDeg: number; yDeg: number; reachable: boolean } {
  const L1 = 145;
  const L2 = 135;
  const dist = Math.hypot(reachMm, heightMm);
  const clampedDist = Math.max(45, Math.min(L1 + L2 - 5, dist));
  const cosAngle = (L1 * L1 + clampedDist * clampedDist - L2 * L2) / (2 * L1 * clampedDist);
  const clampedCos = Math.max(-1, Math.min(1, cosAngle));
  const elev = Math.atan2(heightMm, reachMm);
  const shoulderRad = elev + Math.acos(clampedCos);
  const yDeg = Math.max(5, Math.min(125, (shoulderRad * 180) / Math.PI));
  const xDeg = Math.max(0, Math.min(270, baseAzimuthDeg));
  return {
    xDeg: Number(xDeg.toFixed(1)),
    yDeg: Number(yDeg.toFixed(1)),
    reachable: dist <= L1 + L2 && dist >= 45,
  };
}

/**
 * Parse and enqueue a G-Code line like "G0 X120 Y65 Z90", "G28", "M114", "M17", "M18"
 */
export function executeSerialCommand(state: LabSimulationState, rawCmd: string): void {
  const cmd = rawCmd.trim().toUpperCase();
  if (!cmd) return;
  appendSerialLog(state, 'RX', cmd);

  if (state.eStopActive && !cmd.startsWith('M114') && !cmd.startsWith('M999')) {
    appendSerialLog(state, 'ERR', 'E-STOP AKTİF! Motorlara güç kesildi (ENABLE=HIGH). Resetleyin.');
    return;
  }

  if (cmd.startsWith('M999')) {
    state.eStopActive = false;
    state.drivers.X.overvoltageFault = false;
    state.drivers.Y.overvoltageFault = false;
    state.drivers.X.thermalShutdown = false;
    state.drivers.Y.thermalShutdown = false;
    state.drivers.X.enableLow = true;
    state.drivers.Y.enableLow = true;
    appendSerialLog(state, 'SYS', 'M999: Donanım hataları temizlendi, sürücüler yeniden aktif.');
    return;
  }

  if (cmd.startsWith('M17')) {
    state.drivers.X.enableLow = true;
    state.drivers.Y.enableLow = true;
    appendSerialLog(state, 'TX', 'ok M17: Step sürücüler ENABLE=LOW (Enerjili)');
    return;
  }

  if (cmd.startsWith('M18') || cmd.startsWith('M84')) {
    state.drivers.X.enableLow = false;
    state.drivers.Y.enableLow = false;
    appendSerialLog(state, 'TX', 'ok M18: Step sürücüler ENABLE=HIGH (Serbest)');
    return;
  }

  if (cmd.startsWith('M114')) {
    appendSerialLog(
      state,
      'TX',
      `X:${state.axes.X.angleDeg.toFixed(2)}° (${state.axes.X.stepsCount} stp) | Y:${state.axes.Y.angleDeg.toFixed(2)}° (${state.axes.Y.stepsCount} stp) | Z(Servo):${state.servo.angleDeg.toFixed(0)}° (${Math.round(state.servo.pwmPulseUs)}us) | I:${state.telemetry.acs712CurrentAmps.toFixed(2)}A`
    );
    return;
  }

  if (cmd.startsWith('G28')) {
    state.controlMode = 'gcode';
    state.gcodeQueue = [];
    state.homingPhase = 'seeking_x_min';
    state.activeGcodeLabel = 'G28 HOMING (Limit Anahtarı Aranıyor)';
    state.drivers.X.enableLow = true;
    state.drivers.Y.enableLow = true;
    appendSerialLog(state, 'TX', 'G28: Otomatik sıfırlama (Homing Sequence) başlatıldı...');
    return;
  }

  if (cmd.startsWith('G0') || cmd.startsWith('G1')) {
    const xMatch = cmd.match(/X(-?\d+(\.\d+)?)/);
    const yMatch = cmd.match(/Y(-?\d+(\.\d+)?)/);
    const zMatch = cmd.match(/Z(-?\d+(\.\d+)?)/);
    const fMatch = cmd.match(/F(\d+(\.\d+)?)/);

    const targetX = xMatch ? Math.max(0, Math.min(270, parseFloat(xMatch[1]))) : undefined;
    const targetY = yMatch ? Math.max(0, Math.min(130, parseFloat(yMatch[1]))) : undefined;
    const targetZ = zMatch ? Math.max(0, Math.min(180, parseFloat(zMatch[1]))) : undefined;
    const feed = fMatch ? Math.max(15, Math.min(220, parseFloat(fMatch[1]))) : undefined;

    state.controlMode = 'gcode';
    state.homingPhase = 'idle';
    state.drivers.X.enableLow = true;
    state.drivers.Y.enableLow = true;

    if (targetX !== undefined) state.axes.X.targetAngleDeg = targetX;
    if (targetY !== undefined) state.axes.Y.targetAngleDeg = targetY;
    if (targetZ !== undefined) state.servo.targetAngleDeg = targetZ;
    if (feed !== undefined) state.config.maxSpeedDegPerSec = feed;

    state.activeGcodeLabel = cmd;
    appendSerialLog(
      state,
      'TX',
      `ok Hareket: X->${state.axes.X.targetAngleDeg.toFixed(1)}° Y->${state.axes.Y.targetAngleDeg.toFixed(1)}° Z->${state.servo.targetAngleDeg.toFixed(0)}°`
    );
    return;
  }

  appendSerialLog(state, 'ERR', `Bilinmeyen komut: ${cmd} (Örnek: G0 X90 Y45 Z60, G28, M114)`);
}

function stepAxisTrapezoidal(
  axis: StepperAxisState,
  driver: A4988DriverState,
  dt: number,
  globalMaxSpeed: number,
  globalAccel: number,
  psuVoltage: number,
  eStopActive: boolean,
  requiredCurrentA: number,
  isHomingSeek: boolean
): { stepped: boolean; hitLimitNow: boolean } {
  let stepped = false;
  let hitLimitNow = false;

  // Decay visual pulse glow
  axis.pulseVisualEnergy = Math.max(0, axis.pulseVisualEnergy - dt * 6.0);

  const canDrive = !eStopActive && driver.enableLow && !driver.thermalShutdown && !driver.overvoltageFault && psuVoltage >= 8.0;

  if (!canDrive) {
    axis.velocityDegPerSec = 0;
    axis.stepFrequencyHz = 0;
    axis.stepPulseHigh = false;
    axis.stalled = false;
    return { stepped, hitLimitNow };
  }

  // Check mechanical limit switch at <= 0.3 deg
  const prevLimit = axis.limitMinTriggered;
  axis.limitMinTriggered = axis.angleDeg <= axis.minDeg + 0.35;
  if (!prevLimit && axis.limitMinTriggered) {
    hitLimitNow = true;
  }

  const effectiveTarget = isHomingSeek ? axis.minDeg - 5 : Math.max(axis.minDeg, Math.min(axis.maxDeg, axis.targetAngleDeg));
  const error = effectiveTarget - axis.angleDeg;

  // Physical limit stop prevents moving negative when X-Min / Y-Min is pressed
  if (axis.limitMinTriggered && error < 0) {
    axis.velocityDegPerSec = 0;
    axis.stepFrequencyHz = 0;
    axis.stepPulseHigh = false;
    return { stepped, hitLimitNow };
  }

  const microCfg = MICROSTEP_TABLE[driver.microstep];
  const degPerStep = microCfg.degPerStep;

  // Check Vref stall condition under mechanical load
  const torqueUnderpowered = driver.iMax < requiredCurrentA;
  axis.stalled = torqueUnderpowered && Math.abs(error) > degPerStep;

  const maxSpeed = Math.min(axis.maxSpeedDegPerSec, globalMaxSpeed) * (psuVoltage / 24.0);
  const accel = Math.min(axis.accelDegPerSec2, globalAccel);

  if (Math.abs(error) <= degPerStep * 0.45 && Math.abs(axis.velocityDegPerSec) < 8) {
    axis.angleDeg = Math.max(axis.minDeg, Math.min(axis.maxDeg, effectiveTarget));
    axis.velocityDegPerSec = 0;
    axis.stepFrequencyHz = 0;
    axis.stepPulseHigh = false;
  } else {
    const dir = error >= 0 ? 1 : -1;
    axis.dirHigh = dir > 0;

    // Braking distance: v^2 / (2a)
    const stoppingDist = (axis.velocityDegPerSec * axis.velocityDegPerSec) / (2 * accel);

    if (Math.abs(error) <= stoppingDist + degPerStep * 0.5 && Math.sign(axis.velocityDegPerSec) === dir) {
      // Decelerate
      axis.velocityDegPerSec -= dir * accel * dt;
      if (Math.sign(axis.velocityDegPerSec) !== dir) axis.velocityDegPerSec = dir * 4;
    } else {
      // Accelerate toward maxSpeed
      axis.velocityDegPerSec += dir * accel * dt;
      if (Math.abs(axis.velocityDegPerSec) > maxSpeed) {
        axis.velocityDegPerSec = dir * maxSpeed;
      }
    }

    const deltaDeg = axis.velocityDegPerSec * dt;
    axis.stepFrequencyHz = Math.abs(axis.velocityDegPerSec) / degPerStep;

    // Accumulate steps
    axis.stepAccumulator += Math.abs(deltaDeg) / degPerStep;
    const discreteSteps = Math.floor(axis.stepAccumulator);

    if (discreteSteps > 0) {
      axis.stepAccumulator -= discreteSteps;
      stepped = true;
      axis.pulseVisualEnergy = 1.0;

      // Overvoltage spike check if 100uF 50V decoupling capacitor is missing!
      if (!driver.capacitorConnected && axis.stepFrequencyHz > 140 && psuVoltage >= 12) {
        driver.vmotPeakV = psuVoltage + 14.5 + Math.random() * 4.5;
        if (driver.vmotPeakV > 35.0) {
          driver.overvoltageFault = true;
        }
      } else {
        driver.vmotPeakV = psuVoltage + (driver.capacitorConnected ? 0.3 : 3.2);
      }

      if (axis.stalled) {
        // Motor misses steps under torque load when Vref is too low
        driver.missedSteps += discreteSteps;
      } else {
        const nextAngle = axis.angleDeg + dir * discreteSteps * degPerStep;
        axis.angleDeg = Math.max(axis.minDeg, Math.min(axis.maxDeg, nextAngle));
        axis.stepsCount = Math.round(axis.angleDeg / degPerStep);
      }
    }
  }

  return { stepped, hitLimitNow };
}

/**
 * Main physics & electronics tick (called per frame with clamped dt)
 */
export function stepLabPhysics(state: LabSimulationState, rawDt: number): void {
  const dt = Math.min(0.05, Math.max(0.001, rawDt));
  state.oscSimTime += dt;

  // Handle control modes
  if (!state.eStopActive) {
    if (state.controlMode === 'potentiometer') {
      // Potentiometer A0 maps 0..1023 -> speed multiplier & sweep or Y target
      const norm = state.inputs.potentiometerRaw / 1023;
      state.config.maxSpeedDegPerSec = Math.round(20 + norm * 160);
      state.activeGcodeLabel = `POT A0 HIZ: ${state.config.maxSpeedDegPerSec}°/s`;
    } else if (state.controlMode === 'joystick') {
      const deadzone = 0.08;
      const jx = Math.abs(state.inputs.joystickX) > deadzone ? state.inputs.joystickX : 0;
      const jy = Math.abs(state.inputs.joystickY) > deadzone ? state.inputs.joystickY : 0;
      const potSpeedScale = 0.35 + (state.inputs.potentiometerRaw / 1023) * 1.1;

      if (jx !== 0) {
        state.axes.X.targetAngleDeg = Math.max(
          state.axes.X.minDeg,
          Math.min(state.axes.X.maxDeg, state.axes.X.angleDeg + jx * 90 * potSpeedScale * dt * 4)
        );
      }
      if (jy !== 0) {
        state.axes.Y.targetAngleDeg = Math.max(
          state.axes.Y.minDeg,
          Math.min(state.axes.Y.maxDeg, state.axes.Y.angleDeg + jy * 70 * potSpeedScale * dt * 4)
        );
      }
      state.activeGcodeLabel = `JOYSTICK MANUEL (X:${state.axes.X.angleDeg.toFixed(0)}° Y:${state.axes.Y.angleDeg.toFixed(0)}°)`;
    }
  }

  // Homing Sequence State Machine (G28)
  if (state.homingPhase !== 'idle' && state.homingPhase !== 'complete' && !state.eStopActive) {
    if (state.homingPhase === 'seeking_x_min') {
      if (state.axes.X.angleDeg <= 0.4) {
        state.axes.X.limitMinTriggered = true;
        state.axes.X.stepsCount = 0;
        state.axes.X.targetAngleDeg = 10;
        state.homingPhase = 'backing_off_x';
        appendSerialLog(state, 'SYS', 'X-Min Limit Switch (Pin 10) tetiklendi (LOW)! Geri çekiliyor...');
      }
    } else if (state.homingPhase === 'backing_off_x') {
      if (Math.abs(state.axes.X.angleDeg - 10) < 0.8) {
        state.homingPhase = 'seeking_y_min';
        appendSerialLog(state, 'SYS', 'Y-Min Limit Switch (Pin 11) aranıyor...');
      }
    } else if (state.homingPhase === 'seeking_y_min') {
      if (state.axes.Y.angleDeg <= 0.4) {
        state.axes.Y.limitMinTriggered = true;
        state.axes.Y.stepsCount = 0;
        state.axes.Y.targetAngleDeg = 12;
        state.homingPhase = 'backing_off_y';
        appendSerialLog(state, 'SYS', 'Y-Min Limit Switch (Pin 11) tetiklendi (LOW)! Sıfır noktası kalibre edildi.');
      }
    } else if (state.homingPhase === 'backing_off_y') {
      if (Math.abs(state.axes.Y.angleDeg - 12) < 0.8) {
        state.axes.X.targetAngleDeg = 90;
        state.axes.Y.targetAngleDeg = 45;
        state.servo.targetAngleDeg = 35;
        state.homingPhase = 'moving_to_park';
      }
    } else if (state.homingPhase === 'moving_to_park') {
      if (
        Math.abs(state.axes.X.angleDeg - 90) < 0.8 &&
        Math.abs(state.axes.Y.angleDeg - 45) < 0.8
      ) {
        state.homingPhase = 'complete';
        state.activeGcodeLabel = 'HOMING TAMAMLANDI (X90 Y45)';
        appendSerialLog(state, 'TX', 'ok G28: Sıfırlama tamamlandı. Park: X90.0° Y45.0°');
      }
    }
  }

  // G-Code queue progression
  if (
    state.controlMode === 'gcode' &&
    state.homingPhase === 'idle' &&
    state.gcodeQueue.length > 0 &&
    !state.eStopActive
  ) {
    const xErr = Math.abs(state.axes.X.angleDeg - state.axes.X.targetAngleDeg);
    const yErr = Math.abs(state.axes.Y.angleDeg - state.axes.Y.targetAngleDeg);
    const zErr = Math.abs(state.servo.angleDeg - state.servo.targetAngleDeg);
    if (xErr < 0.8 && yErr < 0.8 && zErr < 1.5) {
      const nextCmd = state.gcodeQueue.shift();
      if (nextCmd) {
        if (nextCmd.x !== undefined) state.axes.X.targetAngleDeg = Math.max(0, Math.min(270, nextCmd.x));
        if (nextCmd.y !== undefined) state.axes.Y.targetAngleDeg = Math.max(0, Math.min(130, nextCmd.y));
        if (nextCmd.z !== undefined) state.servo.targetAngleDeg = Math.max(0, Math.min(180, nextCmd.z));
        if (nextCmd.feed !== undefined) state.config.maxSpeedDegPerSec = nextCmd.feed;
        state.activeGcodeLabel = nextCmd.label ?? `G0 X${state.axes.X.targetAngleDeg.toFixed(0)} Y${state.axes.Y.targetAngleDeg.toFixed(0)} Z${state.servo.targetAngleDeg.toFixed(0)}`;
      }
    }
  }

  const prevXOver = state.drivers.X.overvoltageFault;
  const prevYOver = state.drivers.Y.overvoltageFault;

  const resX = stepAxisTrapezoidal(
    state.axes.X,
    state.drivers.X,
    dt,
    state.config.maxSpeedDegPerSec,
    state.config.accelDegPerSec2,
    state.config.psuVoltage,
    state.eStopActive,
    0.42,
    state.homingPhase === 'seeking_x_min'
  );

  const resY = stepAxisTrapezoidal(
    state.axes.Y,
    state.drivers.Y,
    dt,
    state.config.maxSpeedDegPerSec,
    state.config.accelDegPerSec2,
    state.config.psuVoltage,
    state.eStopActive,
    0.55,
    state.homingPhase === 'seeking_y_min'
  );

  if (resX.hitLimitNow && state.homingPhase === 'idle') {
    appendSerialLog(state, 'WARN', 'X-Min Limit Switch (Pin 10) fiziksel olarak basıldı (LOW).');
  }
  if (resY.hitLimitNow && state.homingPhase === 'idle') {
    appendSerialLog(state, 'WARN', 'Y-Min Limit Switch (Pin 11) fiziksel olarak basıldı (LOW).');
  }
  if (!prevXOver && state.drivers.X.overvoltageFault) {
    appendSerialLog(state, 'ERR', 'KRİTİK ARIZA: A4988 X-Sürücüde 100µF dekuplaj kondansatörü yok! VMOT voltaj piki (>35V) sürücüyü yaktı!');
  }
  if (!prevYOver && state.drivers.Y.overvoltageFault) {
    appendSerialLog(state, 'ERR', 'KRİTİK ARIZA: A4988 Y-Sürücüde 100µF dekuplaj kondansatörü yok! VMOT voltaj piki (>35V) sürücüyü yaktı!');
  }

  // Update MG996R Servo Motor (Pin 9 - 50Hz PWM 500..2500us)
  const servoDiff = state.servo.targetAngleDeg - state.servo.angleDeg;
  const servoMoving = !state.eStopActive && Math.abs(servoDiff) > 0.3;
  if (!state.eStopActive) {
    const servoSpeed = 190; // deg/s
    const step = Math.sign(servoDiff) * Math.min(Math.abs(servoDiff), servoSpeed * dt);
    state.servo.angleDeg = Math.max(0, Math.min(180, state.servo.angleDeg + step));
  }
  state.servo.pwmPulseUs = 500 + (state.servo.angleDeg / 180) * 2000;
  state.servo.currentAmps = state.eStopActive ? 0.02 : servoMoving ? 1.35 : 0.14;

  const prevServoWarn = state.servo.overcurrentWarning;
  state.servo.overcurrentWarning = state.servo.powerSource === 'arduino_5v' && state.servo.currentAmps > 0.75;
  if (!prevServoWarn && state.servo.overcurrentWarning) {
    appendSerialLog(state, 'ERR', 'AŞIRI AKIM UYARISI: MG996R Servo Arduino 5V pininden >1.2A çekiyor! Regülatör çöküyor (Harici LM2596 5V 3A kullanın).');
  }

  // Thermal model for A4988 drivers
  const updateDriverThermal = (drv: A4988DriverState, axisMoving: boolean) => {
    const active = !state.eStopActive && drv.enableLow && !drv.thermalShutdown && !drv.overvoltageFault;
    if (active) {
      // Holding current ~70% of I_max, dynamic ~100%
      drv.coilCurrentA = drv.iMax * (axisMoving ? 0.96 : 0.68);
      // Ambient 24C + I^2 * thermalCoeff
      const targetTemp = 24 + drv.coilCurrentA * drv.coilCurrentA * 56;
      drv.temperatureC += (targetTemp - drv.temperatureC) * Math.min(1, dt * 0.45);
      if (drv.temperatureC >= 150) {
        drv.thermalShutdown = true;
        appendSerialLog(state, 'ERR', `TERMAL KORUMA: ${drv.label} 150°C aştı (Vref=${drv.vref.toFixed(2)}V, I_max=${drv.iMax.toFixed(2)}A)!`);
      }
    } else {
      drv.coilCurrentA = 0;
      drv.temperatureC += (24.5 - drv.temperatureC) * Math.min(1, dt * 0.35);
    }
  };

  updateDriverThermal(state.drivers.X, state.axes.X.stepFrequencyHz > 1);
  updateDriverThermal(state.drivers.Y, state.axes.Y.stepFrequencyHz > 1);
  updateDriverThermal(state.drivers.Z, false);

  // ACS712 5A Current Sensor & Power Bus Calculation
  state.telemetry.psuVoltage = state.config.psuVoltage;
  state.telemetry.logicVoltage = state.servo.overcurrentWarning ? 3.65 : 5.0;

  const servoRailCurrent = state.servo.powerSource === 'external_lm2596' ? state.servo.currentAmps * 0.25 : state.servo.currentAmps;
  const totalAmps = 0.08 + state.drivers.X.coilCurrentA + state.drivers.Y.coilCurrentA + servoRailCurrent;
  state.telemetry.acs712CurrentAmps = Number(totalAmps.toFixed(2));
  state.telemetry.acs712VoltageV = Number((2.5 + totalAmps * 0.185).toFixed(3));
  state.telemetry.acs712AdcRaw = Math.min(1023, Math.round((state.telemetry.acs712VoltageV / 5.0) * 1023));
  state.telemetry.totalPowerWatts = Number((state.telemetry.psuVoltage * (state.drivers.X.coilCurrentA + state.drivers.Y.coilCurrentA) + 5.0 * (0.08 + state.servo.currentAmps)).toFixed(1));

  // Gripper cube interaction check (when arm is near target zone X~90..115, Y~20..42, servo closed > 105)
  const nearPickZone = Math.abs(state.axes.X.angleDeg - 102) < 16 && state.axes.Y.angleDeg < 45;
  if (state.servo.angleDeg > 105 && nearPickZone) {
    state.telemetry.gripperCubeGrabbed = true;
  } else if (state.servo.angleDeg < 70) {
    state.telemetry.gripperCubeGrabbed = false;
  }

  // Sample Oscilloscope Ring Buffer (CH1: STEP or Servo PWM, CH2: DIR or 5V Logic)
  const probe = state.config.oscProbeTarget;
  const subSamples = 4;
  for (let s = 0; s < subSamples; s++) {
    const sampleT = state.oscSimTime + (s / subSamples) * dt;
    let ch1 = 0;
    let ch2 = 0;

    if (probe === 'SERVO') {
      // 50Hz = 20ms period, pulse width = pwmPulseUs / 1_000_000
      const period = 0.02;
      const phase = (sampleT % period) / period;
      const duty = state.eStopActive ? 0 : state.servo.pwmPulseUs / 20000;
      ch1 = phase < duty ? 5.0 : 0.0;
      ch2 = state.telemetry.logicVoltage;
    } else {
      const ax = probe === 'X' ? state.axes.X : state.axes.Y;
      const freq = ax.stepFrequencyHz;
      if (freq > 0.5 && !state.eStopActive) {
        // Visually readable frequency wrapping for oscilloscope
        const phase = (sampleT * freq) % 1;
        ch1 = phase < 0.35 ? 5.0 : 0.0; // STEP pulse 35% duty square wave
      } else {
        ch1 = 0.0;
      }
      ch2 = ax.dirHigh ? 5.0 : 0.0; // DIR pin state
    }

    state.oscBuffer.push({ t: sampleT, ch1Step: ch1, ch2DirOrPwm: ch2 });
    if (state.oscBuffer.length > 180) {
      state.oscBuffer.shift();
    }
  }
}
