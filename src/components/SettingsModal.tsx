import React, { useEffect, useState } from 'react';
import {
  Volume2,
  VolumeX,
  Monitor,
  X,
  RotateCcw,
  Keyboard,
  LayoutGrid,
  Sparkles,
  Check,
  Tv,
} from 'lucide-react';
import {
  autoDetectGraphicsSettings,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_CONTROLS_SETTINGS,
  DEFAULT_CROSSHAIR_SETTINGS,
  DEFAULT_GRAPHICS_SETTINGS,
  DEFAULT_INTERFACE_SETTINGS,
  DEFAULT_SENSITIVITY_SETTINGS,
  formatKeyCode,
  GRAPHICS_PRESETS,
  type AntiAliasingMode,
  type AudioSettings,
  type ControlAction,
  type ControlsSettings,
  type CrosshairSettings,
  type CrosshairShape,
  type DisplayMode,
  type EffectsQuality,
  type GraphicsPreset,
  type GraphicsSettings,
  type InterfaceSettings,
  type LightingQuality,
  type SensitivitySettings,
  type ShaderQuality,
  type ShadowQuality,
  type TextureQuality,
  type VegetationQuality,
  type WaterQuality,
} from '../game/settings.ts';
import type { AppLang } from '../shared/i18n.ts';
import { CrosshairGraphic } from './CrosshairOverlay.tsx';

export type SettingsTab = 'graphics' | 'interface' | 'audio' | 'controls' | 'screen' | 'effects';

export interface AllSettingsBundle {
  graphics: GraphicsSettings;
  controls: ControlsSettings;
  sensitivity: SensitivitySettings;
  crosshair: CrosshairSettings;
  audio: AudioSettings;
  interfaceSettings: InterfaceSettings;
}

interface SettingsModalProps {
  lang?: AppLang;
  initial: AllSettingsBundle;
  isSoftwareGl: boolean;
  maxTextureSize: number;
  embedded?: boolean;
  onApplyAll: (next: AllSettingsBundle) => void;
  onClose?: () => void;
  onExitToMenu?: () => void;
}

const CONTROL_LABELS: { action: ControlAction; labelRu: string; labelEn: string; hintRu?: string }[] = [
  { action: 'forward', labelRu: 'Движение вперёд', labelEn: 'Move Forward' },
  { action: 'backward', labelRu: 'Движение назад', labelEn: 'Move Backward' },
  { action: 'left', labelRu: 'Шаг влево', labelEn: 'Strafe Left' },
  { action: 'right', labelRu: 'Шаг вправо', labelEn: 'Strafe Right' },
  { action: 'jump', labelRu: 'Прыжок', labelEn: 'Jump' },
  { action: 'sprint', labelRu: 'Бег (удержание)', labelEn: 'Sprint' },
  { action: 'crouch', labelRu: 'Присесть', labelEn: 'Crouch' },
  {
    action: 'freelook',
    labelRu: 'Свободный обзор (FreeLook)',
    labelEn: 'FreeLook (Head Turn)',
    hintRu: 'Поворот головы на 360° без смены курса',
  },
  { action: 'interact', labelRu: 'Взаимодействие / Подбор', labelEn: 'Interact / Loot' },
  { action: 'reload', labelRu: 'Перезарядка', labelEn: 'Reload' },
  { action: 'rotateBuild', labelRu: 'Поворот постройки', labelEn: 'Rotate Structure' },
  { action: 'hammerMode', labelRu: 'Режим киянки / Снос', labelEn: 'Hammer Mode' },
  { action: 'inventory', labelRu: 'Инвентарь (TAB)', labelEn: 'Inventory (TAB)' },
  { action: 'craft', labelRu: 'Быстрая стройка', labelEn: 'Building Selector' },
  { action: 'map', labelRu: 'Карта острова', labelEn: 'World Map' },
  { action: 'social', labelRu: 'Кланы и игроки', labelEn: 'Clans & Social' },
  { action: 'chat', labelRu: 'Чат', labelEn: 'Chat' },
];

const CROSSHAIR_COLORS = ['#34d399', '#ef4444', '#facc15', '#38bdf8', '#ffffff', '#f97316', '#e879f9'];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  lang = 'ru',
  initial,
  isSoftwareGl,
  maxTextureSize,
  embedded = false,
  onApplyAll,
  onClose,
  onExitToMenu,
}) => {
  const [tab, setTab] = useState<SettingsTab>('graphics');
  const [draft, setDraft] = useState<AllSettingsBundle>(initial);
  const [capturingAction, setCapturingAction] = useState<ControlAction | null>(null);
  const [appliedBanner, setAppliedBanner] = useState(false);

  // Sync external defaults updates if reset outside
  useEffect(() => {
    setDraft(initial);
  }, [initial]);

  useEffect(() => {
    if (!capturingAction) return;
    const handleKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        const nextBundle: AllSettingsBundle = {
          ...draft,
          controls: { ...draft.controls, [capturingAction]: e.code },
        };
        setDraft(nextBundle);
        if (embedded) onApplyAll(nextBundle);
      }
      setCapturingAction(null);
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [capturingAction, draft, embedded, onApplyAll]);

  const commitDraft = (next: AllSettingsBundle, showNotice = false) => {
    setDraft(next);
    if (embedded || showNotice) {
      onApplyAll(next);
    }
    if (showNotice) {
      setAppliedBanner(true);
      window.setTimeout(() => setAppliedBanner(false), 1600);
    }
  };

  const resetCurrentTab = () => {
    let next: AllSettingsBundle = { ...draft };
    if (tab === 'graphics') {
      next = {
        ...draft,
        graphics: {
          ...DEFAULT_GRAPHICS_SETTINGS,
          displayMode: draft.graphics.displayMode,
          fullscreen: draft.graphics.fullscreen,
          brightness: draft.graphics.brightness,
          resolutionScale: draft.graphics.resolutionScale,
          vsync: draft.graphics.vsync,
          fpsCap: draft.graphics.fpsCap,
          showStats: draft.graphics.showStats,
        },
      };
    } else if (tab === 'interface') {
      next = {
        ...draft,
        interfaceSettings: { ...DEFAULT_INTERFACE_SETTINGS },
        crosshair: { ...DEFAULT_CROSSHAIR_SETTINGS },
      };
    } else if (tab === 'audio') {
      next = { ...draft, audio: { ...DEFAULT_AUDIO_SETTINGS } };
    } else if (tab === 'controls') {
      next = {
        ...draft,
        controls: { ...DEFAULT_CONTROLS_SETTINGS },
        sensitivity: { ...DEFAULT_SENSITIVITY_SETTINGS, fov: draft.sensitivity.fov },
      };
    } else if (tab === 'screen') {
      next = {
        ...draft,
        graphics: {
          ...draft.graphics,
          displayMode: DEFAULT_GRAPHICS_SETTINGS.displayMode,
          fullscreen: DEFAULT_GRAPHICS_SETTINGS.fullscreen,
          brightness: DEFAULT_GRAPHICS_SETTINGS.brightness,
          resolutionScale: DEFAULT_GRAPHICS_SETTINGS.resolutionScale,
          vsync: DEFAULT_GRAPHICS_SETTINGS.vsync,
          fpsCap: DEFAULT_GRAPHICS_SETTINGS.fpsCap,
          showStats: DEFAULT_GRAPHICS_SETTINGS.showStats,
        },
        sensitivity: { ...draft.sensitivity, fov: DEFAULT_SENSITIVITY_SETTINGS.fov },
      };
    } else if (tab === 'effects') {
      next = {
        ...draft,
        graphics: {
          ...draft.graphics,
          effectsQuality: DEFAULT_GRAPHICS_SETTINGS.effectsQuality,
          antiAliasing: DEFAULT_GRAPHICS_SETTINGS.antiAliasing,
          postProcessing: DEFAULT_GRAPHICS_SETTINGS.postProcessing,
          ambientOcclusion: DEFAULT_GRAPHICS_SETTINGS.ambientOcclusion,
          particlesEnabled: DEFAULT_GRAPHICS_SETTINGS.particlesEnabled,
          envEffectsEnabled: DEFAULT_GRAPHICS_SETTINGS.envEffectsEnabled,
          dynamicEffects: DEFAULT_GRAPHICS_SETTINGS.dynamicEffects,
        },
      };
    }
    commitDraft(next, true);
  };

  const resetAllDefaults = () => {
    const clean: AllSettingsBundle = {
      graphics: { ...DEFAULT_GRAPHICS_SETTINGS },
      controls: { ...DEFAULT_CONTROLS_SETTINGS },
      sensitivity: { ...DEFAULT_SENSITIVITY_SETTINGS },
      crosshair: { ...DEFAULT_CROSSHAIR_SETTINGS },
      audio: { ...DEFAULT_AUDIO_SETTINGS },
      interfaceSettings: { ...DEFAULT_INTERFACE_SETTINGS },
    };
    commitDraft(clean, true);
  };

  const updateGraphic = <K extends keyof GraphicsSettings>(key: K, val: GraphicsSettings[K]) => {
    const nextGraphics: GraphicsSettings = {
      ...draft.graphics,
      preset:
        key === 'showStats' || key === 'fullscreen' || key === 'displayMode' || key === 'brightness'
          ? draft.graphics.preset
          : 'custom',
      [key]: val,
    };
    if (key === 'displayMode') {
      nextGraphics.fullscreen = val === 'fullscreen';
    } else if (key === 'fullscreen') {
      nextGraphics.displayMode = val ? 'fullscreen' : 'windowed';
    }
    commitDraft({ ...draft, graphics: nextGraphics });
  };

  const setPreset = (preset: Exclude<GraphicsPreset, 'custom'>) => {
    commitDraft({
      ...draft,
      graphics: {
        ...GRAPHICS_PRESETS[preset],
        fullscreen: draft.graphics.fullscreen,
        displayMode: draft.graphics.displayMode,
        brightness: draft.graphics.brightness,
        showStats: draft.graphics.showStats,
      },
    });
  };

  const runAutoDetect = () => {
    const detected = autoDetectGraphicsSettings(isSoftwareGl, maxTextureSize);
    commitDraft({ ...draft, graphics: detected }, true);
  };

  const renderSlider = (
    label: string,
    value: number,
    onChange: (val: number) => void,
    min: number,
    max: number,
    step: number,
    suffix = '',
  ) => (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5 border-b border-white/[0.06]">
      <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">{label}</span>
      <div className="flex items-center gap-3 w-full sm:w-[320px]">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          className="rust-range flex-1 cursor-pointer"
        />
        <div className="flex items-center gap-1 shrink-0">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={value}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (!Number.isNaN(n)) onChange(Math.max(min, Math.min(max, n)));
            }}
            className="w-16 px-2 py-1 bg-[#0b0d10] border border-zinc-700/80 text-right font-mono-num text-xs font-semibold text-zinc-100 focus:outline-none focus:border-[#cd412b]"
          />
          {suffix && <span className="text-[11px] font-mono-num text-zinc-400 w-5">{suffix}</span>}
        </div>
      </div>
    </div>
  );

  const renderToggle = (label: string, checked: boolean, onChange: (val: boolean) => void) => (
    <div className="flex items-center justify-between gap-3 py-2.5 border-b border-white/[0.06]">
      <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">{label}</span>
      <div className="flex items-center gap-1 bg-[#0b0d10] p-0.5 border border-white/10 shrink-0">
        <button
          type="button"
          onClick={() => onChange(false)}
          className={`px-3 py-1 text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
            !checked ? 'bg-[#35231e] text-white' : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          {lang === 'ru' ? 'ВЫКЛ' : 'OFF'}
        </button>
        <button
          type="button"
          onClick={() => onChange(true)}
          className={`px-3 py-1 text-[11px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
            checked ? 'bg-[#cd412b] text-white' : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          {lang === 'ru' ? 'ВКЛ' : 'ON'}
        </button>
      </div>
    </div>
  );

  const renderSelect = <T extends string | number>(
    label: string,
    value: T,
    options: { value: T; label: string }[],
    onChange: (val: T) => void,
  ) => (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5 border-b border-white/[0.06]">
      <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">{label}</span>
      <div className="flex flex-wrap items-center gap-1 shrink-0">
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              onClick={() => onChange(opt.value)}
              className={`px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide border transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#cd412b] border-[#e45c46] text-white'
                  : 'bg-[#0b0d10] border-white/10 text-zinc-400 hover:text-zinc-100 hover:border-white/25'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );

  const tabs: { id: SettingsTab; labelRu: string; labelEn: string; icon: React.ReactNode }[] = [
    { id: 'graphics', labelRu: 'ГРАФИКА', labelEn: 'GRAPHICS', icon: <Monitor className="w-4 h-4" /> },
    { id: 'interface', labelRu: 'ИНТЕРФЕЙС', labelEn: 'INTERFACE', icon: <LayoutGrid className="w-4 h-4" /> },
    { id: 'audio', labelRu: 'АУДИО', labelEn: 'AUDIO', icon: <Volume2 className="w-4 h-4" /> },
    { id: 'controls', labelRu: 'УПРАВЛЕНИЕ', labelEn: 'CONTROLS', icon: <Keyboard className="w-4 h-4" /> },
    { id: 'screen', labelRu: 'ЭКРАН', labelEn: 'SCREEN', icon: <Tv className="w-4 h-4" /> },
    { id: 'effects', labelRu: 'ЭФФЕКТЫ', labelEn: 'EFFECTS', icon: <Sparkles className="w-4 h-4" /> },
  ];

  const innerContent = (
    <div
      className={
        embedded
          ? 'flex-1 min-h-0 flex flex-col bg-[#141619]/92 border border-white/10 shadow-2xl overflow-hidden'
          : 'w-full max-w-5xl bg-[#141619]/96 border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]'
      }
    >
      {/* Top Header */}
      <div className="px-5 py-3 border-b border-white/10 bg-[#1a1c20]/90 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="font-display text-base sm:text-lg font-bold tracking-wider uppercase text-[#efebe3]">
            {lang === 'ru' ? 'НАСТРОЙКИ' : 'OPTIONS'}
          </h2>
          {appliedBanner && (
            <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Применено' : 'Applied'}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {onExitToMenu && (
            <button
              type="button"
              onClick={onExitToMenu}
              className="px-3 py-1.5 bg-[#8f2d1c] hover:bg-[#b83a14] text-xs font-bold uppercase tracking-wider text-white cursor-pointer"
            >
              {lang === 'ru' ? 'В меню' : 'Disconnect'}
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 bg-[#23262c] hover:bg-[#2f333b] border border-white/10 text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Закрыть' : 'Close'}
            </button>
          )}
        </div>
      </div>

      {/* Rust 2-Column Body: Crimson-Brown Left Tab Rail + Detailed Right Panel */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* Left Rust Category Rail */}
        <div className="w-full md:w-52 shrink-0 bg-[#1b1412]/92 border-b md:border-b-0 md:border-r border-white/10 p-2.5 flex md:flex-col gap-1 overflow-x-auto">
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3.5 py-2.5 text-left font-display font-bold text-xs sm:text-[13px] tracking-wider uppercase flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#b83a14] text-white shadow'
                    : 'bg-[#2a1d19]/55 text-[#c7b9b2] hover:text-white hover:bg-[#3a2620]/80'
                }`}
              >
                {t.icon}
                <span>{lang === 'ru' ? t.labelRu : t.labelEn}</span>
              </button>
            );
          })}
        </div>

        {/* Right Controls Area */}
        <div className="flex-1 min-w-0 p-5 overflow-y-auto space-y-5 bg-[#121418]/85">
          {tab === 'graphics' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                <span className="font-display text-sm font-bold uppercase tracking-wider text-zinc-300">
                  {lang === 'ru' ? 'Профиль качества графики' : 'Graphics Quality Preset'}
                </span>
                <button
                  type="button"
                  onClick={runAutoDetect}
                  className="px-3 py-1.5 bg-[#202730] hover:bg-[#2a3340] border border-sky-500/40 text-xs font-bold uppercase tracking-wide text-sky-200 flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" />
                  {lang === 'ru' ? 'Автоопределение' : 'Auto-Detect'}
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['low', lang === 'ru' ? 'Низкое' : 'Low'],
                    ['medium', lang === 'ru' ? 'Среднее' : 'Medium'],
                    ['high', lang === 'ru' ? 'Высокое' : 'High'],
                    ['ultra', lang === 'ru' ? 'Ультра' : 'Ultra'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPreset(key)}
                    className={`py-2.5 border text-xs font-display font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      draft.graphics.preset === key
                        ? 'border-[#cd412b] bg-[#cd412b] text-white'
                        : 'border-white/10 bg-[#0d0f12] text-zinc-300 hover:border-white/25'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="pt-1">
                {renderSlider(
                  lang === 'ru' ? 'Дальность прорисовки' : 'Draw Distance',
                  draft.graphics.drawDistance,
                  (v) => updateGraphic('drawDistance', v),
                  180,
                  720,
                  20,
                  'м',
                )}
                {renderSlider(
                  lang === 'ru' ? 'Дальность теней' : 'Shadow Distance',
                  draft.graphics.shadowDistance,
                  (v) => updateGraphic('shadowDistance', v),
                  70,
                  240,
                  5,
                  'м',
                )}
                {renderSelect<ShadowQuality>(
                  lang === 'ru' ? 'Качество теней' : 'Shadow Quality',
                  draft.graphics.shadowQuality,
                  [
                    { value: 'off', label: lang === 'ru' ? 'Выкл' : 'Off' },
                    { value: 'low', label: lang === 'ru' ? 'Низк' : 'Low' },
                    { value: 'medium', label: lang === 'ru' ? 'Сред' : 'Med' },
                    { value: 'high', label: lang === 'ru' ? 'Выс' : 'High' },
                  ],
                  (v) => updateGraphic('shadowQuality', v),
                )}
                {renderSelect<TextureQuality>(
                  lang === 'ru' ? 'Качество текстур' : 'Texture Quality',
                  draft.graphics.textureQuality,
                  [
                    { value: 'low', label: '128px' },
                    { value: 'medium', label: '256px' },
                    { value: 'high', label: '512px' },
                  ],
                  (v) => updateGraphic('textureQuality', v),
                )}
                {renderSelect<LightingQuality>(
                  lang === 'ru' ? 'Качество освещения' : 'Lighting Quality',
                  draft.graphics.lightingQuality,
                  [
                    { value: 'low', label: lang === 'ru' ? 'Низкое' : 'Low' },
                    { value: 'medium', label: lang === 'ru' ? 'Среднее' : 'Medium' },
                    { value: 'high', label: lang === 'ru' ? 'Высокое' : 'High' },
                  ],
                  (v) => updateGraphic('lightingQuality', v),
                )}
                {renderSelect<VegetationQuality>(
                  lang === 'ru' ? 'Детализация растительности' : 'Vegetation Detail',
                  draft.graphics.vegetationQuality,
                  [
                    { value: 'off', label: lang === 'ru' ? 'Выкл' : 'Off' },
                    { value: 'low', label: lang === 'ru' ? 'Низк' : 'Low' },
                    { value: 'medium', label: lang === 'ru' ? 'Сред' : 'Med' },
                    { value: 'high', label: lang === 'ru' ? 'Выс' : 'High' },
                  ],
                  (v) => updateGraphic('vegetationQuality', v),
                )}
                {renderSelect<WaterQuality>(
                  lang === 'ru' ? 'Качество воды' : 'Water Quality',
                  draft.graphics.waterQuality,
                  [
                    { value: 'low', label: lang === 'ru' ? 'Низкое' : 'Low' },
                    { value: 'medium', label: lang === 'ru' ? 'Среднее' : 'Medium' },
                    { value: 'high', label: lang === 'ru' ? 'Высокое' : 'High' },
                  ],
                  (v) => updateGraphic('waterQuality', v),
                )}
                {renderSelect<ShaderQuality>(
                  lang === 'ru' ? 'Качество шейдеров' : 'Shader Level',
                  draft.graphics.shaderQuality,
                  [
                    { value: 'low', label: lang === 'ru' ? 'Низкое' : 'Low' },
                    { value: 'medium', label: lang === 'ru' ? 'Среднее' : 'Medium' },
                    { value: 'high', label: lang === 'ru' ? 'Высокое' : 'High' },
                  ],
                  (v) => updateGraphic('shaderQuality', v),
                )}
                {renderSelect<GraphicsSettings['anisotropicFiltering']>(
                  lang === 'ru' ? 'Анизотропная фильтрация' : 'Anisotropic Filtering',
                  draft.graphics.anisotropicFiltering,
                  [
                    { value: 1, label: '1x' },
                    { value: 2, label: '2x' },
                    { value: 4, label: '4x' },
                    { value: 8, label: '8x' },
                    { value: 16, label: '16x' },
                  ],
                  (v) => updateGraphic('anisotropicFiltering', v),
                )}
              </div>
            </div>
          )}

          {tab === 'interface' && (
            <div className="space-y-4">
              <div>
                {renderSlider(
                  lang === 'ru' ? 'Размер интерфейса (HUD Scale)' : 'HUD Scale',
                  Number(draft.interfaceSettings.hudScale.toFixed(2)),
                  (v) => commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, hudScale: v } }),
                  0.75,
                  1.25,
                  0.05,
                  'x',
                )}
                {renderSlider(
                  lang === 'ru' ? 'Прозрачность HUD' : 'HUD Opacity',
                  Math.round(draft.interfaceSettings.hudOpacity * 100),
                  (v) => commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, hudOpacity: v / 100 } }),
                  35,
                  100,
                  5,
                  '%',
                )}
                {renderSlider(
                  lang === 'ru' ? 'Прозрачность чата' : 'Chat Opacity',
                  Math.round(draft.interfaceSettings.chatOpacity * 100),
                  (v) =>
                    commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, chatOpacity: v / 100 } }),
                  25,
                  100,
                  5,
                  '%',
                )}
                {renderToggle(lang === 'ru' ? 'Показывать компас' : 'Show Compass', draft.interfaceSettings.showCompass, (v) =>
                  commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, showCompass: v } }),
                )}
                {renderToggle(lang === 'ru' ? 'Показывать координаты' : 'Show Coordinates', draft.interfaceSettings.showCoords, (v) =>
                  commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, showCoords: v } }),
                )}
                {renderToggle(lang === 'ru' ? 'Индикаторы здоровья / еды' : 'Show Vitals', draft.interfaceSettings.showVitals, (v) =>
                  commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, showVitals: v } }),
                )}
                {renderToggle(lang === 'ru' ? 'Показывать быструю панель' : 'Show Hotbar', draft.interfaceSettings.showHotbar, (v) =>
                  commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, showHotbar: v } }),
                )}
                {renderToggle(lang === 'ru' ? 'Показывать чат' : 'Show Chat', draft.interfaceSettings.showChat, (v) =>
                  commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, showChat: v } }),
                )}
                {renderToggle(lang === 'ru' ? 'Подсказки клавиш' : 'Show Key Hints', draft.interfaceSettings.showKeyHints, (v) =>
                  commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, showKeyHints: v } }),
                )}
                {renderToggle(lang === 'ru' ? 'Счётчик FPS' : 'Show FPS Counter', draft.interfaceSettings.showFps, (v) =>
                  commitDraft({ ...draft, interfaceSettings: { ...draft.interfaceSettings, showFps: v } }),
                )}
              </div>

              {/* Crosshair Customizer inside Interface */}
              <div className="pt-3 border-t border-white/10 space-y-3">
                <div className="font-display text-xs font-bold uppercase tracking-wider text-zinc-300">
                  {lang === 'ru' ? 'Настройка прицела' : 'Crosshair Configuration'}
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <div className="relative h-36 border border-white/10 overflow-hidden flex items-center justify-center bg-gradient-to-b from-slate-800 via-stone-900 to-zinc-950">
                      <CrosshairGraphic settings={draft.crosshair} />
                      {!draft.crosshair.enabled && (
                        <span className="text-xs text-zinc-300 bg-black/70 px-2.5 py-1">
                          {lang === 'ru' ? 'Прицел выкл.' : 'Crosshair off'}
                        </span>
                      )}
                    </div>
                    {renderToggle(lang === 'ru' ? 'Прицел' : 'Enabled', draft.crosshair.enabled, (v) =>
                      commitDraft({ ...draft, crosshair: { ...draft.crosshair, enabled: v } }),
                    )}
                  </div>

                  <div className="lg:col-span-2 space-y-2">
                    {renderSelect<CrosshairShape>(
                      lang === 'ru' ? 'Форма' : 'Shape',
                      draft.crosshair.shape,
                      [
                        { value: 'cross_dot', label: lang === 'ru' ? 'Крест+Точка' : 'Cross+Dot' },
                        { value: 'cross', label: lang === 'ru' ? 'Крест' : 'Cross' },
                        { value: 'dot', label: lang === 'ru' ? 'Точка' : 'Dot' },
                        { value: 'circle', label: lang === 'ru' ? 'Круг' : 'Circle' },
                      ],
                      (shape) => commitDraft({ ...draft, crosshair: { ...draft.crosshair, shape } }),
                    )}
                    <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                      <span className="text-xs font-bold uppercase tracking-wider text-zinc-200">
                        {lang === 'ru' ? 'Цвет прицела' : 'Color'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {CROSSHAIR_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() => commitDraft({ ...draft, crosshair: { ...draft.crosshair, color: hex } })}
                            style={{ backgroundColor: hex }}
                            className={`w-5 h-5 border-2 cursor-pointer ${
                              draft.crosshair.color.toLowerCase() === hex ? 'border-white scale-110' : 'border-zinc-700'
                            }`}
                          />
                        ))}
                        <input
                          type="color"
                          value={draft.crosshair.color}
                          onChange={(e) =>
                            commitDraft({ ...draft, crosshair: { ...draft.crosshair, color: e.target.value } })
                          }
                          className="w-7 h-5 bg-transparent border border-zinc-700 cursor-pointer"
                        />
                      </div>
                    </div>
                    {renderSlider(
                      lang === 'ru' ? 'Размер' : 'Size',
                      draft.crosshair.size,
                      (v) => commitDraft({ ...draft, crosshair: { ...draft.crosshair, size: v } }),
                      4,
                      28,
                      1,
                      'px',
                    )}
                    {renderSlider(
                      lang === 'ru' ? 'Зазор' : 'Gap',
                      draft.crosshair.gap,
                      (v) => commitDraft({ ...draft, crosshair: { ...draft.crosshair, gap: v } }),
                      0,
                      18,
                      1,
                      'px',
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {tab === 'audio' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between p-3 bg-[#0d0f12] border border-white/10">
                <span className="text-xs text-zinc-300">
                  {lang === 'ru'
                    ? 'Пространственная HRTF-акустика мира, погоды и атмосферного меню.'
                    : 'Spatial 3D HRTF audio engine with weather, indoor dampening, and ambient music.'}
                </span>
                <button
                  type="button"
                  onClick={() => commitDraft({ ...draft, audio: { ...draft.audio, muted: !draft.audio.muted } })}
                  className={`px-3 py-1.5 text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shrink-0 ${
                    draft.audio.muted ? 'bg-[#cd412b] text-white' : 'bg-[#23262c] text-zinc-200 hover:bg-[#2f333b]'
                  }`}
                >
                  {draft.audio.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  {draft.audio.muted
                    ? lang === 'ru'
                      ? 'Выключен'
                      : 'Muted'
                    : lang === 'ru'
                      ? 'Включён'
                      : 'Active'}
                </button>
              </div>

              {renderSlider(
                lang === 'ru' ? 'Общая громкость' : 'Master Volume',
                Math.round(draft.audio.master * 100),
                (v) => commitDraft({ ...draft, audio: { ...draft.audio, master: v / 100 } }),
                0,
                100,
                1,
                '%',
              )}
              {renderSlider(
                lang === 'ru' ? 'Громкость музыки' : 'Music Volume',
                Math.round((draft.audio.music ?? 0.55) * 100),
                (v) => commitDraft({ ...draft, audio: { ...draft.audio, music: v / 100 } }),
                0,
                100,
                1,
                '%',
              )}
              {renderSlider(
                lang === 'ru' ? 'Громкость звуковых эффектов' : 'Game Sounds',
                Math.round((draft.audio.effects ?? 0.85) * 100),
                (v) => commitDraft({ ...draft, audio: { ...draft.audio, effects: v / 100 } }),
                0,
                100,
                1,
                '%',
              )}
              {renderSlider(
                lang === 'ru' ? 'Громкость окружения' : 'Ambient Volume',
                Math.round(draft.audio.ambient * 100),
                (v) => commitDraft({ ...draft, audio: { ...draft.audio, ambient: v / 100 } }),
                0,
                100,
                1,
                '%',
              )}
              {renderSlider(
                lang === 'ru' ? 'Оружие и добыча' : 'Weapons & Harvest',
                Math.round(draft.audio.weapons * 100),
                (v) => commitDraft({ ...draft, audio: { ...draft.audio, weapons: v / 100 } }),
                0,
                100,
                1,
                '%',
              )}
              {renderSlider(
                lang === 'ru' ? 'Шаги и вода' : 'Footsteps & Water',
                Math.round(draft.audio.footsteps * 100),
                (v) => commitDraft({ ...draft, audio: { ...draft.audio, footsteps: v / 100 } }),
                0,
                100,
                1,
                '%',
              )}
              {renderSlider(
                lang === 'ru' ? 'Громкость интерфейса' : 'UI & Doors',
                Math.round(draft.audio.ui * 100),
                (v) => commitDraft({ ...draft, audio: { ...draft.audio, ui: v / 100 } }),
                0,
                100,
                1,
                '%',
              )}
              {renderSlider(
                lang === 'ru' ? 'Голосовой чат' : 'Voice Chat',
                Math.round((draft.audio.voice ?? 0.85) * 100),
                (v) => commitDraft({ ...draft, audio: { ...draft.audio, voice: v / 100 } }),
                0,
                100,
                1,
                '%',
              )}

              {renderToggle(lang === 'ru' ? 'Музыка в меню' : 'Menu Music', draft.audio.musicEnabled, (v) =>
                commitDraft({ ...draft, audio: { ...draft.audio, musicEnabled: v } }),
              )}
              {renderToggle(lang === 'ru' ? 'Звуки окружения' : 'World Ambient', draft.audio.ambientEnabled, (v) =>
                commitDraft({ ...draft, audio: { ...draft.audio, ambientEnabled: v } }),
              )}
              {renderToggle(lang === 'ru' ? 'Эффекты и стрельба' : 'Combat & SFX', draft.audio.effectsEnabled, (v) =>
                commitDraft({ ...draft, audio: { ...draft.audio, effectsEnabled: v } }),
              )}
            </div>
          )}

          {tab === 'controls' && (
            <div className="space-y-4">
              <div>
                {renderSlider(
                  lang === 'ru' ? 'Чувствительность мыши' : 'Mouse Sensitivity',
                  Number(draft.sensitivity.mouseSensitivity.toFixed(2)),
                  (v) => commitDraft({ ...draft, sensitivity: { ...draft.sensitivity, mouseSensitivity: v } }),
                  0.1,
                  3.0,
                  0.05,
                )}
                {renderSlider(
                  lang === 'ru' ? 'Чувствительность в прицеле (ADS)' : 'ADS Sensitivity',
                  Number(draft.sensitivity.adsSensitivity.toFixed(2)),
                  (v) => commitDraft({ ...draft, sensitivity: { ...draft.sensitivity, adsSensitivity: v } }),
                  0.1,
                  3.0,
                  0.05,
                )}
                {renderSlider(
                  lang === 'ru' ? 'Чувствительность оптики' : 'Scope Sensitivity',
                  Number(draft.sensitivity.scopeSensitivity.toFixed(2)),
                  (v) => commitDraft({ ...draft, sensitivity: { ...draft.sensitivity, scopeSensitivity: v } }),
                  0.1,
                  2.0,
                  0.05,
                  'x',
                )}
                {renderToggle(lang === 'ru' ? 'Инверсия мыши (ось Y)' : 'Invert Y Axis', draft.sensitivity.invertY, (v) =>
                  commitDraft({ ...draft, sensitivity: { ...draft.sensitivity, invertY: v } }),
                )}
              </div>

              <div className="pt-2 space-y-2">
                <div className="font-display text-xs font-bold uppercase tracking-wider text-zinc-400">
                  {lang === 'ru'
                    ? 'Нажмите на кнопку справа для переназначения клавиши'
                    : 'Click any binding to assign a new key'}
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-1.5">
                  {CONTROL_LABELS.map((item) => {
                    const isCap = capturingAction === item.action;
                    return (
                      <div
                        key={item.action}
                        className="flex items-center justify-between px-3 py-2 border border-white/10 bg-[#0d0f12]"
                      >
                        <div className="min-w-0 pr-2">
                          <div className="text-xs font-semibold text-zinc-200 truncate">
                            {lang === 'ru' ? item.labelRu : item.labelEn}
                          </div>
                          {item.hintRu && lang === 'ru' && (
                            <div className="text-[10px] text-zinc-500 truncate">{item.hintRu}</div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setCapturingAction(item.action)}
                          className={`min-w-20 px-2.5 py-1 text-xs font-mono-num font-bold border transition-colors cursor-pointer shrink-0 ${
                            isCap
                              ? 'border-[#e45c46] bg-[#cd412b] text-white'
                              : 'border-white/15 bg-[#191c22] text-amber-300 hover:border-[#cd412b]'
                          }`}
                        >
                          {isCap ? '...' : formatKeyCode(draft.controls[item.action])}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {tab === 'screen' && (
            <div className="space-y-2">
              {renderSelect<DisplayMode>(
                lang === 'ru' ? 'Режим экрана' : 'Display Mode',
                draft.graphics.displayMode,
                [
                  { value: 'windowed', label: lang === 'ru' ? 'Оконный' : 'Windowed' },
                  { value: 'borderless', label: lang === 'ru' ? 'Без рамки' : 'Borderless' },
                  { value: 'fullscreen', label: lang === 'ru' ? 'Полноэкранный' : 'Fullscreen' },
                ],
                (v) => updateGraphic('displayMode', v),
              )}
              {renderSlider(
                lang === 'ru' ? 'Поле зрения (FOV)' : 'Field of View',
                draft.sensitivity.fov,
                (v) => commitDraft({ ...draft, sensitivity: { ...draft.sensitivity, fov: v } }),
                60,
                110,
                1,
                '°',
              )}
              {renderSlider(
                lang === 'ru' ? 'Яркость и экспозиция' : 'Brightness',
                Math.round(draft.graphics.brightness * 100),
                (v) => updateGraphic('brightness', v / 100),
                60,
                150,
                2,
                '%',
              )}
              {renderSlider(
                lang === 'ru' ? 'Масштаб рендера' : 'Render Scale',
                Math.round(draft.graphics.resolutionScale * 100),
                (v) => updateGraphic('resolutionScale', v / 100),
                50,
                150,
                5,
                '%',
              )}
              {renderToggle('VSync', draft.graphics.vsync, (v) => updateGraphic('vsync', v))}
              {renderSelect<GraphicsSettings['fpsCap']>(
                lang === 'ru' ? 'Ограничение FPS' : 'FPS Limit',
                draft.graphics.fpsCap,
                [
                  { value: 30, label: '30' },
                  { value: 60, label: '60' },
                  { value: 120, label: '120' },
                  { value: 144, label: '144' },
                  { value: 0, label: lang === 'ru' ? 'Без лимита' : 'Unlimited' },
                ],
                (v) => updateGraphic('fpsCap', v),
              )}
              {renderToggle(
                lang === 'ru' ? 'Статистика производительности' : 'Performance Telemetry',
                draft.graphics.showStats,
                (v) => updateGraphic('showStats', v),
              )}
            </div>
          )}

          {tab === 'effects' && (
            <div className="space-y-2">
              {renderSelect<EffectsQuality>(
                lang === 'ru' ? 'Уровень эффектов' : 'Effects Quality',
                draft.graphics.effectsQuality,
                [
                  { value: 'low', label: lang === 'ru' ? 'Низкий' : 'Low' },
                  { value: 'medium', label: lang === 'ru' ? 'Средний' : 'Medium' },
                  { value: 'high', label: lang === 'ru' ? 'Высокий' : 'High' },
                ],
                (v) => updateGraphic('effectsQuality', v),
              )}
              {renderSelect<AntiAliasingMode>(
                lang === 'ru' ? 'Сглаживание (AA)' : 'Anti-Aliasing',
                draft.graphics.antiAliasing,
                [
                  { value: 'off', label: lang === 'ru' ? 'Выкл' : 'Off' },
                  { value: 'fxaa', label: 'FXAA' },
                  { value: 'msaa', label: 'MSAA' },
                ],
                (v) => updateGraphic('antiAliasing', v),
              )}
              {renderToggle(
                lang === 'ru' ? 'Постобработка (Bloom / HDR)' : 'Post-Processing',
                draft.graphics.postProcessing,
                (v) => updateGraphic('postProcessing', v),
              )}
              {renderToggle('Ambient Occlusion (SSAO)', draft.graphics.ambientOcclusion, (v) =>
                updateGraphic('ambientOcclusion', v),
              )}
              {renderToggle(
                lang === 'ru' ? 'Частицы выстрелов и добычи' : 'Particles & Sparks',
                draft.graphics.particlesEnabled,
                (v) => updateGraphic('particlesEnabled', v),
              )}
              {renderToggle(
                lang === 'ru' ? 'Погода, молнии и птицы' : 'Environment Effects',
                draft.graphics.envEffectsEnabled,
                (v) => updateGraphic('envEffectsEnabled', v),
              )}
              {renderToggle(
                lang === 'ru' ? 'Динамическая камера и отдача' : 'Dynamic Camera Effects',
                draft.graphics.dynamicEffects,
                (v) => updateGraphic('dynamicEffects', v),
              )}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="px-5 py-3 border-t border-white/10 bg-[#1a1c20]/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={resetCurrentTab}
            className="px-3 py-1.5 bg-[#23262c] hover:bg-[#2e323a] border border-white/10 text-xs font-bold uppercase tracking-wider text-zinc-200 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> {lang === 'ru' ? 'Сбросить вкладку' : 'Reset Tab'}
          </button>
          <button
            type="button"
            onClick={resetAllDefaults}
            className="px-3 py-1.5 bg-[#15171b] hover:bg-[#23262c] border border-white/10 text-xs font-bold uppercase tracking-wider text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            {lang === 'ru' ? 'Сбросить по умолчанию' : 'Reset Defaults'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => commitDraft(draft, true)}
            className="px-4 py-1.5 bg-[#cd412b] hover:bg-[#df4d36] text-xs font-display font-bold uppercase tracking-wider text-white cursor-pointer"
          >
            {lang === 'ru' ? 'Применить' : 'Apply'}
          </button>
          {onClose && !embedded && (
            <button
              type="button"
              onClick={() => {
                commitDraft(draft, true);
                onClose();
              }}
              className="px-4 py-1.5 bg-[#4d7c2b] hover:bg-[#5e9635] text-xs font-display font-bold uppercase tracking-wider text-white cursor-pointer"
            >
              OK
            </button>
          )}
        </div>
      </div>
    </div>
  );

  if (embedded) return innerContent;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      {innerContent}
    </div>
  );
};
