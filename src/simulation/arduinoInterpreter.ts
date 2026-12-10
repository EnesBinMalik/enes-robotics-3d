import {
  LabSimulationState,
  MicrostepMode,
  appendSerialLog,
  executeSerialCommand,
  setDriverMicrostep,
} from './circuitPhysics';

export interface CompileResult {
  success: boolean;
  errors: string[];
  warnings: string[];
  appliedMicrostep?: MicrostepMode;
  appliedMaxSpeed?: number;
  appliedAccel?: number;
  queuedGcodes: string[];
}

/**
 * Parses and validates the user's Arduino C++ (.ino) code, verifies real pinout
 * integrity, extracts motion constants and G-Code / homing directives, and
 * deploys them live onto the 3D virtual microcontroller.
 */
export function compileAndUploadArduinoCode(
  code: string,
  state: LabSimulationState
): CompileResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const queuedGcodes: string[] = [];

  if (!code.includes('void setup()') || !code.includes('void loop()')) {
    errors.push('Derleme Hatası: setup() veya loop() fonksiyonu tanımlı değil.');
  }

  // Check balanced braces
  let depth = 0;
  for (let i = 0; i < code.length; i++) {
    if (code[i] === '{') depth++;
    if (code[i] === '}') depth--;
    if (depth < 0) {
      errors.push('Sözdizimi Hatası: Fazladan kapanan "}" parantezi.');
      break;
    }
  }
  if (depth > 0) {
    errors.push(`Sözdizimi Hatası: ${depth} adet kapanmamış "{" parantezi.`);
  }

  // Validate critical pin definitions
  const xStepMatch = code.match(/#define\s+X_STEP_PIN\s+(\d+)/);
  const yStepMatch = code.match(/#define\s+Y_STEP_PIN\s+(\d+)/);
  const enMatch = code.match(/#define\s+STEPPER_EN_PIN\s+(\d+)/);

  if (!xStepMatch || !yStepMatch || !enMatch) {
    warnings.push('Uyarı: X_STEP_PIN, Y_STEP_PIN veya STEPPER_EN_PIN #define bulunamadı; varsayılan CNC Shield v3 pinleri korundu.');
  } else {
    if (xStepMatch[1] !== '2' || yStepMatch[1] !== '3' || enMatch[1] !== '8') {
      warnings.push(
        `Pin Uyumsuzluğu Uyarısı: CNC Shield v3 donanımı X_STEP=2, Y_STEP=3, EN=8 kullanır (Kodda: ${xStepMatch[1]}, ${yStepMatch[1]}, ${enMatch[1]}).`
      );
    }
  }

  // Extract MICROSTEP_MODE
  let appliedMicrostep: MicrostepMode | undefined;
  const msMatch = code.match(/#define\s+MICROSTEP_MODE\s+(\d+)/);
  if (msMatch) {
    const val = Number(msMatch[1]);
    if (val === 1 || val === 2 || val === 4 || val === 8 || val === 16) {
      appliedMicrostep = val;
    } else {
      errors.push(`Geçersiz MICROSTEP_MODE=${val}. A4988 yalnızca 1, 2, 4, 8 veya 16 destekler.`);
    }
  }

  // Extract MAX_SPEED_DEG_S and ACCEL_DEG_S2
  let appliedMaxSpeed: number | undefined;
  const speedMatch = code.match(/MAX_SPEED_DEG_S\s*=\s*(\d+(\.\d+)?)f?/);
  if (speedMatch) {
    appliedMaxSpeed = Math.max(15, Math.min(220, parseFloat(speedMatch[1])));
  }

  let appliedAccel: number | undefined;
  const accelMatch = code.match(/ACCEL_DEG_S2\s*=\s*(\d+(\.\d+)?)f?/);
  if (accelMatch) {
    appliedAccel = Math.max(40, Math.min(600, parseFloat(accelMatch[1])));
  }

  // Extract parseGCodeLine("...") calls inside setup() or code
  const gcodeCallRegex = /parseGCodeLine\(\s*"([^"]+)"\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = gcodeCallRegex.exec(code)) !== null) {
    queuedGcodes.push(m[1]);
  }

  if (errors.length > 0) {
    errors.forEach((err) => appendSerialLog(state, 'ERR', err));
    return { success: false, errors, warnings, queuedGcodes };
  }

  // Apply compiled firmware onto virtual MCU
  appendSerialLog(state, 'SYS', 'avr-g++: Derleme başarılı (Flash: 14,820 bayt / 253,952 bayt).');
  appendSerialLog(state, 'SYS', 'avrdude: Arduino Mega 2560 (COM3 @ 115200 baud) yüklendi.');
  appendSerialLog(state, 'SYS', 'BOOT -> ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0');

  if (appliedMicrostep) {
    setDriverMicrostep(state.drivers.X, appliedMicrostep);
    setDriverMicrostep(state.drivers.Y, appliedMicrostep);
    appendSerialLog(state, 'SYS', `Firmware: Mikro-adım çözünürlüğü 1/${appliedMicrostep} olarak ayarlandı.`);
  }
  if (appliedMaxSpeed !== undefined) {
    state.config.maxSpeedDegPerSec = appliedMaxSpeed;
    state.axes.X.maxSpeedDegPerSec = appliedMaxSpeed;
    state.axes.Y.maxSpeedDegPerSec = appliedMaxSpeed;
  }
  if (appliedAccel !== undefined) {
    state.config.accelDegPerSec2 = appliedAccel;
    state.axes.X.accelDegPerSec2 = appliedAccel;
    state.axes.Y.accelDegPerSec2 = appliedAccel;
  }

  warnings.forEach((w) => appendSerialLog(state, 'WARN', w));

  // Execute queued G-Codes from firmware setup()
  if (queuedGcodes.length > 0) {
    state.gcodeQueue = [];
    const first = queuedGcodes[0];
    executeSerialCommand(state, first);
    for (let i = 1; i < queuedGcodes.length; i++) {
      const cmd = queuedGcodes[i].trim().toUpperCase();
      const xMatch = cmd.match(/X(-?\d+(\.\d+)?)/);
      const yMatch = cmd.match(/Y(-?\d+(\.\d+)?)/);
      const zMatch = cmd.match(/Z(-?\d+(\.\d+)?)/);
      state.gcodeQueue.push({
        x: xMatch ? parseFloat(xMatch[1]) : undefined,
        y: yMatch ? parseFloat(yMatch[1]) : undefined,
        z: zMatch ? parseFloat(zMatch[1]) : undefined,
        label: cmd,
      });
    }
  }

  return {
    success: true,
    errors,
    warnings,
    appliedMicrostep,
    appliedMaxSpeed,
    appliedAccel,
    queuedGcodes,
  };
}
