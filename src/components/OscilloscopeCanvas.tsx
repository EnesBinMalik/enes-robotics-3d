import React, { useEffect, useRef } from 'react';
import { LabSimulationState } from '../simulation/circuitPhysics';

interface OscilloscopeCanvasProps {
  stateRef: React.MutableRefObject<LabSimulationState>;
  probeTarget: 'X' | 'Y' | 'SERVO';
  onChangeProbe: (target: 'X' | 'Y' | 'SERVO') => void;
  snapshot: {
    stepFreqHz: number;
    dutyCyclePct: number;
    vrefX: number;
    iMaxX: number;
    vrefY: number;
    iMaxY: number;
    acsCurrent: number;
    acsVoltage: number;
    acsAdc: number;
    logicVoltage: number;
    psuVoltage: number;
    servoPwmUs: number;
    dirState: boolean;
  };
}

export const OscilloscopeCanvas: React.FC<OscilloscopeCanvasProps> = ({
  stateRef,
  probeTarget,
  onChangeProbe,
  snapshot,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let raf = 0;
    const renderScope = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          const st = stateRef.current;

          ctx.fillStyle = '#061017';
          ctx.fillRect(0, 0, w, h);

          // Fine graticule grid
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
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

          // Center crosshairs
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
          ctx.beginPath();
          ctx.moveTo(0, h / 2);
          ctx.lineTo(w, h / 2);
          ctx.moveTo(w / 2, 0);
          ctx.lineTo(w / 2, h);
          ctx.stroke();

          const buf = st.oscBuffer;
          if (buf.length > 1) {
            // CH1: STEP / Servo PWM (Cyan)
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 2;
            ctx.beginPath();
            for (let i = 0; i < buf.length; i++) {
              const px = (i / (buf.length - 1)) * w;
              const py = h * 0.44 - (buf[i].ch1Step / 5.0) * (h * 0.28);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();

            // CH2: DIR / Logic 5V (Amber)
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            for (let i = 0; i < buf.length; i++) {
              const px = (i / (buf.length - 1)) * w;
              const py = h * 0.85 - (buf[i].ch2DirOrPwm / 5.0) * (h * 0.22);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
          }
        }
      }
      raf = requestAnimationFrame(renderScope);
    };

    raf = requestAnimationFrame(renderScope);
    return () => cancelAnimationFrame(raf);
  }, [stateRef]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
      {/* Left: Live 2-Channel Oscilloscope CRT */}
      <div className="lg:col-span-7 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-semibold text-slate-200">2-Kanallı Dijital Osiloskop</span>
            <span className="text-cyan-400 font-mono-tabular">CH1: {probeTarget === 'SERVO' ? 'PWM D9' : `${probeTarget}-STEP`}</span>
            <span className="text-amber-400 font-mono-tabular">CH2: {probeTarget === 'SERVO' ? 'VDD 5V' : `${probeTarget}-DIR`}</span>
          </div>
          <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded border border-slate-800">
            {(['X', 'Y', 'SERVO'] as const).map((t) => (
              <button
                key={t}
                onClick={() => onChangeProbe(t)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  probeTarget === t
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t === 'SERVO' ? 'MG996R PWM' : `${t} Ekseni`}
              </button>
            ))}
          </div>
        </div>

        <canvas
          ref={canvasRef}
          width={560}
          height={165}
          className="w-full h-[165px] rounded border border-slate-800 bg-[#061017]"
        />
      </div>

      {/* Right: Digital Multimeter & Frequency Readout */}
      <div className="lg:col-span-5 grid grid-cols-2 gap-2.5">
        <div className="bg-slate-900/90 border border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400">CH1 Frekans & Görev Döngüsü</span>
          <div className="font-mono-tabular text-lg font-semibold text-cyan-300">
            {probeTarget === 'SERVO' ? '50.0 Hz' : `${snapshot.stepFreqHz.toFixed(1)} Hz`}
          </div>
          <span className="text-[11px] font-mono-tabular text-slate-400">
            Duty: {snapshot.dutyCyclePct.toFixed(1)}% · {probeTarget === 'SERVO' ? `${Math.round(snapshot.servoPwmUs)} µs` : snapshot.dirState ? 'DIR: HIGH (CW)' : 'DIR: LOW (CCW)'}
          </span>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400">ACS712 5A Akım (Pin A3)</span>
          <div className="font-mono-tabular text-lg font-semibold text-amber-300">
            {snapshot.acsCurrent.toFixed(2)} A
          </div>
          <span className="text-[11px] font-mono-tabular text-slate-400">
            Vout: {snapshot.acsVoltage.toFixed(3)} V · ADC: {snapshot.acsAdc}
          </span>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400">A4988 Vref / Akım Limiti</span>
          <div className="font-mono-tabular text-sm font-semibold text-slate-100">
            X: {snapshot.vrefX.toFixed(2)}V ({snapshot.iMaxX.toFixed(2)}A)
          </div>
          <div className="font-mono-tabular text-sm font-semibold text-slate-300">
            Y: {snapshot.vrefY.toFixed(2)}V ({snapshot.iMaxY.toFixed(2)}A)
          </div>
        </div>

        <div className="bg-slate-900/90 border border-slate-800 rounded p-2.5 flex flex-col justify-between">
          <span className="text-[11px] text-slate-400">Güç Barası Multimetre</span>
          <div className="font-mono-tabular text-sm font-semibold text-emerald-300">
            VMOT: {snapshot.psuVoltage.toFixed(1)} V DC
          </div>
          <div
            className={`font-mono-tabular text-sm font-semibold ${
              snapshot.logicVoltage < 4.5 ? 'text-rose-400' : 'text-cyan-300'
            }`}
          >
            VDD: {snapshot.logicVoltage.toFixed(2)} V
          </div>
        </div>
      </div>
    </div>
  );
};
