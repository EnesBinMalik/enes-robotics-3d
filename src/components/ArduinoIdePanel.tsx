import React, { useState } from 'react';
import { Download, Play, RotateCcw, Send } from 'lucide-react';
import { DEFAULT_ARDUINO_INO, STEPPER_SOLVER_CPP } from '../simulation/arduinoCode';
import { SerialLogEntry } from '../simulation/circuitPhysics';

interface ArduinoIdePanelProps {
  code: string;
  onChangeCode: (nextCode: string) => void;
  onCompileAndUpload: () => void;
  compileStatus: { ok: boolean; summary: string } | null;
  serialLogs: SerialLogEntry[];
  onSendSerial: (cmd: string) => void;
  onDownloadReport: () => void;
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const ArduinoIdePanel: React.FC<ArduinoIdePanelProps> = ({
  code,
  onChangeCode,
  onCompileAndUpload,
  compileStatus,
  serialLogs,
  onSendSerial,
  onDownloadReport,
}) => {
  const [serialInput, setSerialInput] = useState('G0 X120 Y65 Z120');

  const handleSerialSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!serialInput.trim()) return;
    onSendSerial(serialInput);
    setSerialInput('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 h-[215px]">
      {/* Left: Embedded Arduino C++ Editor */}
      <div className="lg:col-span-7 flex flex-col border border-slate-800 rounded bg-[#070b10] overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-900 border-b border-slate-800">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono-tabular font-semibold text-cyan-300">enes_robotik_kol.ino</span>
            <span className="text-slate-500">·</span>
            <span className="text-slate-400">Arduino Mega 2560</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => onChangeCode(DEFAULT_ARDUINO_INO)}
              title="Varsayılan koda sıfırla"
              className="flex items-center gap-1 px-2 py-1 text-[11px] text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              Sıfırla
            </button>
            <button
              onClick={() => downloadTextFile('enes_robotik_kol.ino', code)}
              className="flex items-center gap-1 px-2 py-1 text-[11px] text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded transition-colors whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              .ino İndir
            </button>
            <button
              onClick={() => downloadTextFile('StepperSolver.cpp', STEPPER_SOLVER_CPP)}
              className="flex items-center gap-1 px-2 py-1 text-[11px] text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded transition-colors whitespace-nowrap"
            >
              <Download className="w-3 h-3" />
              .cpp İndir
            </button>
            <button
              onClick={onCompileAndUpload}
              className="flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 rounded transition-colors whitespace-nowrap"
            >
              <Play className="w-3 h-3 fill-current" />
              Derle ve Yükle
            </button>
          </div>
        </div>

        <textarea
          value={code}
          onChange={(e) => onChangeCode(e.target.value)}
          spellCheck={false}
          className="flex-1 w-full p-2.5 bg-[#070b10] text-slate-200 font-mono-tabular text-[11.5px] leading-relaxed resize-none focus:outline-none lab-scroll"
        />

        {compileStatus && (
          <div
            className={`px-3 py-1 text-[11px] font-mono-tabular border-t border-slate-800 truncate ${
              compileStatus.ok
                ? 'bg-emerald-950/50 text-emerald-300'
                : 'bg-rose-950/60 text-rose-300'
            }`}
          >
            {compileStatus.summary}
          </div>
        )}
      </div>

      {/* Right: Live Serial Port Monitor (115200 Baud) */}
      <div className="lg:col-span-5 flex flex-col border border-slate-800 rounded bg-[#070b10] overflow-hidden">
        <div className="flex items-center justify-between px-3 py-1.5 bg-slate-900 border-b border-slate-800 text-xs">
          <span className="font-semibold text-slate-200">Seri Port Monitörü · 115200 baud</span>
          <button
            onClick={onDownloadReport}
            className="text-[11px] text-amber-300 hover:text-amber-200 underline underline-offset-2 whitespace-nowrap"
          >
            Teknik Şema Raporu
          </button>
        </div>

        <div className="flex-1 p-2 overflow-y-auto lab-scroll font-mono-tabular text-[11px] space-y-1">
          {serialLogs.map((log) => (
            <div key={log.id} className="flex items-start gap-2 leading-tight">
              <span className="text-slate-500 shrink-0">{log.timestamp}</span>
              <span
                className={
                  log.direction === 'ERR'
                    ? 'text-rose-400 font-semibold'
                    : log.direction === 'WARN'
                      ? 'text-amber-300'
                      : log.direction === 'RX'
                        ? 'text-cyan-300'
                        : log.direction === 'SYS'
                          ? 'text-emerald-300'
                          : 'text-slate-300'
                }
              >
                [{log.direction}] {log.message}
              </span>
            </div>
          ))}
        </div>

        <form onSubmit={handleSerialSubmit} className="flex items-center gap-1.5 p-1.5 border-t border-slate-800 bg-slate-900/70">
          <input
            type="text"
            value={serialInput}
            onChange={(e) => setSerialInput(e.target.value)}
            placeholder="G0 X90 Y45 Z35 | G28 | M114"
            className="flex-1 bg-slate-950 border border-slate-700 rounded px-2.5 py-1 text-xs font-mono-tabular text-slate-100 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-cyan-300 rounded border border-slate-700 transition-colors whitespace-nowrap"
          >
            <Send className="w-3 h-3" />
            Gönder
          </button>
        </form>
      </div>
    </div>
  );
};
