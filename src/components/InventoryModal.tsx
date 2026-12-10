import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Trash2,
  Lock,
  Unlock,
  Hammer,
  Sparkles,
  Search,
  Split,
  Clock,
  Heart,
  Utensils,
  CupSoda,
  Radiation,
  Users,
  ArrowDownToLine,
  PackageOpen,
} from 'lucide-react';
import { ITEMS, RECIPES } from '../shared/items.ts';
import {
  EQUIP_SLOTS,
  type ContainerState,
  type ItemDef,
  type ItemStack,
  type SelfPlayerState,
} from '../shared/types.ts';
import { ItemIcon, RARITY_BORDER, RARITY_LABELS, RARITY_TEXT } from './ItemIcon.tsx';
import { InventoryCharacterStage } from './InventoryCharacterStage.tsx';
import { getSkinTargetLabel, type SkinFinishConfig, type WorkshopSkinDef } from '../shared/skins.ts';

export type InventorySlotKind = 'inv' | 'hotbar' | 'armor' | 'equip' | 'container';

interface InventoryModalProps {
  self: SelfPlayerState;
  openContainer: ContainerState | null;
  onClose: () => void;
  onMoveItem: (
    fromKind: InventorySlotKind,
    fromSlot: number,
    toKind: InventorySlotKind,
    toSlot: number,
    containerId?: string,
    split?: boolean,
  ) => void;
  onDropItem: (kind: 'inv' | 'hotbar' | 'armor' | 'equip', slot: number) => void;
  onUseInvItem: (kind: 'inv' | 'hotbar' | 'equip', slot: number) => void;
  onCraft: (recipeId: string) => void;
  onCancelCraft: (queueId: string) => void;
  onResearch: (recipeId: string) => void;
  workshopSkins?: WorkshopSkinDef[];
  playerToken?: string;
  onEquipSkin?: (targetItemId: string, skinId: string | null) => void;
  onOpenWorkshop?: () => void;
  onOpenSocial?: () => void;
}

type DragPayload = {
  kind: InventorySlotKind;
  slot: number;
  stack: ItemStack;
};

type ContextMenuState = {
  x: number;
  y: number;
  kind: InventorySlotKind;
  slot: number;
  stack: ItemStack;
};

const EQUIP_SHORT_LABELS: Record<string, string> = {
  head: 'Гол.',
  face: 'Маска',
  chest: 'Торс',
  arms: 'Руки',
  gloves: 'Перч.',
  legs: 'Ноги',
  feet: 'Обувь',
  extra: 'Доп.',
};

interface StatBarEntry {
  label: string;
  valueLabel: string;
  pct: number;
}

function buildItemStatBars(def: ItemDef, stack: ItemStack): StatBarEntry[] {
  const bars: StatBarEntry[] = [];

  if (def.isRanged || def.isMelee || def.category === 'weapon' || def.category === 'explosive') {
    const totalDmg = (def.damage ?? 0) * (def.pelletCount ?? 1);
    if (totalDmg > 0) {
      bars.push({
        label: 'Урон',
        valueLabel: def.pelletCount ? `${def.damage}×${def.pelletCount}` : `${def.damage}`,
        pct: Math.min(100, (totalDmg / 180) * 100),
      });
    }
    if (def.isRanged) {
      const acc = Math.max(8, Math.min(100, Math.round((1 - (def.spread ?? 0.02) * 8.5) * 100)));
      bars.push({ label: 'Точность', valueLabel: `${acc}%`, pct: acc });
      const rec = Math.min(100, Math.round(((def.recoil ?? 0.03) / 0.12) * 100));
      bars.push({ label: 'Отдача', valueLabel: `${Math.round((def.recoil ?? 0.03) * 100)}`, pct: rec });
      const rpm = def.fireRate ? Math.round(60 / def.fireRate) : 60;
      bars.push({ label: 'Темп', valueLabel: `${rpm}/м`, pct: Math.min(100, (rpm / 620) * 100) });
      if (def.range) {
        bars.push({ label: 'Дальность', valueLabel: `${def.range}м`, pct: Math.min(100, (def.range / 360) * 100) });
      }
      if (def.magSize) {
        bars.push({
          label: 'Магазин',
          valueLabel: `${stack.ammo ?? 0}/${def.magSize}`,
          pct: Math.min(100, ((stack.ammo ?? 0) / def.magSize) * 100),
        });
      }
    } else if (def.range) {
      bars.push({ label: 'Дистанция', valueLabel: `${def.range}м`, pct: Math.min(100, (def.range / 4.5) * 100) });
    }
    if (def.structureDamage) {
      bars.push({
        label: 'Урон по базам',
        valueLabel: `${def.structureDamage}`,
        pct: Math.min(100, (def.structureDamage / 450) * 100),
      });
    }
  } else if (def.category === 'tool' && def.harvestPower) {
    bars.push({ label: 'Дерево', valueLabel: `${def.harvestPower.wood}`, pct: Math.min(100, def.harvestPower.wood) });
    bars.push({ label: 'Камень', valueLabel: `${def.harvestPower.stone}`, pct: Math.min(100, def.harvestPower.stone) });
    bars.push({ label: 'Руда', valueLabel: `${def.harvestPower.ore}`, pct: Math.min(100, def.harvestPower.ore) });
    bars.push({ label: 'Разделка', valueLabel: `${def.harvestPower.flesh}`, pct: Math.min(100, def.harvestPower.flesh) });
  } else if (def.category === 'armor') {
    if (def.armorBonus) {
      const p = Math.round(def.armorBonus * 100);
      bars.push({ label: 'Пули / Урон', valueLabel: `+${p}%`, pct: Math.min(100, p * 1.6) });
    }
    if (def.coldProtect) {
      const p = Math.round(def.coldProtect * 100);
      bars.push({ label: 'Холод', valueLabel: `+${p}%`, pct: Math.min(100, p * 1.4) });
    }
    if (def.radProtect) {
      const p = Math.round(def.radProtect * 100);
      bars.push({ label: 'Радиация', valueLabel: `+${p}%`, pct: Math.min(100, p * 1.2) });
    }
  } else if (def.category === 'medical' || def.category === 'consumable') {
    if (def.healAmount) {
      bars.push({ label: 'Здоровье', valueLabel: `+${def.healAmount}`, pct: Math.min(100, def.healAmount) });
    }
    if (def.hungerRestore) {
      bars.push({ label: 'Сытость', valueLabel: `+${def.hungerRestore}`, pct: Math.min(100, def.hungerRestore) });
    }
    if (def.thirstRestore) {
      bars.push({ label: 'Жажда', valueLabel: `+${def.thirstRestore}`, pct: Math.min(100, def.thirstRestore) });
    }
    if (def.radReduce) {
      bars.push({ label: 'Вывод рад.', valueLabel: `-${def.radReduce}`, pct: Math.min(100, def.radReduce) });
    }
  }

  if (bars.length === 0) {
    bars.push({
      label: 'В стеке',
      valueLabel: `${stack.qty}/${def.maxStack}`,
      pct: Math.min(100, (stack.qty / Math.max(1, def.maxStack)) * 100),
    });
    bars.push({
      label: 'Масса',
      valueLabel: `${((def.weight ?? 0.1) * stack.qty).toFixed(2)} кг`,
      pct: Math.min(100, ((def.weight ?? 0.1) * stack.qty) * 12),
    });
    if (def.scrapValue) {
      bars.push({
        label: 'Переработка',
        valueLabel: `${def.scrapValue} скрапа`,
        pct: Math.min(100, def.scrapValue * 2),
      });
    }
  }

  return bars.slice(0, 5);
}

export const InventoryModal: React.FC<InventoryModalProps> = ({
  self,
  openContainer,
  onClose,
  onMoveItem,
  onDropItem,
  onUseInvItem,
  onCraft,
  onCancelCraft,
  onResearch,
  workshopSkins = [],
  playerToken = '',
  onEquipSkin,
  onOpenWorkshop,
  onOpenSocial,
}) => {
  const [rightTab, setRightTab] = useState<'craft' | 'research' | 'skins' | 'container'>(() =>
    openContainer ? 'container' : 'craft',
  );
  const [catFilter, setCatFilter] = useState<string>('all');
  const [invFilter, setInvFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dragSrc, setDragSrc] = useState<DragPayload | null>(null);
  const [selectedInfo, setSelectedInfo] = useState<{
    stack: ItemStack;
    kind: 'inv' | 'hotbar' | 'equip';
    slot: number;
  } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (openContainer) setRightTab('container');
    else setRightTab((prev) => (prev === 'container' ? 'craft' : prev));
  }, [openContainer?.id]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    window.addEventListener('click', close);
    return () => window.removeEventListener('click', close);
  }, [ctxMenu]);

  // Keep selected item fresh against live inventory snapshots
  const resolvedSelected = useMemo(() => {
    if (!selectedInfo) return null;
    let liveStack: ItemStack | null = null;
    if (selectedInfo.kind === 'inv') {
      liveStack = self.inventory[selectedInfo.slot] ?? null;
    } else if (selectedInfo.kind === 'hotbar') {
      liveStack = self.hotbar[selectedInfo.slot] ?? null;
    } else if (selectedInfo.kind === 'equip') {
      const slotKey = EQUIP_SLOTS[selectedInfo.slot]?.key;
      liveStack = slotKey ? (self.equipment?.[slotKey] ?? null) : null;
    }
    if (!liveStack || liveStack.itemId !== selectedInfo.stack.itemId) return null;
    return { ...selectedInfo, stack: liveStack };
  }, [selectedInfo, self.inventory, self.hotbar, self.equipment]);

  const countOwned = useMemo(() => {
    const counts = new Map<string, number>();
    const add = (s: ItemStack | null) => {
      if (!s) return;
      counts.set(s.itemId, (counts.get(s.itemId) || 0) + s.qty);
    };
    self.inventory.forEach(add);
    self.hotbar.forEach(add);
    return (itemId: string) => counts.get(itemId) || 0;
  }, [self.inventory, self.hotbar]);

  const totalWeight = useMemo(() => {
    let w = 0;
    const add = (s: ItemStack | null | undefined) => {
      if (!s) return;
      const def = ITEMS[s.itemId];
      w += (def?.weight ?? 0.1) * s.qty;
    };
    self.inventory.forEach(add);
    self.hotbar.forEach(add);
    EQUIP_SLOTS.forEach((slot) => add(self.equipment?.[slot.key]));
    return w;
  }, [self.inventory, self.hotbar, self.equipment]);

  const matchesInvFilter = (stack: ItemStack | null) => {
    if (!stack) return true;
    const def = ITEMS[stack.itemId];
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      if (!def?.name.toLowerCase().includes(q)) return false;
    }
    if (invFilter === 'all') return true;
    const cat = def?.category;
    if (invFilter === 'weapon') return cat === 'weapon' || cat === 'ammo' || cat === 'explosive' || cat === 'tool';
    if (invFilter === 'resource') return cat === 'resource';
    if (invFilter === 'component') return cat === 'component' || cat === 'keycard' || cat === 'special';
    if (invFilter === 'medical') return cat === 'medical' || cat === 'consumable';
    if (invFilter === 'armor') return cat === 'armor';
    return true;
  };

  const handleDropSlot = (toKind: InventorySlotKind, toSlot: number, e: React.DragEvent) => {
    e.preventDefault();
    if (!dragSrc) return;
    if (dragSrc.kind === toKind && dragSrc.slot === toSlot) {
      setDragSrc(null);
      return;
    }
    onMoveItem(dragSrc.kind, dragSrc.slot, toKind, toSlot, openContainer?.id, e.shiftKey);
    setDragSrc(null);
  };

  const splitStack = (kind: InventorySlotKind, slot: number, stack: ItemStack) => {
    if (stack.qty <= 1) return;
    const list =
      kind === 'inv'
        ? self.inventory
        : kind === 'hotbar'
          ? self.hotbar
          : openContainer?.items || [];
    const emptyIdx = list.findIndex((s) => !s);
    if (emptyIdx >= 0) {
      onMoveItem(kind, slot, kind, emptyIdx, openContainer?.id, true);
    }
  };

  const quickLootFromContainer = (slot: number) => {
    if (!openContainer) return;
    const emptyInv = self.inventory.findIndex((s) => !s);
    if (emptyInv >= 0) {
      onMoveItem('container', slot, 'inv', emptyInv, openContainer.id, false);
    } else {
      const emptyHotbar = self.hotbar.findIndex((s) => !s);
      if (emptyHotbar >= 0) {
        onMoveItem('container', slot, 'hotbar', emptyHotbar, openContainer.id, false);
      }
    }
  };

  const lootAllFromContainer = () => {
    if (!openContainer) return;
    let nextInvSlots = self.inventory
      .map((s, idx) => (s ? -1 : idx))
      .filter((idx) => idx >= 0);
    let nextHotSlots = self.hotbar
      .map((s, idx) => (s ? -1 : idx))
      .filter((idx) => idx >= 0);

    openContainer.items.forEach((item, idx) => {
      if (!item) return;
      const invTarget = nextInvSlots.shift();
      if (invTarget !== undefined) {
        onMoveItem('container', idx, 'inv', invTarget, openContainer.id, false);
        return;
      }
      const hotTarget = nextHotSlots.shift();
      if (hotTarget !== undefined) {
        onMoveItem('container', idx, 'hotbar', hotTarget, openContainer.id, false);
      }
    });
  };

  const dragDef = dragSrc ? ITEMS[dragSrc.stack.itemId] : null;

  const renderSlot = (
    kind: InventorySlotKind,
    slot: number,
    stack: ItemStack | null,
    label?: string,
  ) => {
    const def = stack ? ITEMS[stack.itemId] : null;
    const highlighted = kind === 'container' || kind === 'equip' ? true : matchesInvFilter(stack);
    const equipTargetHint =
      kind === 'equip' &&
      dragDef?.category === 'armor' &&
      (dragDef.equipSlot || 'chest') === EQUIP_SLOTS[slot]?.key;
    const isSelected =
      resolvedSelected && resolvedSelected.kind === kind && resolvedSelected.slot === slot;
    const isActiveHotbar = kind === 'hotbar' && self.selectedHotbar === slot;

    return (
      <div
        key={`${kind}_${slot}`}
        draggable={Boolean(stack)}
        onDragStart={() => stack && setDragSrc({ kind, slot, stack })}
        onDragEnd={() => setDragSrc(null)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => handleDropSlot(kind, slot, e)}
        onContextMenu={(e) => {
          e.preventDefault();
          if (!stack) return;
          setCtxMenu({ x: e.clientX, y: e.clientY, kind, slot, stack });
        }}
        onClick={() => {
          setCtxMenu(null);
          if (!stack) return;
          if (kind === 'container') {
            quickLootFromContainer(slot);
          } else if (kind === 'inv' || kind === 'hotbar' || kind === 'equip') {
            setSelectedInfo({ stack, kind, slot });
          }
        }}
        onDoubleClick={() => {
          if (!stack) return;
          if (kind === 'inv' || kind === 'hotbar' || kind === 'equip') {
            onUseInvItem(kind, slot);
          }
        }}
        title={def ? `${def.name} — ${def.description}` : label}
        className={`relative aspect-square w-full flex flex-col items-center justify-center cursor-pointer transition-colors select-none ${
          isSelected
            ? 'bg-[#3c4d63]/75 ring-1 ring-amber-400'
            : equipTargetHint
              ? 'bg-emerald-950/60 ring-1 ring-emerald-400'
              : isActiveHotbar
                ? 'bg-[#2f4e73]/75 ring-1 ring-sky-400/70'
                : def
                  ? `bg-[#2b3038]/82 hover:bg-[#383f49]/90 border ${RARITY_BORDER[def.rarity]}`
                  : 'bg-[#1c2026]/72 hover:bg-[#252a32]/82 border border-white/[0.06]'
        } ${!highlighted ? 'opacity-25' : ''}`}
      >
        {label && kind === 'equip' && !stack && (
          <span className="text-[9px] text-zinc-500/85 leading-none text-center px-0.5 truncate max-w-full">
            {label}
          </span>
        )}
        {label && kind === 'hotbar' && !stack && (
          <span className="text-[10px] font-mono-num text-zinc-500/75 leading-none">
            {label}
          </span>
        )}
        {def && stack && (
          <>
            <ItemIcon iconKey={def.iconKey} alt={def.name} className="w-[62%] h-[62%] drop-shadow" />
            <span
              className="absolute bottom-[2px] right-[4px] text-[10px] font-mono-num font-bold text-white leading-none"
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.95)' }}
            >
              {stack.qty > 1 ? `x${stack.qty}` : def.magSize ? `${stack.ammo ?? 0}` : ''}
            </span>
          </>
        )}
      </div>
    );
  };

  const sortedRecipes = useMemo(() => {
    const list = RECIPES.filter((r) => {
      const out = ITEMS[r.outputItemId];
      if (!out) return false;
      if (catFilter !== 'all' && out.category !== catFilter) return false;
      return true;
    });
    return list.sort((a, b) => {
      const aUnlocked = self.unlockedRecipes.includes(a.id) ? 1 : 0;
      const bUnlocked = self.unlockedRecipes.includes(b.id) ? 1 : 0;
      const aAfford =
        a.ingredients.every((i) => countOwned(i.itemId) >= i.qty) &&
        self.workbenchLevel >= a.workbenchLevel
          ? 1
          : 0;
      const bAfford =
        b.ingredients.every((i) => countOwned(i.itemId) >= i.qty) &&
        self.workbenchLevel >= b.workbenchLevel
          ? 1
          : 0;
      const aScore = aUnlocked * 2 + aAfford * 4;
      const bScore = bUnlocked * 2 + bAfford * 4;
      return bScore - aScore;
    });
  }, [catFilter, self.unlockedRecipes, self.workbenchLevel, countOwned]);

  const selDef = resolvedSelected ? ITEMS[resolvedSelected.stack.itemId] : null;
  const canUseSelected = Boolean(
    resolvedSelected &&
      selDef &&
      (resolvedSelected.kind === 'equip' ||
        selDef.category === 'medical' ||
        selDef.category === 'consumable' ||
        selDef.category === 'armor' ||
        selDef.id === 'blueprint_fragment'),
  );
  const selStatBars = useMemo(
    () => (resolvedSelected && selDef ? buildItemStatBars(selDef, resolvedSelected.stack) : []),
    [resolvedSelected, selDef],
  );

  const heldItem = self.hotbar[self.selectedHotbar] ?? null;

  const skinMap = useMemo(() => {
    const m = new Map<string, SkinFinishConfig>();
    for (const sk of workshopSkins) m.set(sk.id, sk.finish);
    return m;
  }, [workshopSkins]);

  const ownedSkins = useMemo(
    () =>
      workshopSkins.filter(
        (sk) => sk.isOwned || sk.authorToken === 'system' || (playerToken && sk.authorToken === playerToken),
      ),
    [workshopSkins, playerToken],
  );

  const craftableCount = useMemo(
    () =>
      RECIPES.filter(
        (r) =>
          self.unlockedRecipes.includes(r.id) &&
          self.workbenchLevel >= r.workbenchLevel &&
          r.ingredients.every((i) => countOwned(i.itemId) >= i.qty),
      ).length,
    [self.unlockedRecipes, self.workbenchLevel, countOwned],
  );

  return (
    <div className="fixed inset-0 z-40 bg-[#101419]/82 backdrop-blur-md flex flex-col select-none">
      {/* Top Centered Rust Crafting Header Bar */}
      <header className="h-12 shrink-0 px-4 sm:px-6 flex items-center justify-between border-b border-white/[0.07] bg-black/25">
        <div className="hidden md:flex items-center gap-3 text-xs text-zinc-400 font-mono-num">
          <span>
            Верстак <strong className="text-amber-400">Ур.{self.workbenchLevel}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Вес <strong className="text-zinc-200">{totalWeight.toFixed(1)} кг</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            У/С <strong className="text-zinc-200">{self.kills}/{self.deaths}</strong>
          </span>
        </div>

        <button
          type="button"
          onClick={() => setRightTab('craft')}
          className="mx-auto md:mx-0 px-8 py-1.5 bg-[#2a2f36]/85 hover:bg-[#353b44] border border-white/10 font-display text-base font-bold tracking-widest text-zinc-100 uppercase flex items-center gap-2 cursor-pointer"
        >
          КРАФТ
          <Hammer className="w-4 h-4 text-zinc-300" />
        </button>

        <button
          type="button"
          onClick={onClose}
          className="px-3 py-1.5 bg-[#262b32]/90 hover:bg-[#cd412b] border border-white/10 text-xs font-semibold text-zinc-200 hover:text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
        >
          <X className="w-3.5 h-3.5" /> Закрыть (TAB)
        </button>
      </header>

      {/* Main 3-Column Rust TAB Workspace */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-3">
        <div className="max-w-[1440px] mx-auto h-full grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT COLUMN: 3D Character + 4 Protections + Horizontal 8 Equip Slots + Team CTA */}
          <div className="lg:col-span-4 flex flex-col gap-2.5">
            <InventoryCharacterStage
              characterId={self.characterId}
              hairStyle={self.hairStyle}
              heldItemId={heldItem?.itemId ?? null}
              equipment={self.equipment || {}}
              equippedSkins={self.equippedSkins}
              skinResolver={(id: string) => skinMap.get(id) ?? null}
              armorProtect={self.armorProtect ?? 0}
              radProtect={self.radProtect ?? 0}
              coldProtect={self.coldProtect ?? 0}
              playerName={self.name}
              clanTag={self.clanTag}
              level={self.level ?? 1}
            />

            {/* 8 Horizontal Equipment Slots */}
            <div className="grid grid-cols-8 gap-1">
              {EQUIP_SLOTS.map((slotDef, idx) => {
                const stack = self.equipment?.[slotDef.key] ?? null;
                return renderSlot('equip', idx, stack, EQUIP_SHORT_LABELS[slotDef.key] || slotDef.label);
              })}
            </div>

            {/* Team / Clan Action Button */}
            {onOpenSocial && (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  onClick={onOpenSocial}
                  className="px-6 py-2 bg-[#2e343d]/85 hover:bg-[#3a424d] border border-white/10 font-display text-xs font-bold tracking-wider text-zinc-200 uppercase flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Users className="w-3.5 h-3.5 text-zinc-300" />
                  {self.clanTag ? `КОМАНДА [${self.clanTag}]` : 'СОЗДАТЬ КОМАНДУ'}
                </button>
              </div>
            )}
          </div>

          {/* CENTER COLUMN: Item Inspection Card + 24-Slot Inventory Grid + 6-Slot Hotbar */}
          <div className="lg:col-span-5 flex flex-col gap-3 min-w-0">
            {/* Selected Item Inspection Card (Rust Reference Top Center) */}
            <div className="bg-[#232830]/78 border border-white/[0.08]">
              {resolvedSelected && selDef ? (
                <>
                  <div className="flex items-start justify-between gap-3 px-3.5 pt-3 pb-2 border-b border-white/[0.06]">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <h3 className={`font-display text-lg font-bold tracking-wide ${RARITY_TEXT[selDef.rarity]}`}>
                          {selDef.name}
                          {resolvedSelected.stack.qty > 1 ? ` ×${resolvedSelected.stack.qty}` : ''}
                        </h3>
                        <span className="text-[11px] text-zinc-400">
                          {RARITY_LABELS[selDef.rarity]}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-300/90 leading-snug mt-1">
                        {selDef.description}
                      </p>
                      {selDef.usageText && (
                        <p className="text-[11px] text-zinc-400 mt-0.5">{selDef.usageText}</p>
                      )}
                    </div>
                    <div className="w-16 h-16 shrink-0 bg-black/30 border border-white/10 flex items-center justify-center">
                      <ItemIcon iconKey={selDef.iconKey} alt={selDef.name} className="w-11 h-11 drop-shadow" />
                    </div>
                  </div>

                  {/* INFORMATION + ACTIONS Split */}
                  <div className="grid grid-cols-1 sm:grid-cols-12">
                    <div className="sm:col-span-7 px-3.5 py-2.5 border-b sm:border-b-0 sm:border-r border-white/[0.06]">
                      <div className="text-[10px] font-bold tracking-widest text-zinc-400 uppercase mb-1.5">
                        ХАРАКТЕРИСТИКИ
                      </div>
                      <div className="space-y-1.5">
                        {selStatBars.map((bar) => (
                          <div key={bar.label} className="grid grid-cols-[92px_1fr_54px] items-center gap-2 text-[11px]">
                            <span className="text-zinc-300 truncate">{bar.label}</span>
                            <div className="h-2.5 bg-black/45 overflow-hidden">
                              <div
                                className="h-full bg-zinc-400/80"
                                style={{ width: `${Math.max(4, Math.min(100, bar.pct))}%` }}
                              />
                            </div>
                            <span className="font-mono-num text-zinc-200 text-right">{bar.valueLabel}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="sm:col-span-5 px-3 py-2.5 flex flex-col justify-between gap-2">
                      <div>
                        <div className="text-[10px] font-bold tracking-widest text-zinc-400 uppercase mb-1.5">
                          ДЕЙСТВИЯ
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {canUseSelected && (
                            <button
                              type="button"
                              onClick={() => {
                                onUseInvItem(resolvedSelected.kind, resolvedSelected.slot);
                                setSelectedInfo(null);
                              }}
                              className="w-full px-2.5 py-1.5 bg-[#3a5c32]/90 hover:bg-[#49753f] text-zinc-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              {resolvedSelected.kind === 'equip'
                                ? 'Снять экипировку'
                                : selDef.category === 'armor'
                                  ? 'Надеть'
                                  : 'Использовать'}
                            </button>
                          )}
                          {resolvedSelected.kind !== 'equip' && resolvedSelected.stack.qty > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                splitStack(resolvedSelected.kind, resolvedSelected.slot, resolvedSelected.stack)
                              }
                              className="w-full px-2.5 py-1.5 bg-white/10 hover:bg-white/15 text-zinc-200 text-xs flex items-center gap-1.5 cursor-pointer"
                            >
                              <Split className="w-3.5 h-3.5" /> Разделить пополам
                            </button>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          onDropItem(resolvedSelected.kind, resolvedSelected.slot);
                          setSelectedInfo(null);
                        }}
                        className="w-full px-2.5 py-1.5 bg-[#32363e] hover:bg-[#8c2d23] text-zinc-200 hover:text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Выбросить
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="px-4 py-6 text-center text-xs text-zinc-400">
                  Выберите предмет в инвентаре, поясе или слоте одежды, чтобы просмотреть характеристики и действия.
                  <div className="text-[11px] text-zinc-500 mt-1">
                    Перетаскивайте ЛКМ · Shift + перенос — разделить · Двойной клик — надеть/использовать
                  </div>
                </div>
              )}
            </div>

            {/* INVENTORY (24 Slots: 6x4) */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <h2 className="font-display text-base font-bold tracking-wider text-zinc-100 uppercase">
                  ИНВЕНТАРЬ
                </h2>
                <div className="flex items-center gap-2">
                  <div className="flex gap-1 overflow-x-auto">
                    {[
                      ['all', 'Все'],
                      ['weapon', 'Оружие'],
                      ['resource', 'Ресурсы'],
                      ['component', 'Детали'],
                      ['armor', 'Броня'],
                      ['medical', 'Мед'],
                    ].map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setInvFilter(k)}
                        className={`px-2 py-0.5 text-[11px] whitespace-nowrap cursor-pointer ${
                          invFilter === k
                            ? 'bg-zinc-600/80 text-white'
                            : 'bg-black/25 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-32">
                    <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-1/2 -translate-y-1/2" />
                    <input
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Поиск..."
                      className="w-full pl-6 pr-2 py-0.5 bg-black/35 border border-white/10 text-[11px] text-zinc-200 focus:outline-none focus:border-amber-500/70"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-6 gap-1">
                {self.inventory.map((s, idx) => renderSlot('inv', idx, s))}
              </div>
            </div>

            {/* 6-Slot Hotbar Directly Under Inventory Grid */}
            <div className="grid grid-cols-6 gap-1 pt-1">
              {self.hotbar.map((s, idx) => renderSlot('hotbar', idx, s, `${idx + 1}`))}
            </div>
          </div>

          {/* RIGHT COLUMN: Container Loot / Quick Craft / Blueprints / Skins + Craft Queue + Vitals */}
          <div className="lg:col-span-3 flex flex-col gap-3 min-w-0 pb-16 lg:pb-0">
            <div className="bg-[#1b2027]/78 border border-white/[0.08] flex flex-col overflow-hidden">
              {/* Right Panel Mode Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-1 px-2.5 py-2 border-b border-white/[0.07] bg-black/25">
                <div className="flex flex-wrap gap-1">
                  {openContainer && (
                    <button
                      type="button"
                      onClick={() => setRightTab('container')}
                      className={`px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer flex items-center gap-1 ${
                        rightTab === 'container'
                          ? 'bg-amber-600 text-zinc-950'
                          : 'bg-zinc-800/90 text-zinc-300 hover:bg-zinc-700'
                      }`}
                    >
                      <PackageOpen className="w-3 h-3" /> Лут
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setRightTab('craft')}
                    className={`px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                      rightTab === 'craft'
                        ? 'bg-[#cd412b] text-white'
                        : 'bg-zinc-800/90 text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    Крафт ({craftableCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('research')}
                    className={`px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap font-mono-num cursor-pointer ${
                      rightTab === 'research'
                        ? 'bg-sky-600 text-zinc-950'
                        : 'bg-zinc-800/90 text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    Чертежи · {countOwned('scrap')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRightTab('skins')}
                    className={`px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                      rightTab === 'skins'
                        ? 'bg-zinc-200 text-zinc-950'
                        : 'bg-zinc-800/90 text-zinc-300 hover:bg-zinc-700'
                    }`}
                  >
                    Скины
                  </button>
                </div>

                {onOpenWorkshop && (
                  <button
                    type="button"
                    onClick={onOpenWorkshop}
                    className="px-2 py-1 bg-black/35 hover:bg-black/55 border border-white/10 text-[10px] text-amber-300 font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Мастерская
                  </button>
                )}
              </div>

              {rightTab === 'craft' && (
                <>
                  <div className="px-3 pt-2 pb-1 flex items-center justify-between">
                    <span className="font-display text-sm font-bold tracking-wider text-zinc-100 uppercase">
                      БЫСТРЫЙ КРАФТ
                    </span>
                  </div>
                  <div className="flex gap-1 overflow-x-auto px-2.5 py-1.5 border-b border-white/[0.06] bg-black/20">
                    {[
                      ['all', 'Все'],
                      ['tool', 'Инструм.'],
                      ['weapon', 'Оружие'],
                      ['ammo', 'Патроны'],
                      ['armor', 'Броня'],
                      ['medical', 'Мед'],
                      ['building', 'База'],
                      ['explosive', 'Рейд'],
                    ].map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setCatFilter(key)}
                        className={`px-2 py-0.5 text-[11px] whitespace-nowrap shrink-0 cursor-pointer ${
                          catFilter === key ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <div className="p-2.5 space-y-1.5 overflow-y-auto max-h-[380px]">
                {rightTab === 'container' && openContainer ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold tracking-wide text-amber-400 uppercase">
                        КОНТЕЙНЕР · {openContainer.type.replace(/_/g, ' ')}
                      </span>
                      <button
                        type="button"
                        onClick={lootAllFromContainer}
                        className="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-600 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <ArrowDownToLine className="w-3 h-3" /> Забрать всё
                      </button>
                    </div>
                    <div className="grid grid-cols-6 gap-1">
                      {openContainer.items.map((s, idx) => renderSlot('container', idx, s))}
                    </div>
                    <p className="text-[11px] text-zinc-400">
                      Нажмите на предмет или перетащите его в свой инвентарь.
                    </p>
                  </div>
                ) : rightTab === 'craft' ? (
                  <>
                    {craftableCount === 0 && (
                      <div className="p-2.5 bg-black/30 border border-white/[0.05] text-xs text-zinc-400 leading-snug mb-1">
                        Здесь показаны доступные для быстрого крафта предметы. Недостающие ресурсы подсвечены красным.
                      </div>
                    )}
                    {sortedRecipes.map((r) => {
                      const out = ITEMS[r.outputItemId];
                      const unlocked = self.unlockedRecipes.includes(r.id);
                      const hasWb = self.workbenchLevel >= r.workbenchLevel;
                      const canAfford = r.ingredients.every((ing) => countOwned(ing.itemId) >= ing.qty);
                      const ready = unlocked && hasWb && canAfford;

                      return (
                        <div
                          key={r.id}
                          className={`flex items-center justify-between gap-2 p-2 border transition-colors ${
                            ready
                              ? 'border-emerald-700/70 bg-emerald-950/25'
                              : 'border-white/[0.06] bg-black/25'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className={`w-8 h-8 border flex items-center justify-center shrink-0 ${RARITY_BORDER[out.rarity]} bg-zinc-900`}
                            >
                              <ItemIcon iconKey={out.iconKey} alt={out.name} className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-zinc-100 truncate">
                                {out.name} {r.outputQty > 1 ? `×${r.outputQty}` : ''}
                              </div>
                              <div className="text-[10px] text-zinc-400 flex flex-wrap gap-x-1.5 font-mono-num">
                                {r.ingredients.map((ing) => {
                                  const have = countOwned(ing.itemId);
                                  return (
                                    <span
                                      key={ing.itemId}
                                      className={have >= ing.qty ? 'text-emerald-400' : 'text-rose-400'}
                                    >
                                      {ITEMS[ing.itemId]?.name}: {have}/{ing.qty}
                                    </span>
                                  );
                                })}
                                {r.workbenchLevel > 0 && (
                                  <span className={hasWb ? 'text-sky-400' : 'text-amber-400'}>
                                    · Ур.{r.workbenchLevel}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={!ready}
                            onClick={() => onCraft(r.id)}
                            className={`px-2 py-1 text-[11px] font-semibold shrink-0 flex items-center gap-1 whitespace-nowrap ${
                              !unlocked
                                ? 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                                : ready
                                  ? 'bg-[#cd412b] hover:bg-[#e15039] text-white cursor-pointer'
                                  : 'bg-zinc-800 text-zinc-400 cursor-not-allowed'
                            }`}
                          >
                            {unlocked ? <Hammer className="w-3 h-3" /> : <Lock className="w-3 h-3" />}
                            {unlocked ? `${r.craftTime}с` : 'Чертёж'}
                          </button>
                        </div>
                      );
                    })}
                  </>
                ) : rightTab === 'research' ? (
                  RECIPES.filter((r) => !r.defaultUnlocked).map((r) => {
                    const out = ITEMS[r.outputItemId];
                    const unlocked = self.unlockedRecipes.includes(r.id);
                    const cost = r.blueprintCost || 50;
                    const canBuy = countOwned('scrap') >= cost;
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-2 p-2 border border-white/[0.06] bg-black/25"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-8 h-8 border flex items-center justify-center shrink-0 ${RARITY_BORDER[out.rarity]} bg-zinc-900`}
                          >
                            <ItemIcon iconKey={out.iconKey} alt={out.name} className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-100 truncate">{out.name}</div>
                            <div className="text-[10px] text-zinc-400 font-mono-num">
                              {cost} Скрапа · Верстак Ур.{r.workbenchLevel}
                            </div>
                          </div>
                        </div>
                        {unlocked ? (
                          <span className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold shrink-0">
                            <Unlock className="w-3 h-3" /> Изучено
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={!canBuy}
                            onClick={() => onResearch(r.id)}
                            className={`px-2 py-1 text-[11px] font-semibold shrink-0 ${
                              canBuy
                                ? 'bg-sky-600 hover:bg-sky-500 text-zinc-950 cursor-pointer'
                                : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                            }`}
                          >
                            Изучить ({cost})
                          </button>
                        )}
                      </div>
                    );
                  })
                ) : ownedSkins.length === 0 ? (
                  <div className="text-center py-8 text-xs text-zinc-500">
                    У вас пока нет скинов. Добавьте понравившиеся скины из Мастерской.
                  </div>
                ) : (
                  ownedSkins.map((sk) => {
                    const equipped = self.equippedSkins?.[sk.targetItemId] === sk.id;
                    return (
                      <div
                        key={sk.id}
                        className={`flex items-center justify-between gap-2 p-2 border ${
                          equipped ? 'border-emerald-600/70 bg-emerald-950/20' : 'border-white/[0.06] bg-black/25'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-7 h-7 border border-white/15 shrink-0"
                            style={{
                              background: `linear-gradient(135deg, ${sk.finish.baseColor}, ${sk.finish.secondaryColor}, ${sk.finish.accentColor})`,
                            }}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-zinc-100 truncate">{sk.title}</div>
                            <div className="text-[10px] text-zinc-400 truncate">
                              {getSkinTargetLabel(sk.targetItemId)}
                            </div>
                          </div>
                        </div>
                        {onEquipSkin && (
                          <button
                            type="button"
                            onClick={() => onEquipSkin(sk.targetItemId, equipped ? null : sk.id)}
                            className={`px-2 py-1 text-[11px] font-semibold shrink-0 cursor-pointer ${
                              equipped
                                ? 'bg-zinc-700 hover:bg-zinc-600 text-zinc-100'
                                : 'bg-[#cd412b] hover:bg-[#df4d36] text-white'
                            }`}
                          >
                            {equipped ? 'Снять' : 'Надеть'}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Pinned Live Crafting Queue */}
              <div className="border-t border-white/[0.07] bg-black/35 p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-400" /> ОЧЕРЕДЬ КРАФТА ({self.craftingQueue?.length || 0}/5)
                  </span>
                </div>
                {!self.craftingQueue || self.craftingQueue.length === 0 ? (
                  <div className="text-[11px] text-zinc-500">Очередь пуста — выберите рецепт выше</div>
                ) : (
                  <div className="space-y-1 max-h-24 overflow-y-auto">
                    {self.craftingQueue.map((q) => {
                      const out = ITEMS[q.outputItemId];
                      const totalMs = Math.max(100, q.endsAt - q.startedAt);
                      const remainSec = Math.max(0, (q.endsAt - nowMs) / 1000);
                      const pct = Math.max(0, Math.min(100, ((nowMs - q.startedAt) / totalMs) * 100));
                      return (
                        <div key={q.id} className="p-1.5 bg-zinc-900/90 border border-white/10 flex items-center gap-2">
                          {out && <ItemIcon iconKey={out.iconKey} alt={out.name} className="w-5 h-5 shrink-0" />}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="text-zinc-200 font-medium truncate">
                                {out?.name || q.outputItemId} {q.outputQty > 1 ? `×${q.outputQty}` : ''}
                              </span>
                              <span className="font-mono-num text-amber-400 shrink-0 ml-1">
                                {remainSec.toFixed(1)}с
                              </span>
                            </div>
                            <div className="h-1 bg-zinc-800 overflow-hidden mt-1">
                              <div className="h-full bg-amber-500 transition-all duration-150" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onCancelCraft(q.id)}
                            title="Отменить крафт и вернуть ресурсы"
                            className="p-1 bg-zinc-800 hover:bg-rose-900 text-zinc-400 hover:text-rose-200 shrink-0 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom-Right Rust Vitals Stack Inside TAB Inventory */}
      <div className="pointer-events-none fixed bottom-3 right-4 flex flex-col gap-[3px] w-[196px]">
        {self.rad > 5 && (
          <div className="bg-[#5a1e18]/90 px-2 py-0.5 text-[11px] font-mono-num font-bold text-amber-200 flex items-center justify-between">
            <span className="flex items-center gap-1">
              <Radiation className="w-3.5 h-3.5 text-amber-400" /> РАДИАЦИЯ
            </span>
            <span>{Math.round(self.rad)}</span>
          </div>
        )}
        <div className="h-[22px] bg-[#141619]/88 px-1.5 flex items-center gap-1.5">
          <Heart className="w-3.5 h-3.5 text-white/90 fill-white/85 shrink-0" />
          <div className="flex-1 h-[15px] relative flex items-center bg-black/40 overflow-hidden">
            <div
              className="h-full bg-[#73a934] transition-all duration-150"
              style={{ width: `${Math.max(0, Math.min(100, (self.hp / (self.maxHp || 100)) * 100))}%` }}
            />
            <span
              className="absolute left-1.5 text-[11px] font-mono-num font-bold text-white leading-none"
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}
            >
              {Math.round(self.hp)}
            </span>
          </div>
        </div>
        <div className="h-[22px] bg-[#141619]/88 px-1.5 flex items-center gap-1.5">
          <CupSoda className="w-3.5 h-3.5 text-white/90 shrink-0" />
          <div className="flex-1 h-[15px] relative flex items-center bg-black/40 overflow-hidden">
            <div
              className="h-full bg-[#328cc1] transition-all duration-150"
              style={{ width: `${Math.max(0, Math.min(100, self.thirst))}%` }}
            />
            <span
              className="absolute left-1.5 text-[11px] font-mono-num font-bold text-white leading-none"
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}
            >
              {Math.round(self.thirst)}
            </span>
          </div>
        </div>
        <div className="h-[22px] bg-[#141619]/88 px-1.5 flex items-center gap-1.5">
          <Utensils className="w-3.5 h-3.5 text-white/90 shrink-0" />
          <div className="flex-1 h-[15px] relative flex items-center bg-black/40 overflow-hidden">
            <div
              className="h-full bg-[#c66c27] transition-all duration-150"
              style={{ width: `${Math.max(0, Math.min(100, self.hunger))}%` }}
            />
            <span
              className="absolute left-1.5 text-[11px] font-mono-num font-bold text-white leading-none"
              style={{ textShadow: '0 1px 2px rgba(0,0,0,0.85)' }}
            >
              {Math.round(self.hunger)}
            </span>
          </div>
        </div>
      </div>

      {/* Floating RMB Context Menu */}
      {ctxMenu && (
        <div
          style={{
            left: Math.min(window.innerWidth - 190, ctxMenu.x),
            top: Math.min(window.innerHeight - 160, ctxMenu.y),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-44 border border-zinc-700 bg-zinc-900 shadow-2xl py-1 text-xs"
        >
          {ctxMenu.kind === 'container' ? (
            <button
              type="button"
              onClick={() => {
                quickLootFromContainer(ctxMenu.slot);
                setCtxMenu(null);
              }}
              className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-100 cursor-pointer"
            >
              Забрать в рюкзак
            </button>
          ) : (
            <>
              {(ctxMenu.kind === 'equip' ||
                ITEMS[ctxMenu.stack.itemId]?.category === 'armor' ||
                ITEMS[ctxMenu.stack.itemId]?.category === 'medical' ||
                ITEMS[ctxMenu.stack.itemId]?.category === 'consumable' ||
                ctxMenu.stack.itemId === 'blueprint_fragment') && (
                <button
                  type="button"
                  onClick={() => {
                    onUseInvItem(ctxMenu.kind as 'inv' | 'hotbar' | 'equip', ctxMenu.slot);
                    setCtxMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-emerald-300 font-medium cursor-pointer"
                >
                  {ctxMenu.kind === 'equip'
                    ? 'Снять экипировку'
                    : ITEMS[ctxMenu.stack.itemId]?.category === 'armor'
                      ? 'Надеть'
                      : 'Использовать'}
                </button>
              )}
              {ctxMenu.kind !== 'equip' && ctxMenu.stack.qty > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    splitStack(ctxMenu.kind, ctxMenu.slot, ctxMenu.stack);
                    setCtxMenu(null);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-zinc-200 cursor-pointer"
                >
                  Разделить пополам
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onDropItem(ctxMenu.kind as 'inv' | 'hotbar' | 'equip', ctxMenu.slot);
                  setCtxMenu(null);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-zinc-800 text-rose-400 cursor-pointer"
              >
                Выбросить
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
