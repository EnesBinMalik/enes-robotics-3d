import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  Eye,
  FileText,
  Home,
  Power,
  RotateCcw,
  Sliders,
  Terminal,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  ControlMode,
  LabSimulationState,
  MicrostepMode,
  ServoPowerSource,
  appendSerialLog,
  createInitialLabState,
  executeSerialCommand,
  setDriverMicrostep,
  setDriverVref,
  solveArmInverseKinematics,
} from './simulation/circuitPhysics';
import {
  DEFAULT_ARDUINO_INO,
  STEPPER_SOLVER_CPP,
  generateTechnicalReport,
} from './simulation/arduinoCode';
import { compileAndUploadArduinoCode } from './simulation/arduinoInterpreter';
import {
  CameraPreset,
  RoboticsSceneHandle,
  initRobotics3DScene,
} from './three/robotics3DScene';
import { OscilloscopeCanvas } from './components/OscilloscopeCanvas';
import { ArduinoIdePanel } from './components/ArduinoIdePanel';

type DockTab = 'control' | 'drivers' | 'scope' | 'ide' | 'pinout';

interface UiSnapshot {
  xAngle: number;
  xTarget: number;
  xSteps: number;
  xFreq: number;
  xLimit: boolean;
  xStall: boolean;
  xDir: boolean;

  yAngle: number;
  yTarget: number;
  ySteps: number;
  yFreq: number;
  yLimit: boolean;
  yStall: boolean;
  yDir: boolean;

  servoAngle: number;
  servoTarget: number;
  servoPwmUs: number;
  servoPower: ServoPowerSource;
  servoOvercurrent: boolean;

  vrefX: number;
  iMaxX: number;
  tempX: number;
  capX: boolean;
  faultOverX: boolean;
  faultThermX: boolean;
  missedX: number;
  msX: MicrostepMode;
  enX: boolean;

  vrefY: number;
  iMaxY: number;
  tempY: number;
  capY: boolean;
  faultOverY: boolean;
  faultThermY: boolean;
  missedY: number;
  msY: MicrostepMode;
  enY: boolean;

  eStop: boolean;
  controlMode: ControlMode;
  potRaw: number;
  joyX: number;
  joyY: number;
  psuVoltage: number;
  logicVoltage: number;
  acsCurrent: number;
  acsVoltage: number;
  acsAdc: number;
  totalWatts: number;
  xRayMode: boolean;
  probeTarget: 'X' | 'Y' | 'SERVO';
  activeLabel: string;
  cubeGrabbed: boolean;
  serialLogs: LabSimulationState['serialLogs'];
}

function buildSnapshot(st: LabSimulationState): UiSnapshot {
  return {
    xAngle: st.axes.X.angleDeg,
    xTarget: st.axes.X.targetAngleDeg,
    xSteps: st.axes.X.stepsCount,
    xFreq: st.axes.X.stepFrequencyHz,
    xLimit: st.axes.X.limitMinTriggered,
    xStall: st.axes.X.stalled,
    xDir: st.axes.X.dirHigh,

    yAngle: st.axes.Y.angleDeg,
    yTarget: st.axes.Y.targetAngleDeg,
    ySteps: st.axes.Y.stepsCount,
    yFreq: st.axes.Y.stepFrequencyHz,
    yLimit: st.axes.Y.limitMinTriggered,
    yStall: st.axes.Y.stalled,
    yDir: st.axes.Y.dirHigh,

    servoAngle: st.servo.angleDeg,
    servoTarget: st.servo.targetAngleDeg,
    servoPwmUs: st.servo.pwmPulseUs,
    servoPower: st.servo.powerSource,
    servoOvercurrent: st.servo.overcurrentWarning,

    vrefX: st.drivers.X.vref,
    iMaxX: st.drivers.X.iMax,
    tempX: st.drivers.X.temperatureC,
    capX: st.drivers.X.capacitorConnected,
    faultOverX: st.drivers.X.overvoltageFault,
    faultThermX: st.drivers.X.thermalShutdown,
    missedX: st.drivers.X.missedSteps,
    msX: st.drivers.X.microstep,
    enX: st.drivers.X.enableLow,

    vrefY: st.drivers.Y.vref,
    iMaxY: st.drivers.Y.iMax,
    tempY: st.drivers.Y.temperatureC,
    capY: st.drivers.Y.capacitorConnected,
    faultOverY: st.drivers.Y.overvoltageFault,
    faultThermY: st.drivers.Y.thermalShutdown,
    missedY: st.drivers.Y.missedSteps,
    msY: st.drivers.Y.microstep,
    enY: st.drivers.Y.enableLow,

    eStop: st.eStopActive,
    controlMode: st.controlMode,
    potRaw: st.inputs.potentiometerRaw,
    joyX: st.inputs.joystickX,
    joyY: st.inputs.joystickY,
    psuVoltage: st.telemetry.psuVoltage,
    logicVoltage: st.telemetry.logicVoltage,
    acsCurrent: st.telemetry.acs712CurrentAmps,
    acsVoltage: st.telemetry.acs712VoltageV,
    acsAdc: st.telemetry.acs712AdcRaw,
    totalWatts: st.telemetry.totalPowerWatts,
    xRayMode: st.config.xRayMode,
    probeTarget: st.config.oscProbeTarget,
    activeLabel: st.activeGcodeLabel,
    cubeGrabbed: st.telemetry.gripperCubeGrabbed,
    serialLogs: [...st.serialLogs],
  };
}

function triggerDownload(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export default function App() {
  const stateRef = useRef<LabSimulationState>(createInitialLabState());
  const sceneHandleRef = useRef<RoboticsSceneHandle | null>(null);
  const canvasMountRef = useRef<HTMLDivElement | null>(null);

  const [snap, setSnap] = useState<UiSnapshot>(() => buildSnapshot(stateRef.current));
  const [activeTab, setActiveTab] = useState<DockTab>('control');
  const [dockOpen, setDockOpen] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview');
  const [showSplashPlaque, setShowSplashPlaque] = useState(true);
  const [showReportModal, setShowReportModal] = useState(false);

  const [arduinoCode, setArduinoCode] = useState(DEFAULT_ARDUINO_INO);
  const [compileStatus, setCompileStatus] = useState<{ ok: boolean; summary: string } | null>(null);

  const [selectedPart, setSelectedPart] = useState<{
    id: string;
    label: string;
    detail: string;
  } | null>(null);

  // Inverse Kinematics Inputs
  const [ikReachMm, setIkReachMm] = useState(195);
  const [ikHeightMm, setIkHeightMm] = useState(110);
  const [ikAzimuthDeg, setIkAzimuthDeg] = useState(90);

  const syncSnap = useCallback(() => {
    setSnap(buildSnapshot(stateRef.current));
  }, []);

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const handle = initRobotics3DScene(mountEl, stateRef, {
      onSelectComponent: (id, label, detail) => {
        setSelectedPart({ id, label, detail });
      },
      onToggleEStop: () => {
        const st = stateRef.current;
        st.eStopActive = !st.eStopActive;
        if (st.eStopActive) {
          st.drivers.X.enableLow = false;
          st.drivers.Y.enableLow = false;
          appendSerialLog(st, 'ERR', 'E-STOP (Pin D12): Acil durum butonu basıldı! Tüm motor gücü kesildi.');
        } else {
          st.drivers.X.enableLow = true;
          st.drivers.Y.enableLow = true;
          appendSerialLog(st, 'SYS', 'E-STOP sıfırlandı. Sürücüler tekrar enerjilendi (ENABLE=LOW).');
        }
        syncSnap();
      },
      onToggleCapacitor: (axis) => {
        const st = stateRef.current;
        const drv = st.drivers[axis];
        drv.capacitorConnected = !drv.capacitorConnected;
        appendSerialLog(
          st,
          drv.capacitorConnected ? 'SYS' : 'WARN',
          `${axis}-Sürücü 100µF 50V kondansatörü ${drv.capacitorConnected ? 'BAĞLANDI' : 'DEVREDEN ÇIKARILDI (Voltaj piki riski!)'}.`
        );
        syncSnap();
      },
      onAdjustVref: (axis, delta) => {
        const st = stateRef.current;
        setDriverVref(st.drivers[axis], st.drivers[axis].vref + delta);
        syncSnap();
      },
      onHudSync: syncSnap,
    });

    sceneHandleRef.current = handle;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      handle.dispose();
      sceneHandleRef.current = null;
    };
  }, [syncSnap]);

  const handleCameraSwitch = (preset: CameraPreset) => {
    setCameraPreset(preset);
    sceneHandleRef.current?.setCameraPreset(preset);
  };

  const toggleEStop = () => {
    const st = stateRef.current;
    st.eStopActive = !st.eStopActive;
    if (st.eStopActive) {
      st.drivers.X.enableLow = false;
      st.drivers.Y.enableLow = false;
      appendSerialLog(st, 'ERR', 'E-STOP (Pin D12): Donanım kesmesi aktif! ENABLE=HIGH.');
    } else {
      st.drivers.X.enableLow = true;
      st.drivers.Y.enableLow = true;
      appendSerialLog(st, 'SYS', 'E-STOP sıfırlandı. ENABLE=LOW.');
    }
    syncSnap();
  };

  const clearFaults = () => {
    const st = stateRef.current;
    st.eStopActive = false;
    st.drivers.X.overvoltageFault = false;
    st.drivers.Y.overvoltageFault = false;
    st.drivers.X.thermalShutdown = false;
    st.drivers.Y.thermalShutdown = false;
    st.drivers.X.temperatureC = 36;
    st.drivers.Y.temperatureC = 38;
    st.drivers.X.missedSteps = 0;
    st.drivers.Y.missedSteps = 0;
    st.drivers.X.enableLow = true;
    st.drivers.Y.enableLow = true;
    appendSerialLog(st, 'SYS', 'M999: Tüm termal/voltaj arızaları temizlendi.');
    syncSnap();
  };

  const runPickAndPlaceDemo = () => {
    const st = stateRef.current;
    if (st.eStopActive) return;
    st.controlMode = 'gcode';
    st.homingPhase = 'idle';
    st.drivers.X.enableLow = true;
    st.drivers.Y.enableLow = true;
    st.axes.X.targetAngleDeg = 102;
    st.axes.Y.targetAngleDeg = 45;
    st.servo.targetAngleDeg = 15;
    st.activeGcodeLabel = 'OTOMATİK KÜP TAŞIMA SEKANS';
    st.gcodeQueue = [
      { x: 102, y: 24, z: 15, label: 'Küp İniş (X102 Y24)' },
      { x: 102, y: 24, z: 145, label: 'MG996R Kavrama (Z145)' },
      { x: 102, y: 68, z: 145, label: 'Kaldırma (Y68)' },
      { x: 175, y: 68, z: 145, label: 'Hedef Dönüş (X175)' },
      { x: 175, y: 28, z: 145, label: 'Bırakma İnişi (Y28)' },
      { x: 175, y: 28, z: 25, label: 'Gripper Aç (Z25)' },
      { x: 90, y: 45, z: 35, label: 'Park (X90 Y45)' },
    ];
    appendSerialLog(st, 'TX', 'Pick & Place demo sekansı başlatıldı (7 adım).');
    syncSnap();
  };

  const handleCompileUpload = () => {
    const res = compileAndUploadArduinoCode(arduinoCode, stateRef.current);
    if (res.success) {
      setCompileStatus({
        ok: true,
        summary: `Derleme ve yükleme başarılı · Mikro-adım: 1/${res.appliedMicrostep ?? snap.msX} · Hız: ${res.appliedMaxSpeed ?? 95}°/s`,
      });
    } else {
      setCompileStatus({
        ok: false,
        summary: res.errors[0] || 'Derleme hatası.',
      });
    }
    syncSnap();
  };

  const hasAnyFault =
    snap.eStop ||
    snap.faultOverX ||
    snap.faultOverY ||
    snap.faultThermX ||
    snap.faultThermY ||
    snap.servoOvercurrent ||
    snap.xStall ||
    snap.yStall;

  const activeProbeFreq =
    snap.probeTarget === 'SERVO' ? 50 : snap.probeTarget === 'Y' ? snap.yFreq : snap.xFreq;
  const activeProbeDuty =
    snap.probeTarget === 'SERVO' ? (snap.servoPwmUs / 20000) * 100 : activeProbeFreq > 0.5 ? 35 : 0;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#090d12] select-none">
      {/* Dedicated WebGL Mount Container (100% Full Viewport) */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* 3-ZONE TOP ENGINEERING BAR */}
      <header className="absolute top-0 left-0 right-0 z-20 h-12 px-5 flex items-center justify-between gap-8 bg-[#0b1017]/95 border-b border-slate-800">
        {/* Zone 1: Brand Title */}
        <div className="font-display text-sm md:text-base font-bold tracking-wide text-slate-100 whitespace-nowrap shrink-0">
          ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0
        </div>

        {/* Zone 2: Camera View Links (Single-line text nav) */}
        <nav className="hidden lg:flex items-center gap-6 text-xs font-medium">
          {(
            [
              ['overview', 'Genel Bakış'],
              ['arm', 'Robotik Kol'],
              ['electronics', 'A4988 & PCB'],
              ['scope', 'Osiloskop & PSU'],
              ['human', 'E-Stop & OLED'],
            ] as Array<[CameraPreset, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => handleCameraSwitch(id)}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                cameraPreset === id
                  ? 'border-cyan-400 text-cyan-300'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: Primary Safety & Report Actions */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            onClick={() => {
              stateRef.current.config.xRayMode = !stateRef.current.config.xRayMode;
              syncSnap();
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              snap.xRayMode
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            X-Ray Akım
          </button>

          <button
            onClick={toggleEStop}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 ${
              snap.eStop
                ? 'bg-rose-600 border-rose-400 text-white'
                : 'bg-rose-950/80 border-rose-700/70 text-rose-200 hover:bg-rose-900'
            }`}
          >
            <Power className="w-3.5 h-3.5" />
            {snap.eStop ? 'E-STOP AÇ' : 'E-STOP'}
          </button>

          <button
            onClick={() => setShowReportModal(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            Teknik Rapor
          </button>
        </div>
      </header>

      {/* OPENING OWNERSHIP PLAQUE (Non-blocking top-left below header, keeps 3D center 100% open) */}
      {showSplashPlaque && (
        <div className="absolute top-16 left-5 z-20 max-w-md bg-[#0b1017]/95 border border-slate-700 rounded p-4 shadow-xl">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="font-display text-sm font-bold text-amber-300">
                ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0
              </div>
              <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                Arduino Mega 2560, CNC Shield v3, 3× A4988 (Vref & 100µF koruma), NEMA 17 step
                motorlar, MG996R servo tutucu ve canlı osiloskop gerçek zamanlı simülasyon masası.
              </p>
              <div className="mt-2.5 flex items-center gap-2 text-[11px] font-mono-tabular text-cyan-300">
                <span>VMOT: {snap.psuVoltage.toFixed(1)}V</span>
                <span className="text-slate-600">·</span>
                <span>I: {snap.acsCurrent.toFixed(2)}A</span>
                <span className="text-slate-600">·</span>
                <span>1/{snap.msX} Step</span>
              </div>
            </div>
            <button
              onClick={() => setShowSplashPlaque(false)}
              aria-label="Açılış kartını kapat"
              className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* LIVE TELEMETRY & FAULT RIBBON (Top-Right compact unboxed bar) */}
      <div className="absolute top-16 right-5 z-20 flex flex-col items-end gap-2 pointer-events-none">
        <div className="bg-[#0b1017]/95 border border-slate-800 rounded px-3.5 py-2 flex items-center gap-4 text-xs font-mono-tabular pointer-events-auto">
          <div>
            <span className="text-slate-400 mr-1.5">X:</span>
            <span className="text-cyan-300 font-semibold">{snap.xAngle.toFixed(1)}°</span>
          </div>
          <div>
            <span className="text-slate-400 mr-1.5">Y:</span>
            <span className="text-cyan-300 font-semibold">{snap.yAngle.toFixed(1)}°</span>
          </div>
          <div>
            <span className="text-slate-400 mr-1.5">Z:</span>
            <span className="text-amber-300 font-semibold">{snap.servoAngle.toFixed(0)}°</span>
          </div>
          <div>
            <span className="text-slate-400 mr-1.5">ACS712:</span>
            <span className="text-emerald-300 font-semibold">{snap.acsCurrent.toFixed(2)} A</span>
          </div>
          <div>
            <span className="text-slate-400 mr-1.5">VDD:</span>
            <span className={snap.logicVoltage < 4.5 ? 'text-rose-400 font-semibold' : 'text-slate-200'}>
              {snap.logicVoltage.toFixed(2)}V
            </span>
          </div>
        </div>

        {hasAnyFault && (
          <div className="bg-rose-950/95 border border-rose-500/70 rounded px-3.5 py-2 flex items-center gap-3 text-xs text-rose-100 pointer-events-auto max-w-md">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span className="truncate">
              {snap.eStop
                ? 'E-STOP AKTİF (Pin D12): Motorlar devre dışı.'
                : snap.faultOverX || snap.faultOverY
                  ? 'AŞIRI VOLTAJ ARIZASI: 100µF 50V kondansatör eksik!'
                  : snap.faultThermX || snap.faultThermY
                    ? 'TERMAL KORUMA: A4988 sürücü 150°C aştı!'
                    : snap.servoOvercurrent
                      ? 'AŞIRI AKIM: MG996R Arduino 5V pinini çökertiyor!'
                      : 'ADIM KAÇIRMA (STALL): Vref akım limiti yetersiz!'}
            </span>
            <button
              onClick={clearFaults}
              className="px-2 py-0.5 text-[11px] font-semibold bg-rose-600 hover:bg-rose-500 text-white rounded shrink-0"
            >
              Sıfırla
            </button>
          </div>
        )}

        {selectedPart && (
          <div className="bg-[#0b1017]/95 border border-cyan-500/40 rounded p-3 max-w-sm text-xs pointer-events-auto">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-cyan-300">{selectedPart.label}</span>
              <button
                onClick={() => setSelectedPart(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="mt-1 text-slate-300 leading-relaxed">{selectedPart.detail}</p>
          </div>
        )}
      </div>

      {/* COLLAPSIBLE BOTTOM ENGINEERING DOCK */}
      <div
        className="absolute bottom-3 left-1/2 z-20 w-[min(1080px,96vw)] transition-transform duration-200 ease-out"
        style={{
          transform: dockOpen ? 'translate(-50%, 0)' : 'translate(-50%, calc(100% - 34px))',
        }}
      >
        {/* Dock Collapse Toggle Handle */}
        <div className="flex justify-center">
          <button
            onClick={() => setDockOpen((v) => !v)}
            className="flex items-center gap-1.5 px-4 py-1 text-[11px] font-medium bg-[#0b1017] border border-b-0 border-slate-700 text-slate-300 hover:text-white rounded-t"
          >
            {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            {dockOpen ? 'Kontrol Panelini Gizle (H)' : 'Kontrol Panelini Aç (H)'}
          </button>
        </div>

        {/* Dock Container */}
        <div className="bg-[#0b1017]/96 border border-slate-800 rounded-md shadow-2xl overflow-hidden">
          {/* Tab Strip */}
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800 bg-slate-900/90 overflow-x-auto">
            <div className="flex items-center gap-1">
              {(
                [
                  ['control', 'Kontrol & Kinematik', Sliders],
                  ['drivers', 'A4988 Vref & Güç', Zap],
                  ['scope', 'Dijital Osiloskop', Activity],
                  ['ide', 'Arduino C++ & Seri', Terminal],
                  ['pinout', 'Pinout & Datasheet', Cpu],
                ] as Array<[DockTab, string, React.ElementType]>
              ).map(([tabId, label, Icon]) => (
                <button
                  key={tabId}
                  onClick={() => setActiveTab(tabId)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === tabId
                      ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40'
                      : 'text-slate-400 hover:text-slate-100 border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            <div className="hidden md:flex items-center gap-2 text-[11px] font-mono-tabular text-slate-400 shrink-0 pl-3">
              <span>{snap.activeLabel}</span>
            </div>
          </div>

          {/* Active Tab Content */}
          <div className="p-3.5">
            {activeTab === 'control' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Col 1: Joint Angles & Gripper */}
                <div className="lg:col-span-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">Eksen Açıları & Servo</span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => executeSerialCommand(stateRef.current, 'G28')}
                        className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded border border-slate-700 whitespace-nowrap"
                      >
                        <Home className="w-3 h-3" />
                        Sıfırla (G28)
                      </button>
                      <button
                        onClick={runPickAndPlaceDemo}
                        className="px-2 py-1 text-[11px] font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded whitespace-nowrap"
                      >
                        Küp Taşı
                      </button>
                    </div>
                  </div>

                  {/* X Axis */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono-tabular">
                      <span className="text-slate-400">
                        X Gövde (Pin D2/D5) {snap.xLimit ? '· [X-MIN BASILI]' : ''}
                      </span>
                      <span className="text-cyan-300">
                        {snap.xAngle.toFixed(1)}° ({snap.xSteps} stp)
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={270}
                      step={1}
                      value={snap.xTarget}
                      onChange={(e) => {
                        stateRef.current.controlMode = 'gcode';
                        stateRef.current.homingPhase = 'idle';
                        stateRef.current.axes.X.targetAngleDeg = Number(e.target.value);
                        syncSnap();
                      }}
                      className="w-full lab-slider"
                    />
                  </div>

                  {/* Y Axis */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono-tabular">
                      <span className="text-slate-400">
                        Y Alt Kol (Pin D3/D6) {snap.yLimit ? '· [Y-MIN BASILI]' : ''}
                      </span>
                      <span className="text-cyan-300">
                        {snap.yAngle.toFixed(1)}° ({snap.ySteps} stp)
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={130}
                      step={1}
                      value={snap.yTarget}
                      onChange={(e) => {
                        stateRef.current.controlMode = 'gcode';
                        stateRef.current.homingPhase = 'idle';
                        stateRef.current.axes.Y.targetAngleDeg = Number(e.target.value);
                        syncSnap();
                      }}
                      className="w-full lab-slider"
                    />
                  </div>

                  {/* Z MG996R Servo */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono-tabular">
                      <span className="text-slate-400">MG996R Gripper (Pin D9)</span>
                      <span className="text-amber-300">
                        {snap.servoAngle.toFixed(0)}° · {Math.round(snap.servoPwmUs)} µs
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={180}
                      step={1}
                      value={snap.servoTarget}
                      onChange={(e) => {
                        stateRef.current.servo.targetAngleDeg = Number(e.target.value);
                        syncSnap();
                      }}
                      className="w-full lab-slider"
                    />
                  </div>
                </div>

                {/* Col 2: Inverse Kinematics (IK) */}
                <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-800 pt-3 lg:pt-0 lg:pl-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">Ters Kinematik (IK Çözücü)</span>
                    <button
                      onClick={() => {
                        const ik = solveArmInverseKinematics(ikReachMm, ikHeightMm, ikAzimuthDeg);
                        stateRef.current.controlMode = 'gcode';
                        stateRef.current.homingPhase = 'idle';
                        stateRef.current.axes.X.targetAngleDeg = ik.xDeg;
                        stateRef.current.axes.Y.targetAngleDeg = ik.yDeg;
                        stateRef.current.activeGcodeLabel = `IK -> X:${ik.xDeg}° Y:${ik.yDeg}°`;
                        syncSnap();
                      }}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded whitespace-nowrap"
                    >
                      IK Uygula
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-tabular">
                    <label className="flex flex-col gap-1 text-slate-400">
                      Uzanım R (mm)
                      <input
                        type="number"
                        min={60}
                        max={270}
                        value={ikReachMm}
                        onChange={(e) => setIkReachMm(Number(e.target.value))}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-slate-400">
                      Yükseklik H (mm)
                      <input
                        type="number"
                        min={10}
                        max={230}
                        value={ikHeightMm}
                        onChange={(e) => setIkHeightMm(Number(e.target.value))}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-slate-400">
                      Azimut θ (°)
                      <input
                        type="number"
                        min={0}
                        max={270}
                        value={ikAzimuthDeg}
                        onChange={(e) => setIkAzimuthDeg(Number(e.target.value))}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-slate-100"
                      />
                    </label>
                  </div>

                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-[11px] font-mono-tabular">
                      <span className="text-slate-400">10kΩ Potansiyometre Hız (Pin A0)</span>
                      <span className="text-slate-200">
                        ADC: {snap.potRaw} · {Math.round(20 + (snap.potRaw / 1023) * 160)} °/s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1023}
                      value={snap.potRaw}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        stateRef.current.inputs.potentiometerRaw = val;
                        stateRef.current.config.maxSpeedDegPerSec = Math.round(20 + (val / 1023) * 160);
                        syncSnap();
                      }}
                      className="w-full lab-slider"
                    />
                  </div>
                </div>

                {/* Col 3: Interactive Analog Joystick & Mode */}
                <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-800 pt-3 lg:pt-0 lg:pl-4 flex items-center justify-between gap-3">
                  <div className="space-y-2 flex-1">
                    <span className="text-xs font-semibold text-slate-200 block">
                      Analog Joystick (A1/A2/D13)
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {(
                        [
                          ['gcode', 'G-Code'],
                          ['joystick', 'Joystick'],
                          ['potentiometer', 'Pot A0'],
                        ] as Array<[ControlMode, string]>
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          onClick={() => {
                            stateRef.current.controlMode = m;
                            syncSnap();
                          }}
                          className={`px-2 py-1 text-[11px] rounded border whitespace-nowrap ${
                            snap.controlMode === m
                              ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                              : 'bg-slate-900 border-slate-700 text-slate-400'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="text-[11px] font-mono-tabular text-slate-400">
                      VRx: {Math.round((snap.joyX + 1) * 511.5)} · VRy: {Math.round((snap.joyY + 1) * 511.5)}
                    </div>
                    <button
                      onClick={() => {
                        stateRef.current.servo.targetAngleDeg = snap.servoTarget > 90 ? 25 : 145;
                        syncSnap();
                      }}
                      className="px-2.5 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded whitespace-nowrap"
                    >
                      SW (D13): Kıskaç Aç/Kapat
                    </button>
                  </div>

                  {/* 2D Tactile Joystick Pad */}
                  <div
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      stateRef.current.controlMode = 'joystick';
                    }}
                    onPointerMove={(e) => {
                      if (e.buttons !== 1) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
                      const ny = Math.max(-1, Math.min(1, -(((e.clientY - rect.top) / rect.height) * 2 - 1)));
                      stateRef.current.inputs.joystickX = nx;
                      stateRef.current.inputs.joystickY = ny;
                      syncSnap();
                    }}
                    onPointerUp={() => {
                      stateRef.current.inputs.joystickX = 0;
                      stateRef.current.inputs.joystickY = 0;
                      syncSnap();
                    }}
                    className="relative w-28 h-28 rounded-full bg-slate-950 border-2 border-slate-700 shrink-0 cursor-crosshair touch-none flex items-center justify-center"
                    title="Basılı tutup sürükleyerek robotik kolu manuel yönlendirin"
                  >
                    <div className="w-16 h-16 rounded-full border border-slate-800 pointer-events-none" />
                    <div
                      className="absolute w-7 h-7 rounded-full bg-cyan-500 border-2 border-cyan-200 shadow pointer-events-none"
                      style={{
                        transform: `translate(${snap.joyX * 34}px, ${-snap.joyY * 34}px)`,
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'drivers' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {(['X', 'Y'] as const).map((ax) => {
                  const isX = ax === 'X';
                  const vref = isX ? snap.vrefX : snap.vrefY;
                  const iMax = isX ? snap.iMaxX : snap.iMaxY;
                  const temp = isX ? snap.tempX : snap.tempY;
                  const cap = isX ? snap.capX : snap.capY;
                  const ms = isX ? snap.msX : snap.msY;
                  const en = isX ? snap.enX : snap.enY;
                  const missed = isX ? snap.missedX : snap.missedY;
                  const over = isX ? snap.faultOverX : snap.faultOverY;
                  const therm = isX ? snap.faultThermX : snap.faultThermY;

                  return (
                    <div
                      key={ax}
                      className="lg:col-span-4 bg-slate-900/70 border border-slate-800 rounded p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-100">
                          A4988 {ax}-Sürücü ({isX ? 'Gövde' : 'Alt Kol'})
                        </span>
                        <span
                          className={`font-mono-tabular text-[11px] font-semibold ${
                            over || therm
                              ? 'text-rose-400'
                              : temp > 105
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }`}
                        >
                          {temp.toFixed(1)}°C · {over ? 'YANMA' : therm ? 'TERMAL' : en ? 'ENABLE=LOW' : 'IDLE'}
                        </span>
                      </div>

                      {/* Vref Screwdriver Trimpot */}
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                          <span className="flex items-center gap-1 text-slate-400">
                            <Wrench className="w-3 h-3 text-amber-400" />
                            Vref Trimpot:
                          </span>
                          <span className="text-amber-300 font-semibold">
                            {vref.toFixed(2)}V → I_max = {iMax.toFixed(2)}A
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.2}
                          max={1.6}
                          step={0.02}
                          value={vref}
                          onChange={(e) => {
                            setDriverVref(stateRef.current.drivers[ax], Number(e.target.value));
                            syncSnap();
                          }}
                          className="w-full lab-slider"
                        />
                        <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500">
                          <span>&lt;0.45A: Adım Kaçırır (Kaçan: {missed})</span>
                          <span>&gt;1.65A: Aşırı Isınır</span>
                        </div>
                      </div>

                      {/* Microstep Jumper Matrix (MS1, MS2, MS3) */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-slate-400">Mikro-Adım:</span>
                        <div className="flex items-center gap-1">
                          {([1, 2, 4, 8, 16] as MicrostepMode[]).map((mode) => (
                            <button
                              key={mode}
                              onClick={() => {
                                setDriverMicrostep(stateRef.current.drivers[ax], mode);
                                syncSnap();
                              }}
                              className={`px-2 py-0.5 text-[11px] font-mono-tabular rounded border ${
                                ms === mode
                                  ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                                  : 'bg-slate-950 border-slate-700 text-slate-400'
                              }`}
                            >
                              1/{mode}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 100uF 50V Decoupling Capacitor & Enable */}
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          onClick={() => {
                            stateRef.current.drivers[ax].capacitorConnected = !cap;
                            syncSnap();
                          }}
                          className={`flex-1 py-1 text-[11px] font-medium rounded border transition-colors ${
                            cap
                              ? 'bg-emerald-950/60 border-emerald-600/60 text-emerald-200'
                              : 'bg-rose-950/70 border-rose-500 text-rose-200'
                          }`}
                        >
                          100µF 50V Kond.: {cap ? 'BAĞLI' : 'ÇIKARILDI'}
                        </button>
                        <button
                          onClick={() => {
                            stateRef.current.drivers[ax].enableLow = !en;
                            syncSnap();
                          }}
                          className="px-2.5 py-1 text-[11px] font-mono-tabular bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 rounded"
                        >
                          EN: {en ? 'LOW' : 'HIGH'}
                        </button>
                      </div>
                    </div>
                  );
                })}

                {/* Power Rail & MG996R Servo Supply */}
                <div className="lg:col-span-4 bg-slate-900/70 border border-slate-800 rounded p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-100">Güç Kaynağı & Servo Beslemesi</span>
                    <button
                      onClick={clearFaults}
                      className="flex items-center gap-1 px-2 py-0.5 text-[11px] bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded border border-slate-700"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Arıza Sıfırla
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-mono-tabular">
                      <span className="text-slate-400">24V 10A PSU Çıkışı (VMOT 8–35V):</span>
                      <span className="text-emerald-300 font-semibold">{snap.psuVoltage.toFixed(1)} V</span>
                    </div>
                    <input
                      type="range"
                      min={8}
                      max={35}
                      step={0.5}
                      value={snap.psuVoltage}
                      onChange={(e) => {
                        stateRef.current.config.psuVoltage = Number(e.target.value);
                        syncSnap();
                      }}
                      className="w-full lab-slider"
                    />
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] text-slate-400 block">
                      MG996R Servo Güç Hattı (Anlık: {snap.servoPwmUs.toFixed(0)} µs):
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        onClick={() => {
                          stateRef.current.servo.powerSource = 'external_lm2596';
                          syncSnap();
                        }}
                        className={`py-1.5 px-2 text-[11px] rounded border text-center ${
                          snap.servoPower === 'external_lm2596'
                            ? 'bg-emerald-950/60 border-emerald-500 text-emerald-200 font-semibold'
                            : 'bg-slate-950 border-slate-700 text-slate-400'
                        }`}
                      >
                        Harici LM2596 5V 3A
                      </button>
                      <button
                        onClick={() => {
                          stateRef.current.servo.powerSource = 'arduino_5v';
                          syncSnap();
                        }}
                        className={`py-1.5 px-2 text-[11px] rounded border text-center ${
                          snap.servoPower === 'arduino_5v'
                            ? 'bg-rose-950/70 border-rose-500 text-rose-200 font-semibold'
                            : 'bg-slate-950 border-slate-700 text-slate-400'
                        }`}
                      >
                        Arduino 5V Pini (Risk)
                      </button>
                    </div>
                  </div>

                  <div className="pt-1 border-t border-slate-800 flex items-center justify-between text-[11px] font-mono-tabular">
                    <span className="text-slate-400">Toplam Güç: {snap.totalWatts.toFixed(1)} W</span>
                    <span className="text-amber-300">I_max = Vref / (8 × 0.1Ω)</span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'scope' && (
              <OscilloscopeCanvas
                stateRef={stateRef}
                probeTarget={snap.probeTarget}
                onChangeProbe={(t) => {
                  stateRef.current.config.oscProbeTarget = t;
                  syncSnap();
                }}
                snapshot={{
                  stepFreqHz: activeProbeFreq,
                  dutyCyclePct: activeProbeDuty,
                  vrefX: snap.vrefX,
                  iMaxX: snap.iMaxX,
                  vrefY: snap.vrefY,
                  iMaxY: snap.iMaxY,
                  acsCurrent: snap.acsCurrent,
                  acsVoltage: snap.acsVoltage,
                  acsAdc: snap.acsAdc,
                  logicVoltage: snap.logicVoltage,
                  psuVoltage: snap.psuVoltage,
                  servoPwmUs: snap.servoPwmUs,
                  dirState: snap.probeTarget === 'Y' ? snap.yDir : snap.xDir,
                }}
              />
            )}

            {activeTab === 'ide' && (
              <ArduinoIdePanel
                code={arduinoCode}
                onChangeCode={setArduinoCode}
                onCompileAndUpload={handleCompileUpload}
                compileStatus={compileStatus}
                serialLogs={snap.serialLogs}
                onSendSerial={(cmd) => {
                  executeSerialCommand(stateRef.current, cmd);
                  syncSnap();
                }}
                onDownloadReport={() => setShowReportModal(true)}
              />
            )}

            {activeTab === 'pinout' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
                <div className="lg:col-span-7 overflow-x-auto">
                  <table className="w-full text-left border-collapse font-mono-tabular text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-700 text-slate-400">
                        <th className="py-1 pr-3">Arduino Mega Pin</th>
                        <th className="py-1 pr-3">Hedef Bileşen / Sürücü</th>
                        <th className="py-1">Görev & Datasheet Notu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 text-slate-200">
                      <tr>
                        <td className="py-1 pr-3 text-cyan-300">D2 / D5 / D8</td>
                        <td className="py-1 pr-3">A4988 X (NEMA 17 Gövde)</td>
                        <td className="py-1 text-slate-400">STEP / DIR / ENABLE (Aktif LOW)</td>
                      </tr>
                      <tr>
                        <td className="py-1 pr-3 text-cyan-300">D3 / D6 / D8</td>
                        <td className="py-1 pr-3">A4988 Y (NEMA 17 Alt Kol)</td>
                        <td className="py-1 text-slate-400">STEP / DIR / 1A-1B-2A-2B Bipolar Bobin</td>
                      </tr>
                      <tr>
                        <td className="py-1 pr-3 text-amber-300">D9 (PWM 50Hz)</td>
                        <td className="py-1 pr-3">MG996R Metal Dişli Servo</td>
                        <td className="py-1 text-slate-400">500–2500µs · Harici LM2596 5V 3A Besleme</td>
                      </tr>
                      <tr>
                        <td className="py-1 pr-3 text-emerald-300">D10 / D11</td>
                        <td className="py-1 pr-3">X-Min / Y-Min Limit Switch</td>
                        <td className="py-1 text-slate-400">INPUT_PULLUP (Sınırda LOW kesmesi)</td>
                      </tr>
                      <tr>
                        <td className="py-1 pr-3 text-rose-300">D12</td>
                        <td className="py-1 pr-3">E-Stop Mantar Buton</td>
                        <td className="py-1 text-slate-400">Donanım Kesmesi → ENABLE = HIGH</td>
                      </tr>
                      <tr>
                        <td className="py-1 pr-3 text-cyan-300">D20 / D21 (I2C)</td>
                        <td className="py-1 pr-3">0.96&quot; SSD1306 OLED (0x3C)</td>
                        <td className="py-1 text-slate-400">SDA (20) · SCL (21) · 128×64 Telemetri</td>
                      </tr>
                      <tr>
                        <td className="py-1 pr-3 text-amber-300">A0 / A1 / A2 / D13</td>
                        <td className="py-1 pr-3">10kΩ Pot + Çift Eksen Joystick</td>
                        <td className="py-1 text-slate-400">Hız ölçekleme ve manuel eksen kontrolü</td>
                      </tr>
                      <tr>
                        <td className="py-1 pr-3 text-emerald-300">A3</td>
                        <td className="py-1 pr-3">ACS712 5A Hall Akım Sensörü</td>
                        <td className="py-1 text-slate-400">2.500V sıfır noktası, 185 mV/A hassasiyet</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div className="lg:col-span-5 bg-slate-900/70 border border-slate-800 rounded p-3 space-y-2">
                  <div className="font-semibold text-slate-200">
                    A4988 Mikro-Adım Truth Table (MS1, MS2, MS3)
                  </div>
                  <div className="grid grid-cols-5 gap-1 font-mono-tabular text-[11px] text-center border-b border-slate-800 pb-1 text-slate-400">
                    <span>MS1</span>
                    <span>MS2</span>
                    <span>MS3</span>
                    <span>Mod</span>
                    <span>Adım/Tur</span>
                  </div>
                  {(
                    [
                      ['L', 'L', 'L', 'Full', '200 (1.8°)'],
                      ['H', 'L', 'L', '1/2', '400 (0.9°)'],
                      ['L', 'H', 'L', '1/4', '800 (0.45°)'],
                      ['H', 'H', 'L', '1/8', '1600 (0.225°)'],
                      ['H', 'H', 'H', '1/16', '3200 (0.1125°)'],
                    ] as Array<[string, string, string, string, string]>
                  ).map(([m1, m2, m3, mod, spr]) => (
                    <div
                      key={mod}
                      className="grid grid-cols-5 gap-1 font-mono-tabular text-[11px] text-center text-slate-200"
                    >
                      <span className={m1 === 'H' ? 'text-cyan-300' : 'text-slate-500'}>{m1}</span>
                      <span className={m2 === 'H' ? 'text-cyan-300' : 'text-slate-500'}>{m2}</span>
                      <span className={m3 === 'H' ? 'text-cyan-300' : 'text-slate-500'}>{m3}</span>
                      <span className="font-semibold text-amber-300">{mod}</span>
                      <span>{spr}</span>
                    </div>
                  ))}
                  <div className="pt-1 text-[11px] text-slate-400">
                    Kapasitör Koruması: Her VMOT–GND arasına 100µF 50V elektrolitik dekuplaj kondansatörü zorunludur.
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* TECHNICAL SCHEMATIC REPORT MODAL */}
      {showReportModal && (
        <div className="fixed inset-0 z-30 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-[#0b1017] border border-slate-700 rounded-md shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800">
              <span className="font-display font-bold text-sm text-amber-300">
                ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0 · TEKNİK ŞEMA RAPORU
              </span>
              <button
                onClick={() => setShowReportModal(false)}
                className="p-1 text-slate-400 hover:text-white rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <pre className="flex-1 p-4 overflow-y-auto lab-scroll font-mono-tabular text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
              {generateTechnicalReport(stateRef.current)}
            </pre>
            <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-800 bg-slate-900/70">
              <button
                onClick={() => triggerDownload('enes_robotik_kol.ino', arduinoCode)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                enes_robotik_kol.ino
              </button>
              <button
                onClick={() => triggerDownload('StepperSolver.cpp', STEPPER_SOLVER_CPP)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                StepperSolver.cpp
              </button>
              <button
                onClick={() =>
                  triggerDownload(
                    'enes_ozturk_robotics_3d_teknik_rapor.txt',
                    generateTechnicalReport(stateRef.current)
                  )
                }
                className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded"
              >
                <Download className="w-3.5 h-3.5" />
                Raporu İndir (.txt)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
