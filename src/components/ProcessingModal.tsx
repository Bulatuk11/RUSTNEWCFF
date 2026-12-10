import React, { useState } from 'react';
import { X, Flame, Play, Square, ArrowDownToLine, Recycle, Zap } from 'lucide-react';
import { ITEMS } from '../shared/items.ts';
import type { ItemStack, ProcessingStationState, SelfPlayerState } from '../shared/types.ts';
import { ItemIcon, RARITY_BORDER } from './ItemIcon.tsx';

interface ProcessingModalProps {
  station: ProcessingStationState;
  self: SelfPlayerState;
  onClose: () => void;
  onToggle: () => void;
  onDeposit: (fromKind: 'inv' | 'hotbar', fromSlot: number, targetKind: 'fuel' | 'input') => void;
  onWithdraw: (kind: 'fuel' | 'input' | 'output', slot?: number) => void;
}

const FUEL_IDS = new Set(['wood', 'coal', 'low_grade_fuel']);

export const ProcessingModal: React.FC<ProcessingModalProps> = ({
  station,
  self,
  onClose,
  onToggle,
  onDeposit,
  onWithdraw,
}) => {
  const [depositMode, setDepositMode] = useState<'auto' | 'fuel' | 'input'>('auto');
  const isRecycler = station.kind === 'recycler';

  const handlePlayerSlotClick = (fromKind: 'inv' | 'hotbar', fromSlot: number, stack: ItemStack | null) => {
    if (!stack) return;
    let target: 'fuel' | 'input' = 'input';
    if (!isRecycler) {
      if (depositMode === 'fuel') target = 'fuel';
      else if (depositMode === 'input') target = 'input';
      else target = FUEL_IDS.has(stack.itemId) ? 'fuel' : 'input';
    }
    onDeposit(fromKind, fromSlot, target);
  };

  const renderPlayerSlot = (kind: 'inv' | 'hotbar', slot: number, stack: ItemStack | null, hint?: string) => {
    const def = stack ? ITEMS[stack.itemId] : null;
    return (
      <button
        key={`${kind}_${slot}`}
        type="button"
        onClick={() => handlePlayerSlotClick(kind, slot, stack)}
        title={def ? `${def.name} — нажмите, чтобы загрузить` : hint}
        className={`relative w-12 h-12 rounded border flex items-center justify-center transition-colors ${
          def ? `${RARITY_BORDER[def.rarity]} bg-zinc-900 hover:bg-zinc-800` : 'border-zinc-800 bg-zinc-950/60'
        }`}
      >
        {def && stack ? (
          <>
            <ItemIcon iconKey={def.iconKey} className="w-5 h-5" />
            <span className="absolute bottom-0.5 right-1 text-[10px] font-mono-num font-semibold text-zinc-200">
              {stack.qty > 1 ? stack.qty : ''}
            </span>
          </>
        ) : (
          hint && <span className="text-[10px] text-zinc-600">{hint}</span>
        )}
      </button>
    );
  };

  const renderStationSlot = (
    stack: ItemStack | null,
    label: string,
    onClick: () => void,
    accent = 'border-zinc-700',
  ) => {
    const def = stack ? ITEMS[stack.itemId] : null;
    return (
      <button
        type="button"
        onClick={onClick}
        title={def && stack ? `${def.name} x${stack.qty} — нажмите, чтобы забрать` : label}
        className={`relative w-14 h-14 rounded-md border flex flex-col items-center justify-center transition-colors ${
          def ? `${RARITY_BORDER[def.rarity]} bg-zinc-900 hover:bg-zinc-800` : `${accent} bg-zinc-950/80`
        }`}
      >
        {def && stack ? (
          <>
            <ItemIcon iconKey={def.iconKey} className="w-6 h-6" />
            <span className="absolute bottom-0.5 right-1 text-[11px] font-mono-num font-semibold text-zinc-100">
              {stack.qty > 1 ? stack.qty : ''}
            </span>
          </>
        ) : (
          <span className="text-[10px] text-zinc-500 text-center px-1">{label}</span>
        )}
      </button>
    );
  };

  const withdrawAllOutputs = () => {
    station.outputs.forEach((s, i) => {
      if (s) onWithdraw('output', i);
    });
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-5xl bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-800 bg-zinc-900/70">
          <div className="flex items-center gap-3">
            {isRecycler ? (
              <Recycle className="w-5 h-5 text-amber-400" />
            ) : (
              <Flame className={`w-5 h-5 ${station.isRunning ? 'text-orange-400' : 'text-zinc-400'}`} />
            )}
            <div>
              <h2 className="font-display text-base font-bold text-zinc-100">{station.label.toUpperCase()}</h2>
              <div className="text-[11px] text-zinc-400">
                {isRecycler
                  ? 'Разбирает компоненты и снаряжение на Скрап, Металл и МВК'
                  : 'Переплавляет железную, серную и МВК-руду при наличии топлива'}
              </div>
            </div>
          </div>
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center gap-1"
          >
            <X className="w-4 h-4" /> Закрыть
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 p-5 overflow-y-auto">
          {/* Left: Player Inventory to deposit */}
          <div className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400">НАЖМИТЕ НА ПРЕДМЕТ ДЛЯ ЗАГРУЗКИ</span>
              {!isRecycler && (
                <div className="flex gap-1 text-[11px]">
                  {[
                    ['auto', 'Авто'],
                    ['fuel', 'Топливо'],
                    ['input', 'Сырьё'],
                  ].map(([k, lbl]) => (
                    <button
                      key={k}
                      onClick={() => setDepositMode(k as 'auto' | 'fuel' | 'input')}
                      className={`px-2 py-0.5 rounded ${
                        depositMode === k ? 'bg-amber-600 text-zinc-950 font-semibold' : 'bg-zinc-800 text-zinc-300'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-6 gap-1.5">
              {self.inventory.map((s, idx) => renderPlayerSlot('inv', idx, s))}
            </div>

            <div className="text-[11px] font-semibold text-zinc-400 pt-1">БЫСТРЫЙ ПОЯС</div>
            <div className="grid grid-cols-6 gap-1.5">
              {self.hotbar.map((s, idx) => renderPlayerSlot('hotbar', idx, s, `${idx + 1}`))}
            </div>
          </div>

          {/* Right: Station Controls */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-4 border border-zinc-800 rounded-md bg-zinc-900/40 p-4">
            <div className="space-y-4">
              {/* Status & Progress */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex-1">
                  <div className="flex justify-between text-xs mb-1">
                    <span className={station.isRunning ? 'text-emerald-400 font-semibold' : 'text-zinc-400'}>
                      {station.isRunning ? 'Работает...' : 'Остановлена'}
                    </span>
                    <span className="font-mono-num text-zinc-300">{Math.round(station.progress * 100)}%</span>
                  </div>
                  <div className="h-2.5 bg-zinc-800 rounded overflow-hidden">
                    <div
                      className={`h-full transition-all ${isRecycler ? 'bg-sky-500' : 'bg-orange-500'}`}
                      style={{ width: `${Math.round(station.progress * 100)}%` }}
                    />
                  </div>
                </div>
                <button
                  onClick={onToggle}
                  className={`px-4 py-2 rounded text-xs font-bold flex items-center gap-1.5 ${
                    station.isRunning
                      ? 'bg-rose-700 hover:bg-rose-600 text-white'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-zinc-950'
                  }`}
                >
                  {station.isRunning ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {station.isRunning ? 'Стоп' : 'Запустить'}
                </button>
              </div>

              {/* Fuel & Input */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-start">
                <div className="p-3 rounded border border-zinc-800 bg-zinc-950/60 flex flex-col items-center gap-2">
                  <span className="text-[11px] font-semibold text-zinc-400">ТОПЛИВО</span>
                  {isRecycler ? (
                    <div className="h-14 flex flex-col items-center justify-center text-center text-[11px] text-sky-400">
                      <Zap className="w-4 h-4 mb-0.5" />
                      Электросеть
                    </div>
                  ) : (
                    <>
                      {renderStationSlot(station.fuel, 'Дерево/Уголь', () => onWithdraw('fuel'), 'border-orange-900/60')}
                      <span className="text-[10px] text-zinc-500">Дерево / Уголь / Топливо</span>
                    </>
                  )}
                </div>

                <div className="sm:col-span-2 p-3 rounded border border-zinc-800 bg-zinc-950/60 space-y-2">
                  <span className="text-[11px] font-semibold text-zinc-400">СЫРЬЁ / ВХОД (НАЖМИТЕ ДЛЯ ЗАБОРА)</span>
                  <div className="flex flex-wrap gap-2">
                    {station.inputs.map((s, idx) =>
                      renderStationSlot(s, `Вход ${idx + 1}`, () => onWithdraw('input', idx)),
                    )}
                  </div>
                </div>
              </div>

              {/* Output */}
              <div className="p-3 rounded border border-zinc-800 bg-zinc-950/60 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-emerald-400">РЕЗУЛЬТАТ / ВЫХОД</span>
                  <button
                    onClick={withdrawAllOutputs}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200 flex items-center gap-1"
                  >
                    <ArrowDownToLine className="w-3 h-3" /> Забрать всё
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {station.outputs.map((s, idx) =>
                    renderStationSlot(s, `Выход ${idx + 1}`, () => onWithdraw('output', idx), 'border-emerald-900/50'),
                  )}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-zinc-400 bg-zinc-950/80 border border-zinc-800 rounded p-2.5 leading-relaxed">
              {isRecycler ? (
                <>Переработка разбирает компоненты, броню и лишнее оружие: <strong>Шестерни, Пружины, Трубы, Микросхемы, Камеры</strong> превращаются в <strong>Скрап, Металл и МВК</strong>.</>
              ) : (
                <>Выплавка: <strong>Железная руда → Металл</strong>, <strong>Серная руда → Сера</strong>, <strong>МВК-руда → МВК</strong>, <strong>Дерево → Уголь</strong>.</>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
