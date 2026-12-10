import React, { useMemo } from 'react';
import {
  BUILD_RADIAL_ORDER,
  BUILDING_CONFIG,
  getRadialHoveredBuildType,
  ITEMS,
} from '../shared/items.ts';
import type { ItemStack, StructureType } from '../shared/types.ts';

interface BuildingRadialMenuProps {
  open: boolean;
  dx: number;
  dy: number;
  selectedType: StructureType;
  inventory: (ItemStack | null)[];
  hotbar: (ItemStack | null)[];
  buildingAuthorized: boolean;
}

export const StructureSilhouetteIcon: React.FC<{
  type: StructureType;
  className?: string;
}> = ({ type, className = 'w-6 h-6' }) => {
  switch (type) {
    case 'foundation':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <polygon points="16,5 28,11 16,17 4,11" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="4,11 16,17 16,25 4,19" fill="currentColor" fillOpacity="0.55" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <polygon points="28,11 16,17 16,25 28,19" fill="currentColor" fillOpacity="0.4" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      );
    case 'triangle_foundation':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <polygon points="16,6 27,20 5,20" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <polygon points="5,20 27,20 27,26 5,26" fill="currentColor" fillOpacity="0.55" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      );
    case 'wall':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="6" y="6" width="20" height="20" rx="1" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="2" />
          <line x1="6" y1="12.5" x2="26" y2="12.5" stroke="currentColor" strokeWidth="1.5" />
          <line x1="6" y1="19" x2="26" y2="19" stroke="currentColor" strokeWidth="1.5" />
          <line x1="16" y1="6" x2="16" y2="12.5" stroke="currentColor" strokeWidth="1.5" />
          <line x1="12" y1="12.5" x2="12" y2="19" stroke="currentColor" strokeWidth="1.5" />
          <line x1="20" y1="12.5" x2="20" y2="19" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'low_wall':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="5" y="15" width="22" height="11" rx="1" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="2" />
          <line x1="5" y1="20.5" x2="27" y2="20.5" stroke="currentColor" strokeWidth="1.5" />
          <line x1="16" y1="15" x2="16" y2="26" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      );
    case 'high_wall':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="7" y="3" width="18" height="26" rx="1" fill="currentColor" fillOpacity="0.32" stroke="currentColor" strokeWidth="2" />
          <path d="M7 7l3-3 3 3 3-3 3 3 3-3 3 3" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <line x1="7" y1="14" x2="25" y2="14" stroke="currentColor" strokeWidth="1.4" />
          <line x1="7" y1="22" x2="25" y2="22" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'doorway':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <path d="M6 26V6h20v20h-6V12h-8v14H6z" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      );
    case 'window_wall':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <path d="M6 6h20v20H6V6zm5 5v9h10v-9H11z" fill="currentColor" fillOpacity="0.35" fillRule="evenodd" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <line x1="16" y1="11" x2="16" y2="20" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'door':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="9" y="5" width="14" height="22" rx="1" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" />
          <circle cx="20" cy="16" r="1.6" fill="currentColor" />
          <line x1="12" y1="10" x2="20" y2="10" stroke="currentColor" strokeWidth="1.4" />
          <line x1="12" y1="22" x2="20" y2="22" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'double_door':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="5" y="6" width="22" height="20" rx="1" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" />
          <line x1="16" y1="6" x2="16" y2="26" stroke="currentColor" strokeWidth="2" />
          <circle cx="13.5" cy="16" r="1.3" fill="currentColor" />
          <circle cx="18.5" cy="16" r="1.3" fill="currentColor" />
        </svg>
      );
    case 'ceiling':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <polygon points="16,8 28,14 16,20 4,14" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <polyline points="4,17 16,23 28,17" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      );
    case 'triangle_ceiling':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <polygon points="16,7 27,21 5,21" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <line x1="5" y1="24" x2="27" y2="24" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'stairs':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <path d="M5 25h6v-5h5v-5h5v-5h6v15H5z" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      );
    case 'stairs_frame':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <line x1="6" y1="25" x2="25" y2="7" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="10" y1="26" x2="27" y2="10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <line x1="9" y1="22" x2="14" y2="22" stroke="currentColor" strokeWidth="2" />
          <line x1="13" y1="18" x2="18" y2="18" stroke="currentColor" strokeWidth="2" />
          <line x1="17" y1="14" x2="22" y2="14" stroke="currentColor" strokeWidth="2" />
          <line x1="21" y1="10" x2="26" y2="10" stroke="currentColor" strokeWidth="2" />
        </svg>
      );
    case 'roof':
    case 'triangle_roof':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <polygon points="4,22 16,8 28,22" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <line x1="10" y1="15" x2="22" y2="15" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'triangle_wall':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <polygon points="6,25 6,8 26,25" fill="currentColor" fillOpacity="0.38" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <line x1="6" y1="17" x2="16.5" y2="17" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'pillar':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="10" y="5" width="12" height="3" rx="0.5" fill="currentColor" />
          <rect x="13" y="8" width="6" height="16" fill="currentColor" fillOpacity="0.45" stroke="currentColor" strokeWidth="2" />
          <rect x="10" y="24" width="12" height="3" rx="0.5" fill="currentColor" />
        </svg>
      );
    case 'balcony':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="5" y="19" width="22" height="6" fill="currentColor" fillOpacity="0.45" stroke="currentColor" strokeWidth="2" />
          <line x1="6" y1="11" x2="26" y2="11" stroke="currentColor" strokeWidth="2" />
          <line x1="7" y1="11" x2="7" y2="19" stroke="currentColor" strokeWidth="1.8" />
          <line x1="13" y1="11" x2="13" y2="19" stroke="currentColor" strokeWidth="1.6" />
          <line x1="19" y1="11" x2="19" y2="19" stroke="currentColor" strokeWidth="1.6" />
          <line x1="25" y1="11" x2="25" y2="19" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'hatch':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="5" y="15" width="22" height="5" rx="1" fill="currentColor" fillOpacity="0.45" stroke="currentColor" strokeWidth="2" />
          <line x1="12" y1="6" x2="12" y2="27" stroke="currentColor" strokeWidth="2" />
          <line x1="20" y1="6" x2="20" y2="27" stroke="currentColor" strokeWidth="2" />
          <line x1="12" y1="10" x2="20" y2="10" stroke="currentColor" strokeWidth="1.8" />
          <line x1="12" y1="24" x2="20" y2="24" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'shutter':
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="5" y="8" width="9" height="16" fill="currentColor" fillOpacity="0.4" stroke="currentColor" strokeWidth="2" />
          <rect x="18" y="8" width="9" height="16" fill="currentColor" fillOpacity="0.4" stroke="currentColor" strokeWidth="2" />
          <line x1="7" y1="13" x2="12" y2="13" stroke="currentColor" strokeWidth="1.4" />
          <line x1="7" y1="18" x2="12" y2="18" stroke="currentColor" strokeWidth="1.4" />
          <line x1="20" y1="13" x2="25" y2="13" stroke="currentColor" strokeWidth="1.4" />
          <line x1="20" y1="18" x2="25" y2="18" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 32 32" className={className} fill="none">
          <rect x="7" y="7" width="18" height="18" fill="currentColor" fillOpacity="0.35" stroke="currentColor" strokeWidth="2" />
        </svg>
      );
  }
};

function describeArcSector(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startAngle: number,
  endAngle: number,
): string {
  const x1 = cx + rOuter * Math.cos(startAngle);
  const y1 = cy + rOuter * Math.sin(startAngle);
  const x2 = cx + rOuter * Math.cos(endAngle);
  const y2 = cy + rOuter * Math.sin(endAngle);
  const x3 = cx + rInner * Math.cos(endAngle);
  const y3 = cy + rInner * Math.sin(endAngle);
  const x4 = cx + rInner * Math.cos(startAngle);
  const y4 = cy + rInner * Math.sin(startAngle);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOuter} ${rOuter} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${rInner} ${rInner} 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;
}

export const BuildingRadialMenu: React.FC<BuildingRadialMenuProps> = ({
  open,
  dx,
  dy,
  selectedType,
  inventory,
  hotbar,
  buildingAuthorized,
}) => {
  const countOwned = useMemo(() => {
    const map = new Map<string, number>();
    const add = (s: ItemStack | null) => {
      if (!s) return;
      map.set(s.itemId, (map.get(s.itemId) || 0) + s.qty);
    };
    inventory.forEach(add);
    hotbar.forEach(add);
    return (itemId: string) => map.get(itemId) || 0;
  }, [inventory, hotbar]);

  const hoveredType = getRadialHoveredBuildType(dx, dy);
  const activeType = hoveredType ?? selectedType;
  const activeCfg = BUILDING_CONFIG[activeType];

  const hasMaterials = activeCfg.cost.every((c) => countOwned(c.itemId) >= c.qty);

  // Clamp pointer dot inside outer wheel ring
  const dist = Math.hypot(dx, dy);
  const maxR = 198;
  const clampFactor = dist > maxR ? maxR / dist : 1;
  const ptrX = 230 + dx * clampFactor;
  const ptrY = 230 + dy * clampFactor;

  const size = 460;
  const cx = size / 2;
  const cy = size / 2;
  const rInner = 114;
  const rOuter = 216;
  const rIcon = (rInner + rOuter) * 0.5;
  const step = (Math.PI * 2) / BUILD_RADIAL_ORDER.length;
  const gap = 0.012;

  return (
    <div
      aria-hidden={!open}
      className={`pointer-events-none fixed inset-0 z-30 flex items-center justify-center transition-opacity duration-150 ${
        open ? 'opacity-100' : 'opacity-0'
      }`}
    >
      <div
        className={`relative flex items-center justify-center transition-transform duration-150 ease-out ${
          open ? 'scale-100' : 'scale-90'
        }`}
        style={{ width: size, height: size }}
      >
        {/* Translucent Backdrop Wheel */}
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="drop-shadow-[0_14px_40px_rgba(0,0,0,0.65)]"
        >
          <circle
            cx={cx}
            cy={cy}
            r={rOuter + 6}
            fill="rgba(9, 10, 14, 0.42)"
            stroke="rgba(255, 255, 255, 0.08)"
            strokeWidth="1.5"
          />

          {BUILD_RADIAL_ORDER.map((type, idx) => {
            const centerAngle = -Math.PI / 2 + idx * step;
            const a0 = centerAngle - step * 0.5 + gap;
            const a1 = centerAngle + step * 0.5 - gap;
            const isHovered = hoveredType === type;
            const isSelected = !hoveredType && selectedType === type;
            const active = isHovered || isSelected;
            const cfg = BUILDING_CONFIG[type];
            const affordable = cfg.cost.every((c) => countOwned(c.itemId) >= c.qty);

            return (
              <path
                key={type}
                d={describeArcSector(cx, cy, rInner, rOuter, a0, a1)}
                fill={
                  active
                    ? 'rgba(185, 28, 28, 0.88)'
                    : affordable
                      ? 'rgba(20, 22, 28, 0.84)'
                      : 'rgba(20, 14, 16, 0.82)'
                }
                stroke={active ? 'rgba(248, 113, 113, 0.95)' : 'rgba(255, 255, 255, 0.09)'}
                strokeWidth={active ? 2 : 1}
              />
            );
          })}

          {/* Central Dark Medallion Backdrop */}
          <circle
            cx={cx}
            cy={cy}
            r={rInner - 6}
            fill="rgba(12, 14, 18, 0.94)"
            stroke="rgba(220, 38, 38, 0.45)"
            strokeWidth="2"
          />

          {/* Radial Pointer Reticle */}
          {dist >= 14 && (
            <>
              <line
                x1={cx}
                y1={cy}
                x2={ptrX}
                y2={ptrY}
                stroke="rgba(248, 113, 113, 0.45)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <circle
                cx={ptrX}
                cy={ptrY}
                r="5.5"
                fill="#ef4444"
                stroke="#ffffff"
                strokeWidth="1.5"
              />
            </>
          )}
        </svg>

        {/* Sector Icons Positioned Over Each Arc */}
        {BUILD_RADIAL_ORDER.map((type, idx) => {
          const angle = -Math.PI / 2 + idx * step;
          const ix = cx + rIcon * Math.cos(angle);
          const iy = cy + rIcon * Math.sin(angle);
          const active = hoveredType ? hoveredType === type : selectedType === type;
          const affordable = BUILDING_CONFIG[type].cost.every((c) => countOwned(c.itemId) >= c.qty);

          return (
            <div
              key={type}
              style={{
                left: ix,
                top: iy,
                transform: `translate(-50%, -50%) scale(${active ? 1.15 : 1})`,
              }}
              className={`absolute transition-transform duration-100 ${
                active
                  ? 'text-white'
                  : affordable
                    ? 'text-red-500'
                    : 'text-red-900/80'
              }`}
            >
              <StructureSilhouetteIcon type={type} className="w-6 h-6" />
            </div>
          );
        })}

        {/* Central Semantic Info Panel */}
        <div
          className="absolute flex flex-col items-center justify-center text-center px-4"
          style={{ width: (rInner - 12) * 2, height: (rInner - 12) * 2 }}
        >
          <div className="text-red-500 mb-1">
            <StructureSilhouetteIcon type={activeType} className="w-8 h-8" />
          </div>
          <div className="font-display text-sm font-bold text-zinc-100 leading-tight">
            {activeCfg.name}
          </div>
          <p className="text-[10px] text-zinc-400 leading-tight mt-1 line-clamp-2 max-w-[175px]">
            {activeCfg.description}
          </p>

          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-[11px] font-mono-num">
            {activeCfg.cost.map((c) => {
              const have = countOwned(c.itemId);
              const ok = have >= c.qty;
              return (
                <span key={c.itemId} className={ok ? 'text-emerald-400' : 'text-rose-400 font-semibold'}>
                  {ITEMS[c.itemId]?.name}: {have}/{c.qty}
                </span>
              );
            })}
          </div>

          {!buildingAuthorized ? (
            <div className="mt-1.5 text-[10px] font-semibold text-rose-400">
              Нужна авторизация шкафа
            </div>
          ) : !hasMaterials ? (
            <div className="mt-1.5 text-[10px] font-semibold text-rose-400">
              Недостаточно ресурсов
            </div>
          ) : null}
        </div>

        {/* Bottom Hint */}
        <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 whitespace-nowrap bg-zinc-950/90 border border-zinc-800 px-3 py-1 rounded text-[11px] text-zinc-300">
          Отпустите ПКМ — выбрать · R — поворот · ESC — отмена
        </div>
      </div>
    </div>
  );
};
