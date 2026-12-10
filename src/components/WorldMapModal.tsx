import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, ZoomIn, ZoomOut, RotateCcw, Send, MapPin } from 'lucide-react';
import type { SelfPlayerState, VehicleState, WorldEventInfo } from '../shared/types.ts';
import {
  getBiome,
  getMapGridCoord,
  MAP_GRID_COLS,
  POIS,
  WORLD_HALF_SIZE,
  WORLD_MICRO_POIS,
} from '../shared/world.ts';
import { getWorldTerrainBitmap, WORLD_MAP_PIXEL_SIZE } from '../game/mapBitmap.ts';

interface CustomPin {
  id: string;
  x: number;
  z: number;
  grid: string;
}

interface WorldMapModalProps {
  self: SelfPlayerState;
  events: WorldEventInfo[];
  vehicles?: VehicleState[];
  onClose: () => void;
  onSendCoordsToTeam?: (grid: string, x: number, z: number) => void;
}

const PIN_STORAGE_KEY = 'ironfall_map_pins_v1';

export const WorldMapModal: React.FC<WorldMapModalProps> = ({
  self,
  events,
  vehicles = [],
  onClose,
  onSendCoordsToTeam,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
    moved: false,
  });

  const [layers, setLayers] = useState({
    monuments: true,
    events: true,
    vehicles: true,
    team: true,
    pins: true,
    grid: true,
  });

  const [pins, setPins] = useState<CustomPin[]>(() => {
    try {
      const raw = localStorage.getItem(PIN_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as CustomPin[]) : [];
    } catch {
      return [];
    }
  });

  const savePins = (next: CustomPin[]) => {
    setPins(next);
    try {
      localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const myGrid = useMemo(() => getMapGridCoord(self.x, self.z), [self.x, self.z]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = WORLD_MAP_PIXEL_SIZE;
    canvas.width = size;
    canvas.height = size;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0c1b29';
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    ctx.translate(size * 0.5 + pan.x, size * 0.5 + pan.y);
    ctx.scale(zoom, zoom);
    ctx.translate(-size * 0.5, -size * 0.5);

    const terrain = getWorldTerrainBitmap();
    ctx.drawImage(terrain, 0, 0, size, size);

    const toPx = (wx: number, wz: number) => ({
      x: ((wx + WORLD_HALF_SIZE) / (WORLD_HALF_SIZE * 2)) * size,
      y: ((wz + WORLD_HALF_SIZE) / (WORLD_HALF_SIZE * 2)) * size,
    });

    // Rust A1..Z26 Grid Overlay
    if (layers.grid) {
      const cellPx = size / MAP_GRID_COLS;
      const myCol = myGrid.charCodeAt(0) - 65;
      const myRow = Number(myGrid.slice(1)) - 1;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
      ctx.fillRect(myCol * cellPx, myRow * cellPx, cellPx, cellPx);

      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1 / zoom;
      ctx.beginPath();
      for (let i = 0; i <= MAP_GRID_COLS; i++) {
        const p = i * cellPx;
        ctx.moveTo(p, 0);
        ctx.lineTo(p, size);
        ctx.moveTo(0, p);
        ctx.lineTo(size, p);
      }
      ctx.stroke();

      ctx.font = `700 ${Math.max(7, Math.round(9 / Math.sqrt(zoom)))}px JetBrains Mono, monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let c = 0; c < MAP_GRID_COLS; c++) {
        const letter = String.fromCharCode(65 + c);
        ctx.fillText(letter, c * cellPx + 2, 2);
        if (zoom >= 1.7) {
          for (let r = 1; r < MAP_GRID_COLS; r++) {
            ctx.fillText(`${letter}${r + 1}`, c * cellPx + 2, r * cellPx + 2);
          }
        }
      }
      for (let r = 0; r < MAP_GRID_COLS; r++) {
        ctx.fillText(String(r + 1), 2, r * cellPx + 11);
      }
    }

    // POIs
    if (layers.monuments) {
      ctx.font = `600 ${Math.max(8, Math.round(11 / Math.sqrt(zoom)))}px Manrope, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const poi of POIS) {
        const p = toPx(poi.x, poi.z);
        const isOilRig = poi.type === 'oil_rig';
        const isDanger = poi.type === 'missile_silo' || poi.type === 'launch_site' || poi.type === 'military_base' || isOilRig;
        const ringColor = poi.safeZone ? '#10b981' : isOilRig ? '#fb923c' : isDanger ? '#ef4444' : '#f59e0b';
        const radPx = Math.max(7, (poi.radius / (WORLD_HALF_SIZE * 2)) * size);

        if (isOilRig) {
          const rigR = Math.max(6, radPx * 0.72);
          ctx.fillStyle = 'rgba(234, 88, 12, 0.28)';
          ctx.fillRect(p.x - rigR, p.y - rigR, rigR * 2, rigR * 2);
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 1.6 / zoom;
          ctx.strokeRect(p.x - rigR, p.y - rigR, rigR * 2, rigR * 2);
          // Helipad H detail
          ctx.fillStyle = '#fde047';
          ctx.fillText('H', p.x, p.y);
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, radPx, 0, Math.PI * 2);
          ctx.fillStyle = poi.safeZone
            ? 'rgba(16,185,129,0.22)'
            : isDanger
              ? 'rgba(239,68,68,0.22)'
              : 'rgba(245,158,11,0.20)';
          ctx.fill();
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = 1.4 / zoom;
          ctx.stroke();
        }

        ctx.fillStyle = 'rgba(9,10,12,0.9)';
        ctx.fillText(poi.name, p.x + 0.8 / zoom, p.y - radPx - 6 / zoom + 0.8 / zoom);
        ctx.fillStyle = isOilRig ? '#fed7aa' : isDanger ? '#fecaca' : '#f4f4f5';
        ctx.fillText(poi.name, p.x, p.y - radPx - 6 / zoom);
      }

      // Micro-POIs (camps, ruins, checkpoints, caves, shacks)
      for (const mp of WORLD_MICRO_POIS) {
        const p = toPx(mp.x, mp.z);
        const r = 2.6 / zoom;
        ctx.fillStyle = mp.kind === 'camp' ? '#fb923c' : mp.kind === 'cave' ? '#94a3b8' : '#d4d4d8';
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - r);
        ctx.lineTo(p.x + r, p.y);
        ctx.lineTo(p.x, p.y + r);
        ctx.lineTo(p.x - r, p.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Sleeping bags
    for (const bag of self.sleepingBags) {
      const p = toPx(bag.x, bag.z);
      const s = 6 / zoom;
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(p.x - s * 0.5, p.y - s * 0.5, s, s);
      ctx.font = `600 ${Math.round(10 / Math.sqrt(zoom))}px Manrope, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#dcfce7';
      ctx.fillText('Спальник', p.x, p.y + 10 / zoom);
    }

    // Team / Clan Members
    if (layers.team && self.teamPositions) {
      ctx.font = `600 ${Math.round(10 / Math.sqrt(zoom))}px Manrope, sans-serif`;
      ctx.textAlign = 'center';
      for (const tm of self.teamPositions) {
        const p = toPx(tm.x, tm.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5 / zoom, 0, Math.PI * 2);
        ctx.fillStyle = tm.alive ? '#22c55e' : '#71717a';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2 / zoom;
        ctx.stroke();
        ctx.fillStyle = '#bbf7d0';
        ctx.fillText(tm.name, p.x, p.y - 8 / zoom);
      }
    }

    // Active Vehicles (Car Buggies & RIB Boats)
    if (layers.vehicles && vehicles.length > 0) {
      ctx.font = `600 ${Math.round(9 / Math.sqrt(zoom))}px Manrope, sans-serif`;
      ctx.textAlign = 'center';
      for (const v of vehicles) {
        const p = toPx(v.x, v.z);
        const s = 4.2 / zoom;
        ctx.fillStyle = v.type === 'boat' ? '#06b6d4' : '#f59e0b';
        ctx.strokeStyle = '#090a0c';
        ctx.lineWidth = 1.2 / zoom;
        ctx.fillRect(p.x - s, p.y - s, s * 2, s * 2);
        ctx.strokeRect(p.x - s, p.y - s, s * 2, s * 2);
        ctx.fillStyle = v.type === 'boat' ? '#a5f3fc' : '#fde68a';
        ctx.fillText(v.type === 'boat' ? 'Лодка' : 'Багги', p.x, p.y - 8 / zoom);
      }
    }

    // Active Events / Airdrop / Convoy / Locked Crate
    if (layers.events) {
      ctx.font = `700 ${Math.round(10 / Math.sqrt(zoom))}px Manrope, sans-serif`;
      ctx.textAlign = 'center';
      const now = Date.now();
      for (const ev of events) {
        const p = toPx(ev.x, ev.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 8 / zoom, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(239,68,68,0.35)';
        ctx.fill();
        ctx.strokeStyle = '#ef4444';
        ctx.lineWidth = 2 / zoom;
        ctx.stroke();
        ctx.fillStyle = '#fca5a5';
        const hackSec = ev.hackEndsAt ? Math.max(0, Math.ceil((ev.hackEndsAt - now) / 1000)) : 0;
        const etaSec = ev.oilRig?.heliEtaSec ? ` · CH-47 ${ev.oilRig.heliEtaSec}с` : '';
        const label = hackSec > 0 ? `${ev.title} (${hackSec}с${etaSec})` : `${ev.title}${etaSec}`;
        ctx.fillText(label, p.x, p.y - 12 / zoom);

        if (ev.oilRig && ev.oilRig.heliPhase !== 'idle') {
          const hp = toPx(ev.oilRig.heliX, ev.oilRig.heliZ);
          ctx.save();
          ctx.translate(hp.x, hp.y);
          ctx.rotate(-ev.oilRig.heliYaw);
          const s = 6.5 / zoom;
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 1.8 / zoom;
          ctx.beginPath();
          ctx.moveTo(-s, -s);
          ctx.lineTo(s, s);
          ctx.moveTo(s, -s);
          ctx.lineTo(-s, s);
          ctx.stroke();
          ctx.fillStyle = '#fef08a';
          ctx.fillRect(-s * 0.45, -s * 0.75, s * 0.9, s * 1.5);
          ctx.restore();
        }
      }
    }

    // Last Death Marker
    if (self.lastDeath) {
      const d = toPx(self.lastDeath.x, self.lastDeath.z);
      const r = 5 / zoom;
      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.4 / zoom;
      ctx.beginPath();
      ctx.moveTo(d.x - r, d.y - r);
      ctx.lineTo(d.x + r, d.y + r);
      ctx.moveTo(d.x + r, d.y - r);
      ctx.lineTo(d.x - r, d.y + r);
      ctx.stroke();
      ctx.font = `700 ${Math.round(10 / Math.sqrt(zoom))}px JetBrains Mono, monospace`;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fca5a5';
      ctx.fillText(`Смерть [${self.lastDeath.grid}]`, d.x, d.y + 11 / zoom);
    }

    // Custom Pins
    if (layers.pins) {
      ctx.font = `700 ${Math.round(10 / Math.sqrt(zoom))}px JetBrains Mono, monospace`;
      ctx.textAlign = 'center';
      for (const pin of pins) {
        const p = toPx(pin.x, pin.z);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5 / zoom, 0, Math.PI * 2);
        ctx.fillStyle = '#06b6d4';
        ctx.fill();
        ctx.strokeStyle = '#ecfeff';
        ctx.lineWidth = 1.5 / zoom;
        ctx.stroke();
        ctx.fillStyle = '#67e8f9';
        ctx.fillText(pin.grid, p.x, p.y - 9 / zoom);
      }
    }

    // Local Player Directional Arrow
    const me = toPx(self.x, self.z);
    ctx.save();
    ctx.translate(me.x, me.y);
    ctx.rotate(-self.yaw);
    const pr = 6.5 / zoom;
    ctx.beginPath();
    ctx.moveTo(0, -pr * 1.4);
    ctx.lineTo(pr, pr);
    ctx.lineTo(0, pr * 0.45);
    ctx.lineTo(-pr, pr);
    ctx.closePath();
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5 / zoom;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }, [self, events, vehicles, zoom, pan, layers, pins, myGrid]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = ((clientX - rect.left) / rect.width) * 650;
    const cy = ((clientY - rect.top) / rect.height) * 650;
    const mapX = (cx - (325 + pan.x)) / zoom + 325;
    const mapY = (cy - (325 + pan.y)) / zoom + 325;
    if (mapX < 0 || mapX > 650 || mapY < 0 || mapY > 650) return null;
    const wx = (mapX / 650) * (WORLD_HALF_SIZE * 2) - WORLD_HALF_SIZE;
    const wz = (mapY / 650) * (WORLD_HALF_SIZE * 2) - WORLD_HALF_SIZE;
    return { x: wx, z: wz };
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4">
      <div className="bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl overflow-hidden max-w-4xl w-full">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-zinc-800 bg-zinc-900/70">
          <div>
            <h2 className="font-display text-base font-bold text-zinc-100">
              КАРТА ОСТРОВА IRONFALL (2600×2600м · A1–Z26)
            </h2>
            <div className="text-xs text-zinc-400 font-mono-num flex flex-wrap items-center gap-2">
              <span className="text-sky-400 font-bold">Квадрат: {myGrid}</span>
              <span>· X {Math.round(self.x)} · Z {Math.round(self.z)}</span>
              <span>· Биом: {({
                forest: 'ЛЕС',
                plains: 'РАВНИНЫ',
                swamp: 'БОЛОТО',
                snow: 'СНЕГА',
                desert: 'ПУСТЫНЯ',
                mountain: 'ГОРЫ',
                beach: 'ПОБЕРЕЖЬЕ',
                ocean: 'ОКЕАН',
              } as Record<string, string>)[getBiome(self.x, self.z)] || getBiome(self.x, self.z).toUpperCase()}</span>
              {self.lastDeath && (
                <span className="text-rose-400">· Смерть: {self.lastDeath.grid}</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {onSendCoordsToTeam && (
              <button
                onClick={() => onSendCoordsToTeam(myGrid, Math.round(self.x), Math.round(self.z))}
                className="px-2.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-xs font-semibold text-white flex items-center gap-1"
              >
                <Send className="w-3.5 h-3.5" /> Координаты в чат
              </button>
            )}
            <button onClick={onClose} className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 flex items-center gap-1">
              <X className="w-4 h-4" /> Закрыть (M)
            </button>
          </div>
        </div>

        <div className="p-4 flex flex-col items-center gap-3">
          {/* Map Toolbar */}
          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {[
                ['grid', 'Сетка A–Z'],
                ['monuments', 'Монументы'],
                ['events', 'События'],
                ['vehicles', 'Транспорт'],
                ['team', 'Команда'],
                ['pins', 'Мои метки'],
              ].map(([k, lbl]) => {
                const key = k as keyof typeof layers;
                return (
                  <button
                    key={k}
                    onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
                    className={`px-2 py-1 rounded border text-[11px] ${
                      layers[key]
                        ? 'border-sky-600/70 bg-sky-950/50 text-sky-200'
                        : 'border-zinc-800 bg-zinc-900 text-zinc-500'
                    }`}
                  >
                    {lbl}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1">
              <button
                onClick={() => setZoom((z) => Math.max(1, +(z - 0.5).toFixed(1)))}
                className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                title="Уменьшить"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="px-2 font-mono-num text-zinc-300">{zoom.toFixed(1)}x</span>
              <button
                onClick={() => setZoom((z) => Math.min(4, +(z + 0.5).toFixed(1)))}
                className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                title="Увеличить"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
                title="Сбросить вид"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <canvas
            ref={canvasRef}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => Math.max(1, Math.min(4, +(z + (e.deltaY < 0 ? 0.35 : -0.35)).toFixed(2))));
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
              if (!dragRef.current.active) return;
              const dx = e.clientX - dragRef.current.startX;
              const dy = e.clientY - dragRef.current.startY;
              if (Math.hypot(dx, dy) > 4) dragRef.current.moved = true;
              const maxPan = (zoom - 1) * 325;
              setPan({
                x: Math.max(-maxPan, Math.min(maxPan, dragRef.current.origX + dx)),
                y: Math.max(-maxPan, Math.min(maxPan, dragRef.current.origY + dy)),
              });
            }}
            onMouseUp={(e) => {
              const wasClick = dragRef.current.active && !dragRef.current.moved;
              dragRef.current.active = false;
              if (wasClick && e.button === 0) {
                const w = screenToWorld(e.clientX, e.clientY);
                if (w) {
                  const pin: CustomPin = {
                    id: `pin_${Date.now()}`,
                    x: w.x,
                    z: w.z,
                    grid: getMapGridCoord(w.x, w.z),
                  };
                  savePins([...pins.slice(-14), pin]);
                }
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              const w = screenToWorld(e.clientX, e.clientY);
              if (!w || pins.length === 0) return;
              let bestIdx = -1;
              let bestD = 120 / zoom;
              pins.forEach((pin, idx) => {
                const d = Math.hypot(pin.x - w.x, pin.z - w.z);
                if (d < bestD) {
                  bestD = d;
                  bestIdx = idx;
                }
              });
              if (bestIdx >= 0) {
                savePins(pins.filter((_, i) => i !== bestIdx));
              }
            }}
            className="rounded border border-zinc-800 w-[620px] h-[620px] max-w-[85vw] max-h-[64vh] object-contain cursor-crosshair select-none"
          />

          <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-zinc-400">
            <span className="text-sky-400">▲ Вы</span>
            <span className="text-emerald-400">○ Безопасная зона</span>
            <span className="text-amber-400">○ Монумент</span>
            <span className="text-rose-400">✕ Смерть / Ракетная Шахта</span>
            <span className="text-cyan-400 flex items-center gap-1">
              <MapPin className="w-3 h-3" /> ЛКМ — поставить метку · ПКМ — удалить
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
