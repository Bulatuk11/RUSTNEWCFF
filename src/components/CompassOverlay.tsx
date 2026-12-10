import React, { useEffect, useRef } from 'react';

interface CompassOverlayProps {
  getBearingDeg: () => number;
  visible: boolean;
}

const CARDINALS: Record<number, string> = {
  0: 'N',
  45: 'NE',
  90: 'E',
  135: 'SE',
  180: 'S',
  225: 'SW',
  270: 'W',
  315: 'NW',
};

const PX_PER_DEG = 3.2;

interface TickMark {
  deg: number;
  label: string | null;
  isCardinal: boolean;
  isMajor: boolean;
}

const BASE_TICKS: TickMark[] = [];
for (let deg = 0; deg < 360; deg += 5) {
  const cardinal = CARDINALS[deg];
  if (cardinal) {
    BASE_TICKS.push({ deg, label: cardinal, isCardinal: true, isMajor: true });
  } else if (deg % 10 === 0) {
    const nearCardinal = Object.keys(CARDINALS).some((k) => {
      const diff = Math.abs(Number(k) - deg);
      return diff <= 5 || Math.abs(diff - 360) <= 5;
    });
    BASE_TICKS.push({
      deg,
      label: nearCardinal ? null : String(deg),
      isCardinal: false,
      isMajor: true,
    });
  } else {
    BASE_TICKS.push({ deg, label: null, isCardinal: false, isMajor: false });
  }
}

// Tile 3 full 360° cycles (-360 .. 720) for seamless infinite wrap at 0/360 seam
const WRAPPED_TICKS: (TickMark & { renderDeg: number })[] = [];
for (const cycle of [-360, 0, 360]) {
  for (const t of BASE_TICKS) {
    WRAPPED_TICKS.push({ ...t, renderDeg: t.deg + cycle });
  }
}

export const CompassOverlay: React.FC<CompassOverlayProps> = ({ getBearingDeg, visible }) => {
  const stripRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!visible) return;
    let rafId = 0;
    const tick = () => {
      const el = stripRef.current;
      if (el) {
        const bearing = ((getBearingDeg() % 360) + 360) % 360;
        // Center of strip corresponds to bearing + 360 cycle
        const offsetPx = -(bearing + 360) * PX_PER_DEG;
        el.style.transform = `translate3d(${offsetPx.toFixed(2)}px, 0, 0)`;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [getBearingDeg, visible]);

  if (!visible) return null;

  return (
    <div
      className="pointer-events-none fixed top-1.5 left-1/2 -translate-x-1/2 z-20 w-[440px] max-w-[82vw] h-10 overflow-hidden select-none"
      style={{
        maskImage: 'linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.92) 16%, rgba(0,0,0,1) 50%, rgba(0,0,0,0.92) 84%, transparent 100%)',
        WebkitMaskImage:
          'linear-gradient(90deg, transparent 0%, rgba(0,0,0,0.92) 16%, rgba(0,0,0,1) 50%, rgba(0,0,0,0.92) 84%, transparent 100%)',
      }}
    >
      {/* Center static pointer triangle */}
      <div className="absolute left-1/2 top-0 -translate-x-1/2 z-10 flex flex-col items-center">
        <div
          className="w-0 h-0 border-l-[4px] border-r-[4px] border-t-[5px] border-l-transparent border-r-transparent border-t-white/90"
          style={{ filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.85))' }}
        />
      </div>

      {/* Sliding 360° degree ribbon anchored at horizontal center */}
      <div
        ref={stripRef}
        className="absolute top-1.5 left-1/2 will-change-transform"
        style={{ width: `${360 * 3 * PX_PER_DEG}px` }}
      >
        {WRAPPED_TICKS.map((t) => (
          <div
            key={`${t.renderDeg}`}
            className="absolute top-0 flex flex-col items-center -translate-x-1/2"
            style={{ left: `${(t.renderDeg + 360) * PX_PER_DEG}px` }}
          >
            <div
              className={`w-[1.5px] ${
                t.isCardinal ? 'h-2.5 bg-white/95' : t.isMajor ? 'h-2 bg-white/80' : 'h-1 bg-white/55'
              }`}
              style={{ boxShadow: '0 1px 2px rgba(0,0,0,0.85)' }}
            />
            {t.label && (
              <span
                className={`mt-0.5 leading-none font-display ${
                  t.isCardinal ? 'text-[13px] font-bold text-white tracking-wider' : 'text-[10px] font-semibold text-white/85'
                }`}
                style={{ textShadow: '0 1px 3px rgba(0,0,0,0.95), 0 0 6px rgba(0,0,0,0.7)' }}
              >
                {t.label}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
