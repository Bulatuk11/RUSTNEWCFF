import React, { useState } from 'react';
import { X, Lock, Hammer, ArrowUpCircle, ShoppingBag } from 'lucide-react';
import { BUILDING_CONFIG, BUILD_RADIAL_ORDER, ITEMS, TIER_LABELS, TIER_UPGRADE_COST } from '../shared/items.ts';
import type { BuildingTier, StructureState, StructureType, TraderOffer } from '../shared/types.ts';
import type { WorkshopSkinDef } from '../shared/skins.ts';
import { ItemIcon } from './ItemIcon.tsx';
import { StructureSilhouetteIcon } from './BuildingRadialMenu.tsx';

export const BuildSelectorModal: React.FC<{
  selected: StructureType;
  onSelect: (t: StructureType) => void;
  onClose: () => void;
}> = ({ selected, onSelect, onClose }) => {
  const types: StructureType[] = [
    ...BUILD_RADIAL_ORDER,
    'triangle_roof',
    'tool_cupboard',
    'sleeping_bag',
    'wood_chest',
    'workbench_1',
    'workbench_2',
    'furnace',
    'refinery',
    'research_table',
  ];

  return (
    <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-800 bg-zinc-900/70">
          <div>
            <h2 className="font-display text-base font-bold text-zinc-100">ВЫБОР СТРОИТЕЛЬНОГО ЭЛЕМЕНТА</h2>
            <div className="text-xs text-zinc-400">Возьмите в руки План строительства · Зажмите ПКМ — круговое меню · R — поворот · ЛКМ — постройка</div>
          </div>
          <button onClick={onClose} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center gap-1">
            <X className="w-4 h-4" /> Закрыть (B)
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 p-5 max-h-[72vh] overflow-y-auto">
          {types.map((t) => {
            const cfg = BUILDING_CONFIG[t];
            const active = selected === t;
            return (
              <button
                key={t}
                onClick={() => {
                  onSelect(t);
                  onClose();
                }}
                className={`text-left p-3 rounded border transition-colors flex items-start gap-2.5 ${
                  active ? 'border-amber-500 bg-amber-950/30' : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-600'
                }`}
              >
                <div className={`shrink-0 mt-0.5 ${active ? 'text-amber-400' : 'text-red-500'}`}>
                  <StructureSilhouetteIcon type={t} className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-100 truncate">{cfg.name}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5 font-mono-num">
                    {cfg.cost.map((c) => `${ITEMS[c.itemId]?.name}: ${c.qty}`).join(' · ')}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const UpgradeLockModal: React.FC<{
  structure: StructureState;
  ownedSkins?: WorkshopSkinDef[];
  onUpgrade: (id: string, tier: BuildingTier) => void;
  onRepair: (id: string) => void;
  onSetCodeLock: (id: string, code: string) => void;
  onApplySkin?: (id: string, skinId: string | null) => void;
  onClose: () => void;
}> = ({ structure, ownedSkins = [], onUpgrade, onRepair, onSetCodeLock, onApplySkin, onClose }) => {
  const [pin, setPin] = useState('');
  const matchingSkins = ownedSkins.filter((s) => s.targetItemId === structure.type);
  const tiers: Exclude<BuildingTier, 'twig'>[] = ['wood', 'stone', 'metal', 'armored'];
  const order: BuildingTier[] = ['twig', 'wood', 'stone', 'metal', 'armored'];
  const currentIdx = order.indexOf(structure.tier);

  return (
    <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-900/70">
          <h3 className="font-display text-sm font-bold text-zinc-100">
            {BUILDING_CONFIG[structure.type]?.name || structure.type} · {TIER_LABELS[structure.tier]}
          </h3>
          <button onClick={onClose} className="p-1 rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="text-xs text-zinc-400 flex justify-between">
            <span>Владелец: {structure.ownerName}</span>
            <span className="font-mono-num text-zinc-200">
              Прочность: {structure.hp} / {structure.maxHp}
            </span>
          </div>

          {structure.hp < structure.maxHp && (
            <button
              onClick={() => onRepair(structure.id)}
              className="w-full py-2 rounded bg-emerald-700 hover:bg-emerald-600 text-xs font-semibold text-white flex items-center justify-center gap-1.5"
            >
              <Hammer className="w-4 h-4" /> Отремонтировать (10 ресурсов)
            </button>
          )}

          {BUILDING_CONFIG[structure.type]?.isStructural && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-400">УЛУЧШЕНИЕ МАТЕРИАЛА</div>
              <div className="grid grid-cols-2 gap-2">
                {tiers.map((tier) => {
                  const idx = order.indexOf(tier);
                  const disabled = idx <= currentIdx;
                  const cost = TIER_UPGRADE_COST[tier];
                  return (
                    <button
                      key={tier}
                      disabled={disabled}
                      onClick={() => onUpgrade(structure.id, tier)}
                      className={`p-2.5 rounded border text-left text-xs ${
                        disabled
                          ? 'border-zinc-800 bg-zinc-900/30 text-zinc-600 cursor-not-allowed'
                          : 'border-zinc-700 bg-zinc-900 hover:border-amber-500 text-zinc-100'
                      }`}
                    >
                      <div className="font-semibold flex items-center gap-1">
                        <ArrowUpCircle className="w-3.5 h-3.5 text-amber-400" /> {TIER_LABELS[tier]}
                      </div>
                      <div className="text-[11px] text-zinc-400 mt-0.5">
                        {cost.qty}x {ITEMS[cost.itemId]?.name}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {(structure.type === 'door' || structure.type === 'double_door' || structure.type === 'wood_chest' || structure.type === 'hatch') && (
            <div className="pt-3 border-t border-zinc-800 space-y-2">
              <div className="text-xs font-semibold text-zinc-400 flex items-center gap-1">
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                {structure.hasCodeLock ? 'Ввести ПИН-код замка' : 'Установить Кодовый замок'}
              </div>
              <div className="flex gap-2">
                <input
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="4-6 цифр (напр. 1234)"
                  className="flex-1 px-3 py-1.5 rounded bg-zinc-900 border border-zinc-700 text-xs text-zinc-100 font-mono-num"
                />
                <button
                  onClick={() => {
                    onSetCodeLock(structure.id, pin);
                    setPin('');
                  }}
                  className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-zinc-950"
                >
                  Применить
                </button>
              </div>
            </div>
          )}

          {onApplySkin && matchingSkins.length > 0 && (
            <div className="pt-3 border-t border-zinc-800 space-y-2">
              <div className="text-xs font-semibold text-zinc-400">СКИН ПОСТРОЙКИ</div>
              <div className="grid grid-cols-2 gap-1.5 max-h-32 overflow-y-auto">
                <button
                  type="button"
                  onClick={() => onApplySkin(structure.id, null)}
                  className={`px-2.5 py-1.5 rounded border text-left text-xs ${
                    !structure.skinId
                      ? 'border-amber-500 bg-amber-950/30 text-amber-200'
                      : 'border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-300'
                  }`}
                >
                  Стандартный
                </button>
                {matchingSkins.map((sk) => (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => onApplySkin(structure.id, sk.id)}
                    className={`px-2.5 py-1.5 rounded border text-left text-xs flex items-center gap-2 truncate ${
                      structure.skinId === sk.id
                        ? 'border-amber-500 bg-amber-950/30 text-amber-200'
                        : 'border-zinc-800 bg-zinc-900 hover:border-zinc-600 text-zinc-200'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-sm shrink-0 border border-white/20"
                      style={{ backgroundColor: sk.finish.baseColor }}
                    />
                    <span className="truncate">{sk.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const TraderModal: React.FC<{
  offers: TraderOffer[];
  scrapCount: number;
  onTrade: (offerId: string) => void;
  onClose: () => void;
}> = ({ offers, scrapCount, onTrade, onClose }) => {
  return (
    <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-zinc-800 bg-zinc-900/70">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-emerald-400" />
            <h2 className="font-display text-base font-bold text-zinc-100">ТОРГОВЕЦ АВАНПОСТА</h2>
            <span className="text-xs text-amber-400 font-mono-num ml-2">Ваш Скрап: {scrapCount}</span>
          </div>
          <button onClick={onClose} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center gap-1">
            <X className="w-4 h-4" /> Закрыть
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[65vh] overflow-y-auto">
          {offers.map((o) => {
            const give = ITEMS[o.giveItemId];
            const cost = ITEMS[o.costItemId];
            return (
              <div key={o.id} className="flex items-center justify-between p-3 rounded border border-zinc-800 bg-zinc-900/50">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded border border-zinc-700 bg-zinc-950 flex items-center justify-center">
                    <ItemIcon iconKey={give?.iconKey || 'scrap'} className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-zinc-100">{o.label}</div>
                    <div className="text-[11px] text-zinc-400">
                      Цена: {o.costQty}x {cost?.name}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => onTrade(o.id)}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-zinc-950"
                >
                  Обмен
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
