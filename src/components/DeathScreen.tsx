import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bed,
  Check,
  Clock,
  Crosshair,
  Home,
  LogOut,
  MapPin,
  Pencil,
  RefreshCw,
  RotateCcw,
  Skull,
  User,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ITEMS } from '../shared/items.ts';
import type { DeathCauseKind, SelfPlayerState, SleepingBagInfo } from '../shared/types.ts';
import { getMapGridCoord, MAP_GRID_COLS, POIS, WORLD_HALF_SIZE } from '../shared/world.ts';
import { getWorldLocationLabel, getWorldTerrainBitmap } from '../game/mapBitmap.ts';
import { ItemIcon } from './ItemIcon.tsx';

interface DeathScreenProps {
  self: SelfPlayerState;
  onRespawn: (bagId: string | null) => void;
  onRenameBag: (bagId: string, name: string) => void;
  onQuitToMenu: () => void;
}

const CAUSE_LABELS_RU: Record<DeathCauseKind, string> = {
  player: 'Игрок',
  npc: 'Противник',
  fall: 'Падение с высоты',
  drown: 'Утопление',
  radiation: 'Радиация',
  cold: 'Переохлаждение',
  hunger: 'Голод',
  thirst: 'Обезвоживание',
  explosion: 'Взрыв',
  fire: 'Огонь',
  shock: 'Удар током',
  suicide: 'Самоубийство',
  unknown: 'Неизвестная причина',
};

function formatAliveDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (days > 0) return `${days}д ${hours}ч`;
  if (hours > 0) return `${hours}ч ${mins}м`;
  if (mins > 0) return `${mins}м ${rem}с`;
  return `${rem}с`;
}

export const DeathScreen: React.FC<DeathScreenProps> = ({
  self,
  onRespawn,
  onRenameBag,
  onQuitToMenu,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 960, h: 600 });

  const [zoom, setZoom] = useState(1.15);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [selectedBagId, setSelectedBagId] = useState<string | null>(null);
  const [editingBagId, setEditingBagId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [respawning, setRespawning] = useState(false);

  const [hoverDeath, setHoverDeath] = useState<{ screenX: number; screenY: number } | null>(null);
  const [hoveredBagId, setHoveredBagId] = useState<string | null>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
  });

  // Reset respawning lock once alive flips or fallback timeout expires
  useEffect(() => {
    if (self.alive) {
      setRespawning(false);
    }
  }, [self.alive]);

  useEffect(() => {
    if (!respawning) return;
    const t = window.setTimeout(() => setRespawning(false), 3200);
    return () => window.clearTimeout(t);
  }, [respawning]);

  // Live cooldown timer every 250ms
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  // Track responsive canvas viewport size
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      setViewportSize({
        w: Math.max(320, el.clientWidth),
        h: Math.max(260, el.clientHeight),
      });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Ensure selectedBagId clears if bag was destroyed while dead
  useEffect(() => {
    if (selectedBagId && !self.sleepingBags.some((b) => b.id === selectedBagId)) {
      setSelectedBagId(null);
    }
  }, [self.sleepingBags, selectedBagId]);

  const deathInfo = self.lastDeath;
  const deathX = deathInfo?.x ?? self.x;
  const deathZ = deathInfo?.z ?? self.z;
  const deathGrid = deathInfo?.grid || getMapGridCoord(deathX, deathZ);
  const deathLocationName = useMemo(() => getWorldLocationLabel(deathX, deathZ), [deathX, deathZ]);

  const survivedSec = useMemo(() => {
    if (typeof deathInfo?.survivedSec === 'number') return deathInfo.survivedSec;
    if (deathInfo?.bornAt && deathInfo.at) return Math.max(0, (deathInfo.at - deathInfo.bornAt) / 1000);
    if (self.bornAt) return Math.max(0, ((deathInfo?.at ?? Date.now()) - self.bornAt) / 1000);
    return 0;
  }, [deathInfo, self.bornAt]);

  const hasNamedKiller = Boolean(
    (deathInfo?.causeKind === 'player' || deathInfo?.causeKind === 'npc') && deathInfo?.killerName,
  );
  const causeLabel = useMemo(() => {
    if (hasNamedKiller) return deathInfo!.killerName!;
    if (deathInfo?.causeKind && CAUSE_LABELS_RU[deathInfo.causeKind]) {
      return CAUSE_LABELS_RU[deathInfo.causeKind];
    }
    return deathInfo?.cause || self.killedBy || 'Неизвестная причина';
  }, [hasNamedKiller, deathInfo, self.killedBy]);

  const weaponDef = deathInfo?.weaponItemId ? ITEMS[deathInfo.weaponItemId] : null;
  const weaponLabel = deathInfo?.weaponName || weaponDef?.name || null;
  const distanceLabel =
    typeof deathInfo?.distanceMeters === 'number' && deathInfo.distanceMeters > 0
      ? `${Math.round(deathInfo.distanceMeters)} м`
      : null;

  const baseScale = useMemo(() => {
    // Cover the viewport cleanly while keeping full island inspectable
    return Math.min(viewportSize.w, viewportSize.h) * 0.94;
  }, [viewportSize]);

  // Draw the Rust-style full-bleed death map
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(viewportSize.w * dpr);
    canvas.height = Math.round(viewportSize.h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#0e1d29';
    ctx.fillRect(0, 0, viewportSize.w, viewportSize.h);

    const mapSize = baseScale;
    const cx = viewportSize.w * 0.5 + pan.x;
    const cy = viewportSize.h * 0.5 + pan.y;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(zoom, zoom);
    ctx.translate(-mapSize * 0.5, -mapSize * 0.5);

    const terrain = getWorldTerrainBitmap();
    ctx.drawImage(terrain, 0, 0, mapSize, mapSize);

    const toPx = (wx: number, wz: number) => ({
      x: ((wx + WORLD_HALF_SIZE) / (WORLD_HALF_SIZE * 2)) * mapSize,
      y: ((wz + WORLD_HALF_SIZE) / (WORLD_HALF_SIZE * 2)) * mapSize,
    });

    // A1..Z26 Grid Overlay
    const cellPx = mapSize / MAP_GRID_COLS;
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1 / zoom;
    ctx.beginPath();
    for (let i = 0; i <= MAP_GRID_COLS; i++) {
      const p = i * cellPx;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, mapSize);
      ctx.moveTo(0, p);
      ctx.lineTo(mapSize, p);
    }
    ctx.stroke();

    ctx.font = `700 ${Math.max(6, Math.round(9 / Math.sqrt(zoom)))}px JetBrains Mono, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    for (let c = 0; c < MAP_GRID_COLS; c++) {
      const letter = String.fromCharCode(65 + c);
      ctx.fillText(letter, c * cellPx + 2, 2);
    }
    for (let r = 0; r < MAP_GRID_COLS; r++) {
      ctx.fillText(String(r + 1), 2, r * cellPx + 10);
    }

    // Monuments (POIS)
    ctx.font = `600 ${Math.max(8, Math.round(11 / Math.sqrt(zoom)))}px Manrope, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const poi of POIS) {
      const p = toPx(poi.x, poi.z);
      const radPx = Math.max(6, (poi.radius / (WORLD_HALF_SIZE * 2)) * mapSize);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radPx, 0, Math.PI * 2);
      ctx.fillStyle = poi.safeZone
        ? 'rgba(16,185,129,0.16)'
        : poi.radiation > 0
          ? 'rgba(205,65,43,0.16)'
          : 'rgba(245,158,11,0.14)';
      ctx.fill();
      ctx.strokeStyle = poi.safeZone ? 'rgba(52,211,153,0.7)' : 'rgba(245,158,11,0.65)';
      ctx.lineWidth = 1.2 / zoom;
      ctx.stroke();

      ctx.fillStyle = 'rgba(8,10,12,0.88)';
      ctx.fillText(poi.name, p.x + 1 / zoom, p.y - radPx - 6 / zoom + 1 / zoom);
      ctx.fillStyle = '#f4f4f5';
      ctx.fillText(poi.name, p.x, p.y - radPx - 6 / zoom);
    }

    // Home Base Marker (Tool Cupboard / primary base)
    if (self.homePos) {
      const hp = toPx(self.homePos.x, self.homePos.z);
      const s = 8 / zoom;
      ctx.fillStyle = '#22c55e';
      ctx.strokeStyle = '#090d11';
      ctx.lineWidth = 1.6 / zoom;
      ctx.beginPath();
      ctx.moveTo(hp.x, hp.y - s);
      ctx.lineTo(hp.x + s, hp.y - s * 0.15);
      ctx.lineTo(hp.x + s * 0.72, hp.y - s * 0.15);
      ctx.lineTo(hp.x + s * 0.72, hp.y + s * 0.85);
      ctx.lineTo(hp.x - s * 0.72, hp.y + s * 0.85);
      ctx.lineTo(hp.x - s * 0.72, hp.y - s * 0.15);
      ctx.lineTo(hp.x - s, hp.y - s * 0.15);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.font = `700 ${Math.round(9 / Math.sqrt(zoom))}px Manrope, sans-serif`;
      ctx.fillStyle = '#bbf7d0';
      ctx.fillText(`Дом [${self.homePos.grid}]`, hp.x, hp.y + 13 / zoom);
    }

    // Sleeping Bags / Beds on Map
    for (const bag of self.sleepingBags) {
      const p = toPx(bag.x, bag.z);
      const onCd = bag.cooldownUntil > nowMs;
      const isSelected = selectedBagId === bag.id;
      const isHover = hoveredBagId === bag.id;
      const r = (isSelected || isHover ? 10 : 8) / zoom;

      // Outer selection ring
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 4 / zoom, 0, Math.PI * 2);
        ctx.strokeStyle = '#84cc16';
        ctx.lineWidth = 2.2 / zoom;
        ctx.stroke();
      }

      // Pin teardrop / circle badge
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = onCd ? '#3f3f46' : isSelected ? '#65a30d' : '#d97706';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.6 / zoom;
      ctx.stroke();

      // Inner bed glyph
      ctx.fillStyle = '#ffffff';
      const bs = r * 0.52;
      ctx.fillRect(p.x - bs, p.y - bs * 0.45, bs * 2, bs * 0.9);

      const gridTag = bag.grid || getMapGridCoord(bag.x, bag.z);
      ctx.font = `700 ${Math.round(10 / Math.sqrt(zoom))}px Manrope, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.9)';
      ctx.fillText(`${bag.name} [${gridTag}]`, p.x + 1 / zoom, p.y + r + 8 / zoom);
      ctx.fillStyle = onCd ? '#d4d4d8' : '#fef08a';
      ctx.fillText(`${bag.name} [${gridTag}]`, p.x, p.y + r + 7 / zoom);
    }

    // Red Death Skull Pin Marker
    const dp = toPx(deathX, deathZ);
    const dr = 11 / zoom;
    ctx.beginPath();
    ctx.arc(dp.x, dp.y, dr + 5 / zoom, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(205, 65, 43, 0.25)';
    ctx.fill();

    // Marker drop pin
    ctx.beginPath();
    ctx.arc(dp.x, dp.y - 3 / zoom, dr, 0, Math.PI * 2);
    ctx.fillStyle = '#cd412b';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8 / zoom;
    ctx.stroke();

    // Stylized Skull eyes & brow
    ctx.fillStyle = '#ffffff';
    const eyeR = dr * 0.22;
    ctx.beginPath();
    ctx.arc(dp.x - dr * 0.34, dp.y - 4 / zoom, eyeR, 0, Math.PI * 2);
    ctx.arc(dp.x + dr * 0.34, dp.y - 4 / zoom, eyeR, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(dp.x - dr * 0.26, dp.y + dr * 0.14 - 3 / zoom, dr * 0.52, dr * 0.24);

    ctx.font = `700 ${Math.round(10 / Math.sqrt(zoom))}px JetBrains Mono, monospace`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.9)';
    ctx.fillText(`СМЕРТЬ · ${deathGrid}`, dp.x + 1 / zoom, dp.y + dr + 9 / zoom);
    ctx.fillStyle = '#fecaca';
    ctx.fillText(`СМЕРТЬ · ${deathGrid}`, dp.x, dp.y + dr + 8 / zoom);

    ctx.restore();
  }, [viewportSize, baseScale, pan, zoom, self.sleepingBags, self.homePos, deathX, deathZ, deathGrid, selectedBagId, hoveredBagId, nowMs]);

  const screenToMapLocal = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const mapSize = baseScale;
    const cx = viewportSize.w * 0.5 + pan.x;
    const cy = viewportSize.h * 0.5 + pan.y;
    const mx = (sx - cx) / zoom + mapSize * 0.5;
    const my = (sy - cy) / zoom + mapSize * 0.5;
    return { sx, sy, mx, my, mapSize };
  };

  const worldToMapLocal = (wx: number, wz: number, mapSize: number) => ({
    x: ((wx + WORLD_HALF_SIZE) / (WORLD_HALF_SIZE * 2)) * mapSize,
    y: ((wz + WORLD_HALF_SIZE) / (WORLD_HALF_SIZE * 2)) * mapSize,
  });

  const focusWorldPoint = (wx: number, wz: number, targetZoom = 1.75) => {
    const mapSize = baseScale;
    const local = worldToMapLocal(wx, wz, mapSize);
    setZoom(targetZoom);
    setPan({
      x: -(local.x - mapSize * 0.5) * targetZoom,
      y: -(local.y - mapSize * 0.5) * targetZoom,
    });
  };

  const handleSelectBag = (bag: SleepingBagInfo) => {
    setSelectedBagId((prev) => (prev === bag.id ? null : bag.id));
    focusWorldPoint(bag.x, bag.z, Math.max(zoom, 1.55));
  };

  const selectedBag = selectedBagId
    ? self.sleepingBags.find((b) => b.id === selectedBagId) ?? null
    : null;
  const selectedBagCdSec = selectedBag
    ? Math.max(0, Math.ceil((selectedBag.cooldownUntil - nowMs) / 1000))
    : 0;

  const canRespawnSelected = !respawning && (!selectedBag || selectedBagCdSec === 0);

  const triggerRespawn = () => {
    if (!canRespawnSelected) return;
    setRespawning(true);
    onRespawn(selectedBag ? selectedBag.id : null);
  };

  const deathTimeText = useMemo(() => {
    const ts = deathInfo?.at;
    if (!ts) return '';
    return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }, [deathInfo?.at]);

  return (
    <div className="fixed inset-0 z-50 bg-[#0d1116] flex flex-col select-none">
      {/* Top Rust Death Telemetry Header Bar */}
      <header className="shrink-0 bg-[#15191f]/95 border-b border-white/[0.08] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-xl">
        <div className="flex flex-wrap items-center gap-3">
          {/* Crimson YOU DIED Header Block */}
          <div className="bg-[#8f291c] px-4 py-2 flex items-center gap-2 border border-white/10">
            <Skull className="w-5 h-5 text-white shrink-0" />
            <span className="font-display text-lg sm:text-xl font-bold tracking-wider text-white uppercase whitespace-nowrap">
              ВЫ ПОГИБЛИ
            </span>
          </div>

          {/* ALIVE FOR */}
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-bold tracking-widest text-zinc-400 uppercase">ВЫЖИЛ</span>
            <div className="h-8 px-3 bg-[#4f7c2d] text-white font-display text-sm font-bold flex items-center gap-1.5 whitespace-nowrap">
              <Clock className="w-3.5 h-3.5 text-white/90" />
              <span className="font-mono-num">{formatAliveDuration(survivedSec)}</span>
            </div>
          </div>

          {/* KILLED BY / REAL CAUSE (Never Fabricated) */}
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-bold tracking-widest text-zinc-400 uppercase">
              {hasNamedKiller ? 'УБИЛ' : 'ПРИЧИНА'}
            </span>
            <div
              className={`h-8 px-3 text-white font-display text-sm font-bold flex items-center gap-2 whitespace-nowrap border ${
                hasNamedKiller
                  ? 'bg-[#2a2f37] border-white/10'
                  : 'bg-[#252a32] border-amber-500/35 text-amber-100'
              }`}
            >
              <User className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
              <span>{causeLabel}</span>
            </div>
          </div>

          {/* WITH A (Real Weapon if applicable) */}
          {weaponLabel && (
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold tracking-widest text-zinc-400 uppercase">ОРУЖИЕ</span>
              <div className="h-8 px-3 bg-[#9e3522] text-white font-display text-sm font-bold flex items-center gap-2 whitespace-nowrap border border-white/10">
                {weaponDef && (
                  <ItemIcon iconKey={weaponDef.iconKey} alt={weaponDef.name} className="w-5 h-5 shrink-0" />
                )}
                <span>{weaponLabel}</span>
              </div>
            </div>
          )}

          {/* AT A DISTANCE OF */}
          {distanceLabel && (
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-bold tracking-widest text-zinc-400 uppercase">ДИСТАНЦИЯ</span>
              <div className="h-8 px-3 bg-[#242930] text-zinc-100 font-mono-num text-sm font-bold flex items-center whitespace-nowrap border border-white/10">
                {distanceLabel}
              </div>
            </div>
          )}

          {/* IN GRID */}
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-bold tracking-widest text-zinc-400 uppercase">КВАДРАТ</span>
            <div className="h-8 px-3 bg-[#242930] text-amber-300 font-mono-num text-sm font-bold flex items-center whitespace-nowrap border border-white/10">
              {deathGrid}
            </div>
          </div>
        </div>

        {/* Subtle Secondary Quit to Menu */}
        <button
          type="button"
          onClick={onQuitToMenu}
          className="px-3 py-2 bg-[#232830] hover:bg-[#323944] border border-white/10 text-xs font-semibold text-zinc-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" /> В главное меню
        </button>
      </header>

      {/* Center Interactive World Map */}
      <div ref={wrapRef} className="relative flex-1 min-h-0 overflow-hidden bg-[#0e1d29]">
        <canvas
          ref={canvasRef}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.max(0.95, Math.min(4.2, +(z + (e.deltaY < 0 ? 0.3 : -0.3)).toFixed(2))));
          }}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            dragRef.current = {
              active: true,
              startX: e.clientX,
              startY: e.clientY,
              origX: pan.x,
              origY: pan.y,
              moved: false,
            };
          }}
          onMouseMove={(e) => {
            if (dragRef.current.active) {
              const dx = e.clientX - dragRef.current.startX;
              const dy = e.clientY - dragRef.current.startY;
              if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
              const limit = baseScale * zoom * 0.55;
              setPan({
                x: Math.max(-limit, Math.min(limit, dragRef.current.origX + dx)),
                y: Math.max(-limit, Math.min(limit, dragRef.current.origY + dy)),
              });
            }

            const pos = screenToMapLocal(e.clientX, e.clientY);
            if (!pos) {
              setHoverDeath(null);
              setHoveredBagId(null);
              return;
            }
            const dp = worldToMapLocal(deathX, deathZ, pos.mapSize);
            const distDeath = Math.hypot(pos.mx - dp.x, pos.my - dp.y) * zoom;
            if (distDeath <= 22) {
              setHoverDeath({ screenX: pos.sx, screenY: pos.sy });
            } else {
              setHoverDeath(null);
            }

            let foundBag: string | null = null;
            for (const bag of self.sleepingBags) {
              const bp = worldToMapLocal(bag.x, bag.z, pos.mapSize);
              if (Math.hypot(pos.mx - bp.x, pos.my - bp.y) * zoom <= 18) {
                foundBag = bag.id;
                break;
              }
            }
            setHoveredBagId(foundBag);
          }}
          onMouseUp={(e) => {
            const wasClick = dragRef.current.active && !dragRef.current.moved;
            dragRef.current.active = false;
            if (wasClick && e.button === 0 && hoveredBagId) {
              const bag = self.sleepingBags.find((b) => b.id === hoveredBagId);
              if (bag) handleSelectBag(bag);
            }
          }}
          onMouseLeave={() => {
            dragRef.current.active = false;
            setHoverDeath(null);
            setHoveredBagId(null);
          }}
          className={`w-full h-full block ${hoveredBagId ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
        />

        {/* Death Skull Hover Tooltip */}
        {hoverDeath && (
          <div
            style={{
              left: Math.min(viewportSize.w - 250, Math.max(12, hoverDeath.screenX + 14)),
              top: Math.max(12, hoverDeath.screenY - 70),
            }}
            className="pointer-events-none absolute z-10 w-60 bg-[#14181e]/95 border border-[#cd412b]/80 p-2.5 shadow-2xl text-xs space-y-1"
          >
            <div className="font-display font-bold text-rose-300 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#cd412b]" /> Место смерти
              </span>
              <span className="font-mono-num text-amber-300">{deathGrid}</span>
            </div>
            <div className="text-zinc-200 font-medium">{deathLocationName}</div>
            <div className="text-[11px] text-zinc-400 font-mono-num">
              X: {Math.round(deathX)} · Z: {Math.round(deathZ)}
              {deathTimeText ? ` · ${deathTimeText}` : ''}
            </div>
            <div className="text-[11px] text-zinc-300 pt-0.5 border-t border-white/10">
              {hasNamedKiller ? `Убил: ${causeLabel}` : causeLabel}
              {weaponLabel ? ` (${weaponLabel})` : ''}
            </div>
          </div>
        )}

        {/* Map Controls Overlay Top-Right */}
        <div className="absolute top-3 right-3 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => focusWorldPoint(deathX, deathZ, 1.85)}
            title="Показать место смерти"
            className="px-2.5 py-1.5 bg-[#161b22]/90 hover:bg-[#cd412b] border border-white/10 text-[11px] font-semibold text-zinc-200 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" /> Смерть
          </button>
          {self.homePos && (
            <button
              type="button"
              onClick={() => focusWorldPoint(self.homePos!.x, self.homePos!.z, 1.85)}
              title="Показать мой дом"
              className="px-2.5 py-1.5 bg-[#161b22]/90 hover:bg-emerald-700 border border-white/10 text-[11px] font-semibold text-zinc-200 hover:text-white flex items-center gap-1 cursor-pointer transition-colors"
            >
              <Home className="w-3.5 h-3.5" /> Дом
            </button>
          )}
          <div className="flex items-center bg-[#161b22]/90 border border-white/10">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.95, +(z - 0.35).toFixed(2)))}
              className="p-1.5 hover:bg-white/10 text-zinc-200 cursor-pointer"
              title="Уменьшить"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[11px] font-mono-num text-zinc-300">{zoom.toFixed(1)}x</span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4.2, +(z + 0.35).toFixed(2)))}
              className="p-1.5 hover:bg-white/10 text-zinc-200 cursor-pointer"
              title="Увеличить"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1.15);
                setPan({ x: 0, y: 0 });
              }}
              className="p-1.5 hover:bg-white/10 text-zinc-200 border-l border-white/10 cursor-pointer"
              title="Сбросить вид"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Rust Respawn Option Bar */}
      <footer className="shrink-0 bg-[#14181e]/96 border-t border-white/[0.08] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-0.5 flex-1 min-w-0">
          {/* MAIN Random Coast Option */}
          <button
            type="button"
            onClick={() => setSelectedBagId(null)}
            className={`shrink-0 h-12 px-3.5 border flex items-center gap-2.5 text-left cursor-pointer transition-colors ${
              selectedBagId === null
                ? 'bg-[#b5551a] border-[#e07938] text-white'
                : 'bg-[#22272f] hover:bg-[#2c333d] border-white/10 text-zinc-200'
            }`}
          >
            <Bed className="w-4 h-4 shrink-0 opacity-90" />
            <div>
              <div className="font-display text-xs font-bold tracking-wider uppercase leading-none">
                MAIN
              </div>
              <div className="text-[10px] opacity-85 mt-1 leading-none">Побережье</div>
            </div>
          </button>

          {/* Player Sleeping Bags & Beds */}
          {self.sleepingBags.map((bag) => {
            const cdSec = Math.max(0, Math.ceil((bag.cooldownUntil - nowMs) / 1000));
            const selected = selectedBagId === bag.id;
            const gridTag = bag.grid || getMapGridCoord(bag.x, bag.z);
            const isEditing = editingBagId === bag.id;

            return (
              <div
                key={bag.id}
                className={`shrink-0 h-12 px-3 border flex items-center gap-2 transition-colors ${
                  selected
                    ? 'bg-[#364d24] border-[#73a934] text-white'
                    : cdSec > 0
                      ? 'bg-[#1c2026] border-white/10 text-zinc-400'
                      : 'bg-[#242a32] hover:bg-[#2f3640] border-white/10 text-zinc-100'
                }`}
              >
                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const clean = editingName.trim();
                      if (clean) onRenameBag(bag.id, clean);
                      setEditingBagId(null);
                    }}
                    className="flex items-center gap-1"
                  >
                    <input
                      autoFocus
                      value={editingName}
                      maxLength={24}
                      onChange={(e) => setEditingName(e.target.value)}
                      onBlur={() => setEditingBagId(null)}
                      className="w-28 bg-black/60 border border-white/20 px-1.5 py-0.5 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      onMouseDown={(e) => e.preventDefault()}
                      className="p-1 bg-[#5a8b2c] text-white cursor-pointer"
                    >
                      <Check className="w-3 h-3" />
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSelectBag(bag)}
                      className="flex items-center gap-2.5 text-left cursor-pointer"
                    >
                      <Bed className={`w-4 h-4 shrink-0 ${cdSec > 0 ? 'text-zinc-500' : 'text-emerald-400'}`} />
                      <div>
                        <div className="font-display text-xs font-bold tracking-wide uppercase leading-none max-w-[140px] truncate">
                          {bag.name}
                        </div>
                        <div className="text-[10px] font-mono-num opacity-85 mt-1 leading-none flex items-center gap-1.5">
                          <span>{gridTag}</span>
                          <span aria-hidden="true">·</span>
                          <span className={cdSec > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                            {cdSec > 0 ? `${cdSec}с` : 'ГОТОВ'}
                          </span>
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      title="Переименовать спальник"
                      onClick={() => {
                        setEditingBagId(bag.id);
                        setEditingName(bag.name);
                      }}
                      className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Right Green Respawn Action */}
        <button
          type="button"
          disabled={!canRespawnSelected}
          onClick={triggerRespawn}
          className={`shrink-0 h-12 px-6 font-display text-sm font-bold tracking-wider uppercase flex items-center gap-2 whitespace-nowrap transition-colors ${
            canRespawnSelected
              ? 'bg-[#5a8b2c] hover:bg-[#6aa135] text-white cursor-pointer shadow-lg'
              : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
          }`}
        >
          <RefreshCw className={`w-4 h-4 ${respawning ? 'animate-spin' : ''}`} />
          {respawning
            ? 'ВОЗРОЖДЕНИЕ...'
            : selectedBag
              ? selectedBagCdSec > 0
                ? `ПЕРЕЗАРЯДКА (${selectedBagCdSec}с)`
                : `ВОЗРОДИТЬСЯ: ${selectedBag.name}`
              : 'RANDOM RESPAWN'}
        </button>
      </footer>
    </div>
  );
};
