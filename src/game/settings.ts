export interface AudioSettings {
  master: number;
  music: number;
  effects: number;
  ambient: number;
  footsteps: number;
  weapons: number;
  ui: number;
  voice: number;
  musicEnabled: boolean;
  ambientEnabled: boolean;
  effectsEnabled: boolean;
  muted: boolean;
}

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra' | 'custom';
export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';
export type TextureQuality = 'low' | 'medium' | 'high';
export type LightingQuality = 'low' | 'medium' | 'high';
export type VegetationQuality = 'off' | 'low' | 'medium' | 'high';
export type EffectsQuality = 'low' | 'medium' | 'high';
export type AntiAliasingMode = 'off' | 'fxaa' | 'msaa';
export type WaterQuality = 'low' | 'medium' | 'high';
export type ShaderQuality = 'low' | 'medium' | 'high';
export type DisplayMode = 'windowed' | 'borderless' | 'fullscreen';

export interface GraphicsSettings {
  preset: GraphicsPreset;
  resolutionScale: number; // 0.5 .. 1.5
  fullscreen: boolean;
  displayMode: DisplayMode;
  brightness: number; // 0.6 .. 1.5 (maps to renderer exposure)
  drawDistance: number; // 180 .. 720m
  shadowDistance: number; // 70 .. 240m
  textureQuality: TextureQuality;
  shadowQuality: ShadowQuality;
  lightingQuality: LightingQuality;
  vegetationQuality: VegetationQuality;
  waterQuality: WaterQuality;
  shaderQuality: ShaderQuality;
  anisotropicFiltering: 1 | 2 | 4 | 8 | 16;
  effectsQuality: EffectsQuality;
  particlesEnabled: boolean;
  envEffectsEnabled: boolean;
  dynamicEffects: boolean;
  ambientOcclusion: boolean;
  antiAliasing: AntiAliasingMode;
  postProcessing: boolean;
  vsync: boolean;
  fpsCap: 0 | 30 | 60 | 120 | 144;
  showStats: boolean;
}

export type ControlAction =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'jump'
  | 'sprint'
  | 'crouch'
  | 'freelook'
  | 'interact'
  | 'reload'
  | 'inventory'
  | 'craft'
  | 'map'
  | 'social'
  | 'chat'
  | 'rotateBuild'
  | 'hammerMode';

export type ControlsSettings = Record<ControlAction, string>;

export interface SensitivitySettings {
  mouseSensitivity: number; // 0.1 .. 3.0
  adsSensitivity: number; // 0.1 .. 3.0
  adsMultiplier: number; // 0.2 .. 1.5
  scopeSensitivity: number; // 0.1 .. 2.0
  invertY: boolean;
  fov: number; // 60 .. 110
}

export type CrosshairShape = 'cross' | 'dot' | 'circle' | 'cross_dot';

export interface CrosshairSettings {
  enabled: boolean;
  shape: CrosshairShape;
  color: string;
  size: number; // 4 .. 28 px
  thickness: number; // 1 .. 6 px
  opacity: number; // 0.1 .. 1.0
  gap: number; // 0 .. 18 px
  outline: boolean;
  centerDot: boolean;
  centerDotSize: number; // 1 .. 6 px
}

export interface InterfaceSettings {
  hudScale: number; // 0.75 .. 1.25
  hudOpacity: number; // 0.35 .. 1.0
  showCompass: boolean;
  showCoords: boolean;
  showVitals: boolean;
  showMinimap: boolean;
  showHotbar: boolean;
  showKeyHints: boolean;
  showChat: boolean;
  chatOpacity: number; // 0.25 .. 1.0
  showFps: boolean;
}

const AUDIO_KEY = 'ironfall_audio_settings_v1';
const GRAPHICS_KEY = 'ironfall_graphics_settings_v2';
const CONTROLS_KEY = 'ironfall_controls_settings_v1';
const SENSITIVITY_KEY = 'ironfall_sensitivity_settings_v1';
const CROSSHAIR_KEY = 'ironfall_crosshair_settings_v1';
const INTERFACE_KEY = 'ironfall_interface_settings_v1';

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  master: 0.72,
  music: 0.55,
  effects: 0.85,
  ambient: 0.65,
  footsteps: 0.85,
  weapons: 0.9,
  ui: 0.8,
  voice: 0.85,
  musicEnabled: true,
  ambientEnabled: true,
  effectsEnabled: true,
  muted: false,
};

export const GRAPHICS_PRESETS: Record<
  Exclude<GraphicsPreset, 'custom'>,
  Omit<GraphicsSettings, 'showStats' | 'fullscreen' | 'displayMode' | 'brightness'>
> = {
  low: {
    preset: 'low',
    resolutionScale: 0.75,
    drawDistance: 220,
    shadowDistance: 80,
    textureQuality: 'low',
    shadowQuality: 'off',
    lightingQuality: 'low',
    vegetationQuality: 'off',
    waterQuality: 'low',
    shaderQuality: 'low',
    anisotropicFiltering: 1,
    effectsQuality: 'low',
    particlesEnabled: false,
    envEffectsEnabled: false,
    dynamicEffects: false,
    ambientOcclusion: false,
    antiAliasing: 'off',
    postProcessing: false,
    vsync: true,
    fpsCap: 60,
  },
  medium: {
    preset: 'medium',
    resolutionScale: 0.9,
    drawDistance: 340,
    shadowDistance: 115,
    textureQuality: 'medium',
    shadowQuality: 'low',
    lightingQuality: 'medium',
    vegetationQuality: 'low',
    waterQuality: 'medium',
    shaderQuality: 'medium',
    anisotropicFiltering: 4,
    effectsQuality: 'medium',
    particlesEnabled: true,
    envEffectsEnabled: true,
    dynamicEffects: true,
    ambientOcclusion: false,
    antiAliasing: 'fxaa',
    postProcessing: true,
    vsync: true,
    fpsCap: 60,
  },
  high: {
    preset: 'high',
    resolutionScale: 1.0,
    drawDistance: 460,
    shadowDistance: 145,
    textureQuality: 'high',
    shadowQuality: 'medium',
    lightingQuality: 'high',
    vegetationQuality: 'medium',
    waterQuality: 'high',
    shaderQuality: 'high',
    anisotropicFiltering: 8,
    effectsQuality: 'high',
    particlesEnabled: true,
    envEffectsEnabled: true,
    dynamicEffects: true,
    ambientOcclusion: true,
    antiAliasing: 'fxaa',
    postProcessing: true,
    vsync: true,
    fpsCap: 60,
  },
  ultra: {
    preset: 'ultra',
    resolutionScale: 1.25,
    drawDistance: 680,
    shadowDistance: 200,
    textureQuality: 'high',
    shadowQuality: 'high',
    lightingQuality: 'high',
    vegetationQuality: 'high',
    waterQuality: 'high',
    shaderQuality: 'high',
    anisotropicFiltering: 16,
    effectsQuality: 'high',
    particlesEnabled: true,
    envEffectsEnabled: true,
    dynamicEffects: true,
    ambientOcclusion: true,
    antiAliasing: 'msaa',
    postProcessing: true,
    vsync: false,
    fpsCap: 144,
  },
};

export const DEFAULT_GRAPHICS_SETTINGS: GraphicsSettings = {
  ...GRAPHICS_PRESETS.high,
  fullscreen: false,
  displayMode: 'windowed',
  brightness: 1.08,
  showStats: false,
};

export const DEFAULT_CONTROLS_SETTINGS: ControlsSettings = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  freelook: 'AltLeft',
  interact: 'KeyE',
  reload: 'KeyR',
  inventory: 'Tab',
  craft: 'KeyB',
  map: 'KeyM',
  social: 'KeyP',
  chat: 'KeyT',
  rotateBuild: 'KeyQ',
  hammerMode: 'KeyX',
};

export const DEFAULT_SENSITIVITY_SETTINGS: SensitivitySettings = {
  mouseSensitivity: 1.0,
  adsSensitivity: 0.85,
  adsMultiplier: 0.72,
  scopeSensitivity: 0.55,
  invertY: false,
  fov: 78,
};

export const DEFAULT_CROSSHAIR_SETTINGS: CrosshairSettings = {
  enabled: true,
  shape: 'cross_dot',
  color: '#34d399',
  size: 10,
  thickness: 2,
  opacity: 0.9,
  gap: 4,
  outline: true,
  centerDot: true,
  centerDotSize: 2,
};

export const DEFAULT_INTERFACE_SETTINGS: InterfaceSettings = {
  hudScale: 1.0,
  hudOpacity: 0.94,
  showCompass: true,
  showCoords: true,
  showVitals: true,
  showMinimap: true,
  showHotbar: true,
  showKeyHints: true,
  showChat: true,
  chatOpacity: 0.84,
  showFps: false,
};

export function autoDetectGraphicsSettings(isSoftwareGl = false, maxTexSize = 4096): GraphicsSettings {
  if (isSoftwareGl) {
    return {
      ...GRAPHICS_PRESETS.low,
      resolutionScale: 0.85,
      drawDistance: 280,
      textureQuality: 'medium',
      vegetationQuality: 'off',
      postProcessing: false,
      ambientOcclusion: false,
      antiAliasing: 'off',
      fullscreen: false,
      displayMode: 'windowed',
      brightness: 1.08,
      showStats: false,
    };
  }
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  const mem = typeof navigator !== 'undefined' ? ((navigator as unknown as { deviceMemory?: number }).deviceMemory || 8) : 8;
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  if (cores >= 10 && mem >= 8 && maxTexSize >= 8192) {
    return {
      ...GRAPHICS_PRESETS.ultra,
      resolutionScale: dpr > 1.5 ? 1.0 : 1.15,
      fullscreen: false,
      displayMode: 'windowed',
      brightness: 1.08,
      showStats: false,
    };
  }
  if (cores >= 6 && mem >= 4 && maxTexSize >= 4096) {
    return {
      ...GRAPHICS_PRESETS.high,
      resolutionScale: 1.0,
      fullscreen: false,
      displayMode: 'windowed',
      brightness: 1.08,
      showStats: false,
    };
  }
  if (cores >= 4) {
    return {
      ...GRAPHICS_PRESETS.medium,
      fullscreen: false,
      displayMode: 'windowed',
      brightness: 1.08,
      showStats: false,
    };
  }
  return {
    ...GRAPHICS_PRESETS.low,
    fullscreen: false,
    displayMode: 'windowed',
    brightness: 1.08,
    showStats: false,
  };
}

export function loadAudioSettings(): AudioSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_AUDIO_SETTINGS };
  try {
    const raw = localStorage.getItem(AUDIO_KEY);
    if (!raw) return { ...DEFAULT_AUDIO_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      master: clamp(parsed.master, 0, 1, DEFAULT_AUDIO_SETTINGS.master),
      music: clamp(parsed.music, 0, 1, DEFAULT_AUDIO_SETTINGS.music),
      effects: clamp(parsed.effects, 0, 1, DEFAULT_AUDIO_SETTINGS.effects),
      ambient: clamp(parsed.ambient, 0, 1, DEFAULT_AUDIO_SETTINGS.ambient),
      footsteps: clamp(parsed.footsteps, 0, 1, DEFAULT_AUDIO_SETTINGS.footsteps),
      weapons: clamp(parsed.weapons, 0, 1, DEFAULT_AUDIO_SETTINGS.weapons),
      ui: clamp(parsed.ui, 0, 1, DEFAULT_AUDIO_SETTINGS.ui),
      voice: clamp(parsed.voice, 0, 1, DEFAULT_AUDIO_SETTINGS.voice),
      musicEnabled: parsed.musicEnabled !== undefined ? Boolean(parsed.musicEnabled) : true,
      ambientEnabled: parsed.ambientEnabled !== undefined ? Boolean(parsed.ambientEnabled) : true,
      effectsEnabled: parsed.effectsEnabled !== undefined ? Boolean(parsed.effectsEnabled) : true,
      muted: Boolean(parsed.muted),
    };
  } catch {
    return { ...DEFAULT_AUDIO_SETTINGS };
  }
}

export function saveAudioSettings(s: AudioSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AUDIO_KEY, JSON.stringify(s));
  } catch {
    // ignore storage errors
  }
}

export function loadGraphicsSettings(isSoftwareGl = false): GraphicsSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_GRAPHICS_SETTINGS };
  try {
    const raw = localStorage.getItem(GRAPHICS_KEY);
    if (!raw) {
      return autoDetectGraphicsSettings(isSoftwareGl);
    }
    const p = JSON.parse(raw);
    const displayMode: DisplayMode =
      p.displayMode === 'fullscreen' || p.displayMode === 'borderless' || p.displayMode === 'windowed'
        ? p.displayMode
        : p.fullscreen
          ? 'fullscreen'
          : 'windowed';
    return {
      preset: (['low', 'medium', 'high', 'ultra', 'custom'].includes(p.preset) ? p.preset : 'high') as GraphicsPreset,
      resolutionScale: clamp(p.resolutionScale, 0.5, 1.5, DEFAULT_GRAPHICS_SETTINGS.resolutionScale),
      fullscreen: displayMode === 'fullscreen' || Boolean(p.fullscreen),
      displayMode,
      brightness: clamp(p.brightness, 0.6, 1.5, DEFAULT_GRAPHICS_SETTINGS.brightness),
      drawDistance: clamp(p.drawDistance, 180, 720, DEFAULT_GRAPHICS_SETTINGS.drawDistance),
      shadowDistance: clamp(p.shadowDistance, 70, 240, DEFAULT_GRAPHICS_SETTINGS.shadowDistance),
      textureQuality: (['low', 'medium', 'high'].includes(p.textureQuality) ? p.textureQuality : 'high') as TextureQuality,
      shadowQuality: (['off', 'low', 'medium', 'high'].includes(p.shadowQuality) ? p.shadowQuality : 'medium') as ShadowQuality,
      lightingQuality: (['low', 'medium', 'high'].includes(p.lightingQuality) ? p.lightingQuality : 'high') as LightingQuality,
      vegetationQuality: (['off', 'low', 'medium', 'high'].includes(p.vegetationQuality) ? p.vegetationQuality : 'medium') as VegetationQuality,
      waterQuality: (['low', 'medium', 'high'].includes(p.waterQuality) ? p.waterQuality : 'high') as WaterQuality,
      shaderQuality: (['low', 'medium', 'high'].includes(p.shaderQuality) ? p.shaderQuality : 'high') as ShaderQuality,
      anisotropicFiltering: ([1, 2, 4, 8, 16].includes(Number(p.anisotropicFiltering))
        ? Number(p.anisotropicFiltering)
        : 8) as GraphicsSettings['anisotropicFiltering'],
      effectsQuality: (['low', 'medium', 'high'].includes(p.effectsQuality) ? p.effectsQuality : 'high') as EffectsQuality,
      particlesEnabled: p.particlesEnabled !== undefined ? Boolean(p.particlesEnabled) : true,
      envEffectsEnabled: p.envEffectsEnabled !== undefined ? Boolean(p.envEffectsEnabled) : true,
      dynamicEffects: p.dynamicEffects !== undefined ? Boolean(p.dynamicEffects) : true,
      ambientOcclusion: p.ambientOcclusion !== undefined ? Boolean(p.ambientOcclusion) : true,
      antiAliasing: (['off', 'fxaa', 'msaa'].includes(p.antiAliasing) ? p.antiAliasing : 'fxaa') as AntiAliasingMode,
      postProcessing: p.postProcessing !== undefined ? Boolean(p.postProcessing) : !isSoftwareGl,
      vsync: p.vsync !== undefined ? Boolean(p.vsync) : true,
      fpsCap: ([0, 30, 60, 120, 144].includes(p.fpsCap) ? p.fpsCap : 60) as GraphicsSettings['fpsCap'],
      showStats: Boolean(p.showStats),
    };
  } catch {
    return { ...DEFAULT_GRAPHICS_SETTINGS };
  }
}

export function saveGraphicsSettings(s: GraphicsSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(GRAPHICS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function loadControlsSettings(): ControlsSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_CONTROLS_SETTINGS };
  try {
    const raw = localStorage.getItem(CONTROLS_KEY);
    if (!raw) return { ...DEFAULT_CONTROLS_SETTINGS };
    const parsed = JSON.parse(raw);
    const out = { ...DEFAULT_CONTROLS_SETTINGS };
    (Object.keys(DEFAULT_CONTROLS_SETTINGS) as ControlAction[]).forEach((key) => {
      if (typeof parsed[key] === 'string' && parsed[key].length > 0) {
        out[key] = parsed[key];
      }
    });
    return out;
  } catch {
    return { ...DEFAULT_CONTROLS_SETTINGS };
  }
}

export function saveControlsSettings(s: ControlsSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CONTROLS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function loadSensitivitySettings(): SensitivitySettings {
  if (typeof window === 'undefined') return { ...DEFAULT_SENSITIVITY_SETTINGS };
  try {
    const raw = localStorage.getItem(SENSITIVITY_KEY);
    if (!raw) return { ...DEFAULT_SENSITIVITY_SETTINGS };
    const p = JSON.parse(raw);
    return {
      mouseSensitivity: clamp(p.mouseSensitivity, 0.1, 3.0, DEFAULT_SENSITIVITY_SETTINGS.mouseSensitivity),
      adsSensitivity: clamp(p.adsSensitivity, 0.1, 3.0, DEFAULT_SENSITIVITY_SETTINGS.adsSensitivity),
      adsMultiplier: clamp(p.adsMultiplier, 0.2, 1.5, DEFAULT_SENSITIVITY_SETTINGS.adsMultiplier),
      scopeSensitivity: clamp(p.scopeSensitivity, 0.1, 2.0, DEFAULT_SENSITIVITY_SETTINGS.scopeSensitivity),
      invertY: Boolean(p.invertY),
      fov: Math.round(clamp(p.fov, 60, 110, DEFAULT_SENSITIVITY_SETTINGS.fov)),
    };
  } catch {
    return { ...DEFAULT_SENSITIVITY_SETTINGS };
  }
}

export function saveSensitivitySettings(s: SensitivitySettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SENSITIVITY_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function loadCrosshairSettings(): CrosshairSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_CROSSHAIR_SETTINGS };
  try {
    const raw = localStorage.getItem(CROSSHAIR_KEY);
    if (!raw) return { ...DEFAULT_CROSSHAIR_SETTINGS };
    const p = JSON.parse(raw);
    return {
      enabled: p.enabled !== undefined ? Boolean(p.enabled) : true,
      shape: (['cross', 'dot', 'circle', 'cross_dot'].includes(p.shape) ? p.shape : 'cross_dot') as CrosshairShape,
      color: typeof p.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(p.color) ? p.color : DEFAULT_CROSSHAIR_SETTINGS.color,
      size: clamp(p.size, 4, 28, DEFAULT_CROSSHAIR_SETTINGS.size),
      thickness: clamp(p.thickness, 1, 6, DEFAULT_CROSSHAIR_SETTINGS.thickness),
      opacity: clamp(p.opacity, 0.1, 1.0, DEFAULT_CROSSHAIR_SETTINGS.opacity),
      gap: clamp(p.gap, 0, 18, DEFAULT_CROSSHAIR_SETTINGS.gap),
      outline: p.outline !== undefined ? Boolean(p.outline) : true,
      centerDot: p.centerDot !== undefined ? Boolean(p.centerDot) : true,
      centerDotSize: clamp(p.centerDotSize, 1, 6, DEFAULT_CROSSHAIR_SETTINGS.centerDotSize),
    };
  } catch {
    return { ...DEFAULT_CROSSHAIR_SETTINGS };
  }
}

export function saveCrosshairSettings(s: CrosshairSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(CROSSHAIR_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function loadInterfaceSettings(): InterfaceSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_INTERFACE_SETTINGS };
  try {
    const raw = localStorage.getItem(INTERFACE_KEY);
    if (!raw) return { ...DEFAULT_INTERFACE_SETTINGS };
    const p = JSON.parse(raw);
    return {
      hudScale: clamp(p.hudScale, 0.75, 1.25, DEFAULT_INTERFACE_SETTINGS.hudScale),
      hudOpacity: clamp(p.hudOpacity, 0.35, 1.0, DEFAULT_INTERFACE_SETTINGS.hudOpacity),
      showCompass: p.showCompass !== undefined ? Boolean(p.showCompass) : true,
      showCoords: p.showCoords !== undefined ? Boolean(p.showCoords) : true,
      showVitals: p.showVitals !== undefined ? Boolean(p.showVitals) : true,
      showMinimap: p.showMinimap !== undefined ? Boolean(p.showMinimap) : true,
      showHotbar: p.showHotbar !== undefined ? Boolean(p.showHotbar) : true,
      showKeyHints: p.showKeyHints !== undefined ? Boolean(p.showKeyHints) : true,
      showChat: p.showChat !== undefined ? Boolean(p.showChat) : true,
      chatOpacity: clamp(p.chatOpacity, 0.25, 1.0, DEFAULT_INTERFACE_SETTINGS.chatOpacity),
      showFps: Boolean(p.showFps),
    };
  } catch {
    return { ...DEFAULT_INTERFACE_SETTINGS };
  }
}

export function saveInterfaceSettings(s: InterfaceSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(INTERFACE_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
}

export function formatKeyCode(code: string): string {
  if (!code) return '---';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map: Record<string, string> = {
    Space: 'SPACE',
    ShiftLeft: 'L-SHIFT',
    ShiftRight: 'R-SHIFT',
    AltLeft: 'L-ALT',
    AltRight: 'R-ALT',
    ControlLeft: 'L-CTRL',
    ControlRight: 'R-CTRL',
    Tab: 'TAB',
    CapsLock: 'CAPS',
    Escape: 'ESC',
    Backquote: '~',
  };
  return map[code] || code.toUpperCase();
}

function clamp(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}
