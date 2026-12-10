import React from 'react';
import type { CrosshairSettings } from '../game/settings.ts';

interface CrosshairGraphicProps {
  settings: CrosshairSettings;
  hitmarker?: 'none' | 'normal' | 'head';
  forceShow?: boolean;
}

export const CrosshairGraphic: React.FC<CrosshairGraphicProps> = ({
  settings,
  hitmarker = 'none',
  forceShow = false,
}) => {
  if (!settings.enabled && !forceShow) return null;

  const half = 48;
  const cx = half;
  const cy = half;
  const gap = settings.gap;
  const len = settings.size;
  const thick = settings.thickness;
  const showCross = settings.shape === 'cross' || settings.shape === 'cross_dot';
  const showCircle = settings.shape === 'circle';
  const showDot = settings.shape === 'dot' || settings.shape === 'cross_dot' || settings.centerDot;
  const dotR = Math.max(1, settings.centerDotSize);
  const circleR = Math.max(4, gap + len * 0.7);

  return (
    <svg
      width={half * 2}
      height={half * 2}
      viewBox={`0 0 ${half * 2} ${half * 2}`}
      style={{ opacity: settings.opacity }}
      className="pointer-events-none select-none overflow-visible"
    >
      {/* Black crisp outline pass */}
      {settings.outline && (
        <g stroke="#000000" strokeOpacity={0.88} fill="none">
          {showCross && (
            <>
              <line x1={cx - gap - len} y1={cy} x2={cx - gap} y2={cy} strokeWidth={thick + 2} strokeLinecap="butt" />
              <line x1={cx + gap} y1={cy} x2={cx + gap + len} y2={cy} strokeWidth={thick + 2} strokeLinecap="butt" />
              <line x1={cx} y1={cy - gap - len} x2={cx} y2={cy - gap} strokeWidth={thick + 2} strokeLinecap="butt" />
              <line x1={cx} y1={cy + gap} x2={cx} y2={cy + gap + len} strokeWidth={thick + 2} strokeLinecap="butt" />
            </>
          )}
          {showCircle && <circle cx={cx} cy={cy} r={circleR} strokeWidth={thick + 2} />}
          {showDot && <circle cx={cx} cy={cy} r={dotR + 1} fill="#000000" stroke="none" />}
        </g>
      )}

      {/* Main colored crosshair pass */}
      <g stroke={settings.color} fill="none">
        {showCross && (
          <>
            <line x1={cx - gap - len} y1={cy} x2={cx - gap} y2={cy} strokeWidth={thick} strokeLinecap="butt" />
            <line x1={cx + gap} y1={cy} x2={cx + gap + len} y2={cy} strokeWidth={thick} strokeLinecap="butt" />
            <line x1={cx} y1={cy - gap - len} x2={cx} y2={cy - gap} strokeWidth={thick} strokeLinecap="butt" />
            <line x1={cx} y1={cy + gap} x2={cx} y2={cy + gap + len} strokeWidth={thick} strokeLinecap="butt" />
          </>
        )}
        {showCircle && <circle cx={cx} cy={cy} r={circleR} strokeWidth={thick} />}
        {showDot && <circle cx={cx} cy={cy} r={dotR} fill={settings.color} stroke="none" />}
      </g>

      {/* Combat Hitmarker diagonal ticks */}
      {hitmarker !== 'none' && (
        <g stroke={hitmarker === 'head' ? '#f43f5e' : '#ffffff'} strokeWidth={2.2} strokeLinecap="round">
          <line x1={cx - 12} y1={cy - 12} x2={cx - 5} y2={cy - 5} />
          <line x1={cx + 12} y1={cy - 12} x2={cx + 5} y2={cy - 5} />
          <line x1={cx - 12} y1={cy + 12} x2={cx - 5} y2={cy + 5} />
          <line x1={cx + 12} y1={cy + 12} x2={cx + 5} y2={cy + 5} />
        </g>
      )}
    </svg>
  );
};
