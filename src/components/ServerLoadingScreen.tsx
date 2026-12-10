import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { I18N, type AppLang } from '../shared/i18n.ts';

interface ServerLoadingScreenProps {
  lang: AppLang;
  serverName?: string;
  serverMeta?: string;
  stage: number; // 1 .. 7
  loaded: number;
  total: number;
  detailText?: string;
  errorText?: string | null;
  onCancel: () => void;
}

export const ServerLoadingScreen: React.FC<ServerLoadingScreenProps> = ({
  lang,
  serverName,
  serverMeta,
  stage,
  loaded,
  total,
  detailText,
  errorText,
  onCancel,
}) => {
  const dict = I18N[lang].loading;
  const clampedStage = Math.max(1, Math.min(7, stage));
  const stageName = detailText || dict.stages[clampedStage] || dict.stages[1];
  const safeTotal = Math.max(1, total);
  const safeLoaded = Math.max(0, Math.min(safeTotal, loaded));

  const stageBase = (clampedStage - 1) / 7;
  const stageFrac = safeLoaded / safeTotal / 7;
  const pct = Math.min(100, Math.max(2, Math.round((stageBase + stageFrac) * 100)));

  return (
    <div className="fixed inset-0 z-50 bg-[#0d100c] flex flex-col justify-between overflow-hidden select-none">
      {/* Subtle tactical topographic background */}
      <div
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          backgroundImage:
            'radial-gradient(circle at 50% 45%, rgba(84, 96, 62, 0.28) 0%, rgba(13, 16, 12, 0.96) 72%)',
        }}
      />
      <svg
        className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.06]"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id="ironfall-load-grid" width="64" height="64" patternUnits="userSpaceOnUse">
            <path d="M 64 0 L 0 0 0 64" fill="none" stroke="#d4d4d8" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#ironfall-load-grid)" />
      </svg>

      {/* Top minimal server mark */}
      <div className="relative z-10 px-8 pt-6 flex items-center justify-between text-xs text-zinc-400">
        <div className="font-display tracking-widest uppercase text-zinc-300 font-bold flex items-center gap-2">
          <span>CASE SURVIVAL</span>
          <span className="text-[#cd412b]">·</span>
          <span className="text-zinc-200">{serverName || 'IRONFALL OFFICIAL'}</span>
        </div>
        <div className="font-mono-num text-zinc-500">
          {errorText
            ? lang === 'ru'
              ? 'ОШИБКА ПОДКЛЮЧЕНИЯ'
              : 'CONNECTION ERROR'
            : lang === 'ru'
              ? `ЭТАП ${clampedStage} / 7`
              : `STAGE ${clampedStage} / 7`}
        </div>
      </div>

      {/* Centered Rust-style horizontal loading dock */}
      <div className="relative z-10 w-full max-w-2xl mx-auto px-4">
        {errorText ? (
          <div className="bg-[#1b1515] border border-rose-700/70 p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h2 className="font-display text-lg font-bold uppercase tracking-wider text-rose-200">
                  {lang === 'ru' ? 'Не удалось подключиться к серверу' : 'Failed to connect to server'}
                </h2>
                <div className="text-xs text-zinc-400 mt-0.5">{serverName}</div>
                <p className="text-sm text-zinc-200 mt-2 leading-relaxed">{errorText}</p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onCancel}
                className="px-6 py-2.5 bg-[#b83a14] hover:bg-[#d14418] text-white font-display font-bold text-xs tracking-wider uppercase cursor-pointer"
              >
                {lang === 'ru' ? 'Вернуться к серверам' : 'Back to Servers'}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
            {/* Dark main loading status bar */}
            <div className="flex-1 bg-[#1e211a] border border-white/10 px-6 py-4 flex flex-col justify-center shadow-2xl">
              <div className="flex items-baseline justify-between gap-4">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-[#e5e2d8] leading-none truncate">
                  {serverName || dict.title}
                </h1>
                <span className="font-mono-num text-sm font-semibold text-[#cd412b] shrink-0">
                  {pct}%
                </span>
              </div>

              {serverMeta && (
                <div className="mt-1 text-[11px] font-mono-num text-zinc-400 truncate">
                  {serverMeta}
                </div>
              )}

              <div className="mt-2 flex items-center justify-between gap-3 text-xs font-mono-num text-zinc-400">
                <span className="uppercase tracking-wide truncate text-zinc-300">
                  {stageName}
                </span>
                <span className="shrink-0 text-zinc-400">
                  ({safeLoaded}/{safeTotal})
                </span>
              </div>

              {/* Smooth progress fill bar */}
              <div className="mt-3 h-1.5 w-full bg-black/60 overflow-hidden">
                <div
                  className="h-full bg-[#cd412b] transition-all duration-150"
                  style={{ width: `${pct}%` }}
                />
              </div>

              {/* 7-stage progress segments */}
              <div className="mt-2.5 grid grid-cols-7 gap-1">
                {[1, 2, 3, 4, 5, 6, 7].map((idx) => (
                  <div
                    key={idx}
                    className={`h-1 transition-colors ${
                      idx < clampedStage
                        ? 'bg-[#cd412b]'
                        : idx === clampedStage
                          ? 'bg-amber-400'
                          : 'bg-zinc-800'
                    }`}
                  />
                ))}
              </div>
            </div>

            {/* Rust-orange Cancel action block */}
            <button
              type="button"
              onClick={onCancel}
              className="sm:w-36 bg-[#b83a14] hover:bg-[#d14418] active:bg-[#9c2f0e] text-[#f5efe6] font-display font-bold text-base tracking-wider uppercase px-6 py-4 transition-colors cursor-pointer shrink-0 flex items-center justify-center shadow-2xl border border-white/10"
            >
              {dict.cancel}
            </button>
          </div>
        )}
      </div>

      {/* Bottom hint */}
      <div className="relative z-10 px-8 pb-6 flex items-center justify-center text-[11px] font-mono-num text-zinc-500">
        {dict.f1Hint}
      </div>
    </div>
  );
};
