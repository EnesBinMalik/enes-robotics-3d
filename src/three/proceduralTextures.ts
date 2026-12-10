import * as THREE from 'three';
import { LabSimulationState } from '../simulation/circuitPhysics';

export function createEsdMatTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d')!;

  // Matte ESD dark slate-blue mat
  ctx.fillStyle = '#111820';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle micro-grain noise
  for (let i = 0; i < 6500; i++) {
    const x = (i * 1973) % canvas.width;
    const y = (i * 3517) % canvas.height;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.015)' : 'rgba(0,0,0,0.04)';
    ctx.fillRect(x, y, 2, 2);
  }

  // Metric calibration grid (every 64px = 5cm)
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 64; x < canvas.width; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.lineTo(x, canvas.height - 40);
    ctx.stroke();
  }
  for (let y = 64; y < canvas.height; y += 64) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(canvas.width - 40, y);
    ctx.stroke();
  }

  // Major 256px grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 1.5;
  for (let x = 256; x < canvas.width; x += 256) {
    ctx.beginPath();
    ctx.moveTo(x, 40);
    ctx.lineTo(x, canvas.height - 40);
    ctx.stroke();
  }
  for (let y = 256; y < canvas.height; y += 256) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(canvas.width - 40, y);
    ctx.stroke();
  }

  // Outer perimeter ESD border
  ctx.strokeStyle = 'rgba(14, 165, 233, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);

  // Robotic arm radial target reticle on left side
  const armCx = 570;
  const armCy = 690;
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
  ctx.lineWidth = 2;
  [120, 240, 360].forEach((r) => {
    ctx.beginPath();
    ctx.arc(armCx, armCy, r, 0, Math.PI * 2);
    ctx.stroke();
  });
  for (let deg = 0; deg < 360; deg += 45) {
    const rad = (deg * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(armCx + Math.cos(rad) * 80, armCy + Math.sin(rad) * 80);
    ctx.lineTo(armCx + Math.cos(rad) * 375, armCy + Math.sin(rad) * 375);
    ctx.stroke();
  }

  // Signature & ESD engineering bench markings
  ctx.fillStyle = 'rgba(148, 163, 184, 0.48)';
  ctx.font = 'bold 26px "Chakra Petch", monospace';
  ctx.fillText('ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0', 76, 86);
  ctx.font = '18px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.fillText('ESD SAFE WORKSTATION · 10^6 - 10^9 OHM/SQ · 24V / 5V DUAL RAIL', 76, 116);
  ctx.fillText('GRIPPER PICKUP ZONE', 480, 1085);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createCncShieldPcbTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 768;
  const ctx = canvas.getContext('2d')!;

  // Deep matte dark solder-mask PCB
  ctx.fillStyle = '#0e281d';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle fiberglass weave grid
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 2;
  for (let i = 0; i < canvas.width; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, canvas.height);
    ctx.stroke();
  }

  // Copper PCB traces
  ctx.strokeStyle = '#c58d46';
  ctx.lineWidth = 5;
  const traces = [
    [[140, 140], [320, 140], [360, 220], [520, 220]],
    [[140, 180], [300, 180], [340, 260], [520, 260]],
    [[140, 560], [420, 560], [480, 480], [820, 480]],
    [[140, 600], [440, 600], [500, 520], [820, 520]],
    [[740, 130], [740, 320], [880, 320]],
  ];
  traces.forEach((pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.stroke();
  });

  // Silkscreen border
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  // Copper-gold Enes Öztürk Signature Silkscreen
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 26px "JetBrains Mono", monospace';
  ctx.fillText('ENES ÖZTÜRK — ROBOTICS 3D DEVRE LABORATUVARI v1.0', 46, 62);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 18px "JetBrains Mono", monospace';
  ctx.fillText('CNC SHIELD v3 · A4988 TRIPLE AXIS CARRIER', 46, 92);

  // Driver slot labels
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 20px "JetBrains Mono", monospace';
  ctx.fillText('X-AXIS (D2/D5)', 160, 150);
  ctx.fillText('Y-AXIS (D3/D6)', 430, 150);
  ctx.fillText('Z-AUX (D4/D7)', 700, 150);

  // Pin labels
  ctx.fillStyle = '#94a3b8';
  ctx.font = '15px "JetBrains Mono", monospace';
  ctx.fillText('VMOT 8-35V   GND   100uF 50V DECOUPLING', 48, 695);
  ctx.fillText('EN:D8 | SERVO:D9 | X-LIM:D10 | Y-LIM:D11 | ESTOP:D12', 48, 725);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createArduinoMegaTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#005b78';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Chakra Petch", sans-serif';
  ctx.fillText('ARDUINO MEGA 2560 Rev3', 280, 220);
  ctx.font = '18px "JetBrains Mono", monospace';
  ctx.fillStyle = '#bae6fd';
  ctx.fillText('ATmega2560 · 16MHz · 5V LOGIC', 280, 255);
  ctx.fillText('PWM: D2..D13  |  I2C: SDA(20) SCL(21)  |  ADC: A0..A15', 280, 290);

  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 17px "JetBrains Mono", monospace';
  ctx.fillText('ENES OZTURK LAB VERIFIED', 280, 330);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createPsuLabelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(0, 0, 512, 256);

  // Perforated honeycomb grille simulation
  ctx.fillStyle = '#1e293b';
  for (let y = 20; y < 170; y += 22) {
    for (let x = 20; x < 340; x += 22) {
      ctx.beginPath();
      ctx.arc(x, y, 6.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Industrial nameplate
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(355, 20, 140, 216);
  ctx.fillStyle = '#f59e0b';
  ctx.font = 'bold 26px "Chakra Petch", sans-serif';
  ctx.fillText('24V 10A', 370, 62);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '14px "JetBrains Mono", monospace';
  ctx.fillText('240W SMPS', 370, 92);
  ctx.fillText('IN: 230VAC', 370, 122);
  ctx.fillText('OUT: +24V', 370, 146);
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('ENES LAB', 370, 198);

  // Terminal labels
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(20, 185, 320, 50);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.fillText('L    N   GND   -V   -V   +V   +V', 32, 216);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function drawOledCanvas(ctx: CanvasRenderingContext2D, state: LabSimulationState): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;

  ctx.fillStyle = '#030812';
  ctx.fillRect(0, 0, w, h);

  // Yellow top band (classic dual-color 0.96" SSD1306)
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, w, 26);
  ctx.fillStyle = '#030812';
  ctx.font = 'bold 15px "JetBrains Mono", monospace';
  ctx.fillText('ENES OZTURK LAB v1.0', 6, 18);

  // Cyan lower display area
  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 17px "JetBrains Mono", monospace';
  ctx.fillText(`X:${state.axes.X.angleDeg.toFixed(1)}d  Y:${state.axes.Y.angleDeg.toFixed(1)}d`, 8, 48);
  ctx.fillText(`SRV:${state.servo.angleDeg.toFixed(0)}d  1/${state.drivers.X.microstep}`, 8, 70);
  ctx.fillText(`I:${state.telemetry.acs712CurrentAmps.toFixed(2)}A  ${state.telemetry.psuVoltage.toFixed(1)}V`, 8, 92);

  // Bottom status bar
  const hasFault =
    state.eStopActive ||
    state.drivers.X.overvoltageFault ||
    state.drivers.Y.overvoltageFault ||
    state.drivers.X.thermalShutdown ||
    state.drivers.Y.thermalShutdown ||
    state.servo.overcurrentWarning;

  if (hasFault) {
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(4, 102, w - 8, 22);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px "JetBrains Mono", monospace';
    const msg = state.eStopActive
      ? '!! E-STOP AKTIF !!'
      : state.drivers.X.overvoltageFault || state.drivers.Y.overvoltageFault
        ? '!! KAPASITOR YOK !!'
        : state.servo.overcurrentWarning
          ? '!! 5V ASIRI AKIM !!'
          : '!! TERMAL KORUMA !!';
    ctx.fillText(msg, 12, 118);
  } else {
    ctx.fillStyle = '#22d3ee';
    ctx.font = '13px "JetBrains Mono", monospace';
    ctx.fillText(`STP:${state.axes.X.stepsCount} | OK`, 8, 118);
  }
}

export function drawBenchScopeCanvas(ctx: CanvasRenderingContext2D, state: LabSimulationState): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;

  ctx.fillStyle = '#06121a';
  ctx.fillRect(0, 0, w, h);

  // Graticule grid
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += w / 10) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += h / 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  const samples = state.oscBuffer;
  if (samples.length > 1) {
    // CH1 STEP / PWM (Cyan)
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const px = (i / (samples.length - 1)) * w;
      const py = h * 0.45 - (samples[i].ch1Step / 5.0) * (h * 0.3);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();

    // CH2 DIR / 5V (Amber)
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const px = (i / (samples.length - 1)) * w;
      const py = h * 0.85 - (samples[i].ch2DirOrPwm / 5.0) * (h * 0.24);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  const probeAxis = state.config.oscProbeTarget === 'Y' ? state.axes.Y : state.axes.X;
  const freq =
    state.config.oscProbeTarget === 'SERVO'
      ? 50
      : Math.round(probeAxis.stepFrequencyHz);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 13px "JetBrains Mono", monospace';
  ctx.fillText(`CH1:${state.config.oscProbeTarget} ${freq}Hz`, 8, 16);
  ctx.fillStyle = '#f59e0b';
  ctx.fillText(`CH2:DIR/5V`, 160, 16);
}
