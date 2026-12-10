import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Terminal, Trash2, X } from 'lucide-react';
import type { AppLang } from '../shared/i18n.ts';

export interface ConsoleLogLine {
  id: string;
  ts: string;
  text: string;
  tone?: 'info' | 'ok' | 'warn' | 'error' | 'admin';
}

interface F1ConsoleModalProps {
  open: boolean;
  lang: AppLang;
  isAdmin: boolean;
  lines: ConsoleLogLine[];
  onClose: () => void;
  onClear: () => void;
  onExecute: (raw: string) => void;
}

const KNOWN_COMMANDS: { cmd: string; hintRu: string; hintEn: string }[] = [
  { cmd: 'help', hintRu: 'Список команд', hintEn: 'List commands' },
  { cmd: 'clear', hintRu: 'Очистить консоль', hintEn: 'Clear console output' },
  { cmd: 'status', hintRu: 'Статус клиента и мира', hintEn: 'Client & world status' },
  { cmd: 'fps', hintRu: 'Показать FPS / Draw Calls', hintEn: 'Print FPS & draw calls' },
  { cmd: 'ping', hintRu: 'Измерить RTT пинг до сервера', hintEn: 'Measure live server RTT' },
  { cmd: 'graphics low', hintRu: 'Графика: Low', hintEn: 'Graphics preset: low' },
  { cmd: 'graphics medium', hintRu: 'Графика: Medium', hintEn: 'Graphics preset: medium' },
  { cmd: 'graphics high', hintRu: 'Графика: High', hintEn: 'Graphics preset: high' },
  { cmd: 'graphics ultra', hintRu: 'Графика: Ultra', hintEn: 'Graphics preset: ultra' },
  { cmd: 'sensitivity 1.0', hintRu: 'Чувствительность мыши (0.1..3.0)', hintEn: 'Mouse sensitivity (0.1..3.0)' },
  { cmd: 'volume master 0.8', hintRu: 'Громкость (master/ambient/weapons/footsteps/ui)', hintEn: 'Set audio channel volume' },
  { cmd: 'bind KeyF interact', hintRu: 'Привязать клавишу к действию', hintEn: 'Bind key to action' },
  { cmd: 'unbind interact', hintRu: 'Сбросить клавишу действия', hintEn: 'Reset action keybind' },
  { cmd: 'admin.claim ', hintRu: 'Авторизация с ADMIN_PASSCODE сервера', hintEn: 'Claim admin using server passcode' },
  { cmd: 'admin.login ', hintRu: 'Войти по коду администратора', hintEn: 'Login with admin passcode' },
  { cmd: 'admin.logout', hintRu: 'Выйти из режима администратора', hintEn: 'Revoke admin session' },
  { cmd: 'admin.players', hintRu: 'Список игроков онлайн', hintEn: 'List online players' },
  { cmd: 'admin.server', hintRu: 'Аптайм, память и объекты сервера', hintEn: 'Server uptime & entity stats' },
  { cmd: 'admin.time 0.35', hintRu: 'Время суток (0.0..1.0)', hintEn: 'Set world time (0.0..1.0)' },
  { cmd: 'admin.weather clear', hintRu: 'Погода (clear/cloudy/rain/heavy_rain/fog/storm/snow)', hintEn: 'Set server weather' },
  { cmd: 'admin.respawn_resources', hintRu: 'Восстановить ресурсы, лут и NPC', hintEn: 'Respawn nodes, crates & NPCs' },
  { cmd: 'admin.restart_events', hintRu: 'Перезапустить Oil Rig / события', hintEn: 'Restart Oil Rig & world events' },
  { cmd: 'admin.world', hintRu: 'Параметры мира и множители', hintEn: 'Show world config' },
  { cmd: 'admin.grant_skin_creator ', hintRu: 'Выдать права на создание скинов игроку', hintEn: 'Grant skin workshop creator permission' },
  { cmd: 'admin.revoke_skin_creator ', hintRu: 'Забрать права на создание скинов', hintEn: 'Revoke skin creator permission' },
  { cmd: 'admin.logs 25', hintRu: 'Последние записи журнала сервера', hintEn: 'Print recent server logs' },
];

export const F1ConsoleModal: React.FC<F1ConsoleModalProps> = ({
  open,
  lang,
  isAdmin,
  lines,
  onClose,
  onClear,
  onExecute,
}) => {
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines, open]);

  const suggestions = useMemo(() => {
    const q = input.trim().toLowerCase();
    if (!q) return KNOWN_COMMANDS.slice(0, 6);
    return KNOWN_COMMANDS.filter((c) => c.cmd.toLowerCase().startsWith(q)).slice(0, 6);
  }, [input]);

  if (!open) return null;

  const submitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = input.trim();
    if (!raw) return;
    setHistory((prev) => [raw, ...prev.slice(0, 49)]);
    setHistIdx(-1);
    setInput('');
    onExecute(raw);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length === 0) return;
      const nextIdx = Math.min(history.length - 1, histIdx + 1);
      setHistIdx(nextIdx);
      setInput(history[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx <= 0) {
        setHistIdx(-1);
        setInput('');
      } else {
        const nextIdx = histIdx - 1;
        setHistIdx(nextIdx);
        setInput(history[nextIdx]);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (suggestions.length > 0) {
        setInput(suggestions[0].cmd);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <div className="fixed inset-x-0 top-0 z-[70] h-[54vh] min-h-[320px] max-h-[540px] bg-[#0c0f14]/94 border-b border-zinc-700/80 shadow-2xl flex flex-col">
      {/* Header */}
      <div className="px-4 py-2 bg-[#141820] border-b border-zinc-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-xs">
          <Terminal className="w-4 h-4 text-[#cd412b]" />
          <span className="font-display font-bold tracking-wider text-zinc-100 uppercase">
            IRONFALL CONSOLE
          </span>
          <span className="font-mono-num text-[11px] px-1.5 py-0.5 border border-zinc-700 text-zinc-400">
            F1
          </span>
          <span
            className={`font-mono-num text-[11px] px-1.5 py-0.5 border ${
              isAdmin
                ? 'border-orange-500/70 bg-orange-950/50 text-orange-300'
                : 'border-zinc-700 bg-zinc-900 text-zinc-400'
            }`}
          >
            {isAdmin ? 'ADMIN' : 'CLIENT'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClear}
            className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-300 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            {lang === 'ru' ? 'Очистить' : 'Clear'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-2.5 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs text-zinc-200 flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            ESC
          </button>
        </div>
      </div>

      {/* Scrollable Safe Output Lines (pure React JSX spans, zero innerHTML) */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto px-4 py-2.5 font-mono-num text-xs space-y-1 select-text"
      >
        {lines.map((line) => {
          const colorCls =
            line.tone === 'ok'
              ? 'text-emerald-400'
              : line.tone === 'warn'
                ? 'text-amber-300'
                : line.tone === 'error'
                  ? 'text-rose-400'
                  : line.tone === 'admin'
                    ? 'text-orange-400 font-semibold'
                    : 'text-zinc-300';
          return (
            <div key={line.id} className="leading-relaxed break-words">
              <span className="text-zinc-600 mr-2">[{line.ts}]</span>
              <span className={colorCls}>{line.text}</span>
            </div>
          );
        })}
      </div>

      {/* Autocomplete Suggestions */}
      {suggestions.length > 0 && (
        <div className="px-4 py-1.5 bg-[#101319] border-t border-zinc-800/80 flex items-center gap-1.5 overflow-x-auto">
          <span className="text-[10px] font-mono-num text-zinc-500 shrink-0 mr-1">TAB:</span>
          {suggestions.map((item) => (
            <button
              key={item.cmd}
              type="button"
              onClick={() => {
                setInput(item.cmd);
                inputRef.current?.focus();
              }}
              title={lang === 'ru' ? item.hintRu : item.hintEn}
              className="px-2 py-0.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700/80 text-[11px] font-mono-num text-zinc-300 hover:text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {item.cmd}
            </button>
          ))}
        </div>
      )}

      {/* Command Input */}
      <form
        onSubmit={submitCommand}
        className="px-4 py-2.5 bg-[#12161e] border-t border-zinc-800 flex items-center gap-2"
      >
        <span className="font-mono-num text-sm font-bold text-[#cd412b]">&gt;</span>
        <input
          ref={inputRef}
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            lang === 'ru'
              ? 'Введите команду (help, fps, ping, graphics high, admin.claim <passcode>)...'
              : 'Enter command (help, fps, ping, graphics high, admin.claim <passcode>)...'
          }
          className="flex-1 bg-transparent font-mono-num text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
          spellCheck={false}
          autoComplete="off"
        />
        <button
          type="submit"
          className="px-3 py-1 bg-[#b83a14] hover:bg-[#cf441a] text-xs font-display font-bold tracking-wider uppercase text-white cursor-pointer shrink-0"
        >
          RUN
        </button>
      </form>
    </div>
  );
};
