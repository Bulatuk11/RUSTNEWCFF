import type { BiomeType, BuildingTier, StructureType, WeatherType } from '../shared/types.ts';
import { POIS, WATER_LEVEL, getTerrainHeight } from '../shared/world.ts';
import { loadAudioSettings, saveAudioSettings, type AudioSettings } from './settings.ts';

type AudioCategory = 'ambient' | 'footsteps' | 'weapons' | 'ui' | 'music';

const AUDIO_BASE = '/assets/audio/';

const ALL_CLIPS = [
  // UI & weapons first (immediate responsiveness)
  'ui/inv_move.mp3',
  'ui/item_pickup.mp3',
  'ui/item_drop.mp3',
  'ui/craft_done.mp3',
  'weapons/equip.mp3',
  'weapons/ak47.mp3',
  'weapons/smg.mp3',
  'weapons/pistol.mp3',
  'weapons/shotgun.mp3',
  'weapons/sniper.mp3',
  'weapons/bow.mp3',
  'weapons/rocket_launch.mp3',
  'weapons/reload_pistol.mp3',
  'weapons/reload_rifle.mp3',
  'weapons/reload_shotgun.mp3',
  'weapons/shell_drop.mp3',
  'weapons/hit_marker.mp3',
  'weapons/hit_wood.mp3',
  'weapons/hit_stone.mp3',
  'weapons/hit_metal.mp3',
  'weapons/explosion.mp3',
  'weapons/explosion_distant.mp3',
  // Footsteps
  'footsteps/grass_1.mp3',
  'footsteps/grass_2.mp3',
  'footsteps/grass_3.mp3',
  'footsteps/stone_1.mp3',
  'footsteps/stone_2.mp3',
  'footsteps/sand_1.mp3',
  'footsteps/sand_2.mp3',
  'footsteps/snow_1.mp3',
  'footsteps/snow_2.mp3',
  'footsteps/wood_1.mp3',
  'footsteps/wood_2.mp3',
  'footsteps/wood_3.mp3',
  'footsteps/metal_1.mp3',
  'footsteps/metal_2.mp3',
  'footsteps/metal_3.mp3',
  'footsteps/crouch_1.mp3',
  'footsteps/jump.mp3',
  'footsteps/land.mp3',
  'footsteps/swim_1.mp3',
  'footsteps/swim_2.mp3',
  'footsteps/water_splash.mp3',
  // Harvest
  'harvest/axe_wood_1.mp3',
  'harvest/axe_wood_2.mp3',
  'harvest/tree_fall.mp3',
  'harvest/pickaxe_stone.mp3',
  'harvest/pickaxe_ore.mp3',
  'harvest/pickaxe_sulfur.mp3',
  'harvest/gather_plant.mp3',
  'harvest/butcher.mp3',
  // Building
  'building/place_foundation.mp3',
  'building/place_wall.mp3',
  'building/place_ceiling.mp3',
  'building/place_roof.mp3',
  'building/place_stairs.mp3',
  'building/place_door.mp3',
  'building/code_lock.mp3',
  'building/upgrade_wood.mp3',
  'building/upgrade_stone.mp3',
  'building/upgrade_metal.mp3',
  'building/destroy.mp3',
  'building/door_open.mp3',
  'building/door_close.mp3',
  'building/chest_open.mp3',
  'building/chest_wood_open.mp3',
  'building/chest_metal_open.mp3',
  'building/chest_close.mp3',
  // Ambient & Menu Music
  'ambient/wind.mp3',
  'ambient/forest_birds.mp3',
  'ambient/ocean.mp3',
  'ambient/rain.mp3',
  'ambient/thunder.mp3',
  'ambient/campfire.mp3',
  'ambient/industrial.mp3',
  'ambient/wolf.mp3',
  'ambient/bear.mp3',
  'ambient/music_menu.mp3',
] as const;

type ClipKey = (typeof ALL_CLIPS)[number];

interface ActiveVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  startedAt: number;
  priority: number;
}

interface AmbientLoop {
  clip: ClipKey;
  source: AudioBufferSourceNode | null;
  gain: GainNode;
  targetVol: number;
  currentVol: number;
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private effectsGain: GainNode | null = null;
  private ambientFilter: BiquadFilterNode | null = null;
  private categoryGains: Record<AudioCategory, GainNode | null> = {
    ambient: null,
    footsteps: null,
    weapons: null,
    ui: null,
    music: null,
  };

  private buffers = new Map<string, AudioBuffer>();
  private loading = new Map<string, Promise<AudioBuffer | null>>();
  private preloadingStarted = false;

  private activeVoices: ActiveVoice[] = [];
  private readonly maxVoices = 24;
  private lastPlayedAt = new Map<string, number>();

  private ambientLoops = new Map<string, AmbientLoop>();
  private menuMusicSource: AudioBufferSourceNode | null = null;
  private menuMusicGain: GainNode | null = null;
  private menuMusicActive = false;
  private menuMusicLoading = false;
  private menuMusicStopTimer: number | null = null;
  private listenerPos = { x: 0, y: 10, z: 0 };
  private isIndoors = false;

  public settings: AudioSettings = loadAudioSettings();

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.connect(this.ctx.destination);

      this.effectsGain = this.ctx.createGain();
      this.effectsGain.connect(this.masterGain);

      this.ambientFilter = this.ctx.createBiquadFilter();
      this.ambientFilter.type = 'lowpass';
      this.ambientFilter.frequency.value = 18000;
      this.ambientFilter.Q.value = 0.7;
      this.ambientFilter.connect(this.masterGain);

      this.categoryGains.ambient = this.ctx.createGain();
      this.categoryGains.ambient.connect(this.ambientFilter);

      this.categoryGains.music = this.ctx.createGain();
      this.categoryGains.music.connect(this.masterGain);

      this.categoryGains.footsteps = this.ctx.createGain();
      this.categoryGains.footsteps.connect(this.effectsGain);

      this.categoryGains.weapons = this.ctx.createGain();
      this.categoryGains.weapons.connect(this.effectsGain);

      this.categoryGains.ui = this.ctx.createGain();
      this.categoryGains.ui.connect(this.effectsGain);

      this.applySettings(this.settings);
      this.startAmbientPreload();
      if (this.menuMusicActive) {
        this.syncMenuMusic();
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlockAndPreload() {
    this.ensureCtx();
  }

  public unlockMenuMusicIfNeeded() {
    const ctx = this.ensureCtx();
    if (ctx && this.menuMusicActive) {
      this.syncMenuMusic();
    }
  }

  private startAmbientPreload() {
    if (this.preloadingStarted) return;
    this.preloadingStarted = true;
    // Preload clips cleanly in small concurrent batches so network & decode stay smooth
    let idx = 0;
    const concurrency = 4;
    const pump = () => {
      if (idx >= ALL_CLIPS.length) return;
      const clip = ALL_CLIPS[idx++];
      this.loadBuffer(clip).finally(pump);
    };
    for (let i = 0; i < concurrency; i++) pump();
  }

  private async loadBuffer(clip: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(clip);
    if (cached) return cached;
    const existing = this.loading.get(clip);
    if (existing) return existing;

    const ctx = this.ctx;
    if (!ctx) return null;

    const promise = (async () => {
      try {
        const res = await fetch(`${AUDIO_BASE}${clip}`);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arr);
        this.buffers.set(clip, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loading.delete(clip);
      }
    })();

    this.loading.set(clip, promise);
    return promise;
  }

  public getSettings(): AudioSettings {
    return { ...this.settings };
  }

  public updateSettings(next: AudioSettings) {
    this.settings = { ...next };
    saveAudioSettings(this.settings);
    this.applySettings(this.settings);
  }

  private applySettings(s: AudioSettings) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const master = s.muted ? 0 : s.master;
    this.masterGain.gain.setTargetAtTime(master, now, 0.03);
    if (this.effectsGain) {
      this.effectsGain.gain.setTargetAtTime(s.effectsEnabled === false ? 0 : (s.effects ?? 0.85), now, 0.03);
    }
    if (this.categoryGains.music) {
      this.categoryGains.music.gain.setTargetAtTime(s.musicEnabled === false ? 0 : (s.music ?? 0.55), now, 0.05);
    }
    if (this.categoryGains.ambient) {
      this.categoryGains.ambient.gain.setTargetAtTime(s.ambientEnabled === false ? 0 : s.ambient, now, 0.05);
    }
    if (this.categoryGains.footsteps) this.categoryGains.footsteps.gain.setTargetAtTime(s.footsteps, now, 0.03);
    if (this.categoryGains.weapons) this.categoryGains.weapons.gain.setTargetAtTime(s.weapons, now, 0.03);
    if (this.categoryGains.ui) this.categoryGains.ui.gain.setTargetAtTime(s.ui, now, 0.03);
  }

  public setMenuMusic(active: boolean) {
    this.menuMusicActive = active;
    if (this.ctx) {
      this.syncMenuMusic();
    }
  }

  private syncMenuMusic() {
    const ctx = this.ctx;
    const bus = this.categoryGains.music;
    if (!ctx || !bus) return;
    if (!this.menuMusicActive) {
      if (this.menuMusicGain) {
        this.menuMusicGain.gain.setTargetAtTime(0, ctx.currentTime, 0.28);
      }
      if (this.menuMusicSource && this.menuMusicStopTimer === null && typeof window !== 'undefined') {
        this.menuMusicStopTimer = window.setTimeout(() => {
          this.menuMusicStopTimer = null;
          if (!this.menuMusicActive && this.menuMusicSource) {
            try {
              this.menuMusicSource.stop();
              this.menuMusicSource.disconnect();
            } catch {
              // ignore
            }
            this.menuMusicSource = null;
          }
        }, 1250);
      }
      return;
    }

    if (this.menuMusicStopTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.menuMusicStopTimer);
      this.menuMusicStopTimer = null;
    }

    if (!this.menuMusicGain) {
      this.menuMusicGain = ctx.createGain();
      this.menuMusicGain.gain.value = 0;
      this.menuMusicGain.connect(bus);
    }
    if (!this.menuMusicSource && !this.menuMusicLoading) {
      this.menuMusicLoading = true;
      this.loadBuffer('ambient/music_menu.mp3')
        .then((buf) => {
          if (!buf || !this.ctx || !this.menuMusicGain || this.menuMusicSource || !this.menuMusicActive) return;
          const src = this.ctx.createBufferSource();
          src.buffer = buf;
          src.loop = true;
          src.connect(this.menuMusicGain);
          src.start(0);
          this.menuMusicSource = src;
          this.menuMusicGain.gain.setTargetAtTime(this.menuMusicActive ? 0.55 : 0, this.ctx.currentTime, 0.55);
        })
        .finally(() => {
          this.menuMusicLoading = false;
        });
    } else if (this.menuMusicSource) {
      this.menuMusicGain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.45);
    }
  }

  public setListener(
    x: number,
    y: number,
    z: number,
    fx: number,
    fy: number,
    fz: number,
    ux: number,
    uy: number,
    uz: number,
  ) {
    this.listenerPos.x = x;
    this.listenerPos.y = y;
    this.listenerPos.z = z;

    if (!this.ctx || this.ctx.state !== 'running') return;
    const listener = this.ctx.listener;
    if (listener.positionX) {
      const t = this.ctx.currentTime;
      listener.positionX.setValueAtTime(x, t);
      listener.positionY.setValueAtTime(y, t);
      listener.positionZ.setValueAtTime(z, t);
      listener.forwardX.setValueAtTime(fx, t);
      listener.forwardY.setValueAtTime(fy, t);
      listener.forwardZ.setValueAtTime(fz, t);
      listener.upX.setValueAtTime(ux, t);
      listener.upY.setValueAtTime(uy, t);
      listener.upZ.setValueAtTime(uz, t);
    } else if (listener.setPosition) {
      listener.setPosition(x, y, z);
      listener.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  private evictVoiceIfNeeded(priority: number): boolean {
    if (this.activeVoices.length < this.maxVoices) return true;
    // Find lowest priority or oldest active voice
    let worstIdx = -1;
    let worstScore = Infinity;
    for (let i = 0; i < this.activeVoices.length; i++) {
      const v = this.activeVoices[i];
      const score = v.priority * 100000 + v.startedAt;
      if (score < worstScore) {
        worstScore = score;
        worstIdx = i;
      }
    }
    if (worstIdx >= 0 && this.activeVoices[worstIdx].priority <= priority) {
      const victim = this.activeVoices[worstIdx];
      try {
        victim.source.stop();
        victim.source.disconnect();
      } catch {
        // ignore
      }
      this.activeVoices.splice(worstIdx, 1);
      return true;
    }
    return false;
  }

  private playClip(
    clip: ClipKey,
    opts: {
      category: AudioCategory;
      volume?: number;
      pitch?: number;
      delay?: number;
      priority?: number;
      cooldownMs?: number;
      pos?: { x: number; y: number; z: number };
      refDistance?: number;
      maxDistance?: number;
      rolloff?: number;
    },
  ) {
    if (opts.cooldownMs && opts.cooldownMs > 0) {
      const nowMs = performance.now();
      const prev = this.lastPlayedAt.get(clip) || 0;
      if (nowMs - prev < opts.cooldownMs) return;
      this.lastPlayedAt.set(clip, nowMs);
    }

    const ctx = this.ensureCtx();
    if (!ctx) return;
    const bus = this.categoryGains[opts.category];
    if (!bus) return;

    const priority = opts.priority ?? 5;
    if (opts.pos) {
      const dist = Math.hypot(
        opts.pos.x - this.listenerPos.x,
        opts.pos.y - this.listenerPos.y,
        opts.pos.z - this.listenerPos.z,
      );
      if (dist > (opts.maxDistance ?? 160)) return;
    }

    const playDecoded = (buf: AudioBuffer) => {
      if (!this.evictVoiceIfNeeded(priority)) return;
      const now = ctx.currentTime + (opts.delay || 0);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = opts.pitch ?? 1.0;

      const gain = ctx.createGain();
      gain.gain.value = opts.volume ?? 0.8;

      if (opts.pos) {
        const panner = ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = opts.refDistance ?? 6;
        panner.maxDistance = opts.maxDistance ?? 140;
        panner.rolloffFactor = opts.rolloff ?? 1.3;
        panner.positionX.value = opts.pos.x;
        panner.positionY.value = opts.pos.y;
        panner.positionZ.value = opts.pos.z;
        src.connect(gain).connect(panner).connect(bus);
      } else {
        src.connect(gain).connect(bus);
      }

      const voice: ActiveVoice = { source: src, gain, startedAt: performance.now(), priority };
      this.activeVoices.push(voice);
      src.onended = () => {
        const idx = this.activeVoices.indexOf(voice);
        if (idx >= 0) this.activeVoices.splice(idx, 1);
      };
      src.start(now);
    };

    const cached = this.buffers.get(clip);
    if (cached) {
      playDecoded(cached);
    } else {
      this.loadBuffer(clip).then((buf) => {
        if (buf && !opts.delay) playDecoded(buf);
      });
    }
  }

  // ==================== 1. MOVEMENT AUDIO ====================

  public playFootstep(
    surface: 'grass' | 'stone' | 'sand' | 'snow' | 'wood' | 'metal',
    running = false,
    crouching = false,
  ) {
    let clip: ClipKey;
    if (crouching && Math.random() < 0.65) {
      clip = 'footsteps/crouch_1.mp3';
    } else if (surface === 'grass') {
      clip = pickRandom(['footsteps/grass_1.mp3', 'footsteps/grass_2.mp3', 'footsteps/grass_3.mp3']);
    } else if (surface === 'stone') {
      clip = pickRandom(['footsteps/stone_1.mp3', 'footsteps/stone_2.mp3']);
    } else if (surface === 'sand') {
      clip = pickRandom(['footsteps/sand_1.mp3', 'footsteps/sand_2.mp3']);
    } else if (surface === 'snow') {
      clip = pickRandom(['footsteps/snow_1.mp3', 'footsteps/snow_2.mp3']);
    } else if (surface === 'metal') {
      clip = pickRandom(['footsteps/metal_1.mp3', 'footsteps/metal_2.mp3', 'footsteps/metal_3.mp3']);
    } else {
      clip = pickRandom(['footsteps/wood_1.mp3', 'footsteps/wood_2.mp3', 'footsteps/wood_3.mp3']);
    }

    const baseVol = crouching ? 0.24 : running ? 0.62 : 0.44;
    const pitch = (running ? 1.04 : crouching ? 0.92 : 1.0) * (0.93 + Math.random() * 0.14);
    this.playClip(clip, { category: 'footsteps', volume: baseVol, pitch, priority: 4 });
  }

  public playJump() {
    this.playClip('footsteps/jump.mp3', {
      category: 'footsteps',
      volume: 0.45,
      pitch: 0.96 + Math.random() * 0.08,
      priority: 5,
    });
  }

  public playLand(impactVel = 6) {
    const vol = Math.min(0.85, Math.max(0.28, Math.abs(impactVel) / 14));
    this.playClip('footsteps/land.mp3', {
      category: 'footsteps',
      volume: vol,
      pitch: 0.94 + Math.random() * 0.1,
      priority: 6,
    });
  }

  public playSwim() {
    const clip = pickRandom(['footsteps/swim_1.mp3', 'footsteps/swim_2.mp3'] as const);
    this.playClip(clip, {
      category: 'footsteps',
      volume: 0.52,
      pitch: 0.95 + Math.random() * 0.1,
      priority: 4,
    });
  }

  public playWaterSplash() {
    this.playClip('footsteps/water_splash.mp3', {
      category: 'footsteps',
      volume: 0.68,
      pitch: 0.94 + Math.random() * 0.12,
      priority: 6,
    });
  }

  // ==================== 2. BUILDING & INTERACTION ====================

  public playPlaceStructure(type: StructureType, pos?: { x: number; y: number; z: number }) {
    let clip: ClipKey = 'building/place_foundation.mp3';
    if (type === 'wall' || type === 'high_wall' || type === 'low_wall' || type === 'doorway' || type === 'window_wall' || type === 'triangle_wall') {
      clip = 'building/place_wall.mp3';
    } else if (type === 'ceiling' || type === 'triangle_ceiling' || type === 'hatch' || type === 'balcony') {
      clip = 'building/place_ceiling.mp3';
    } else if (type === 'roof' || type === 'triangle_roof') {
      clip = 'building/place_roof.mp3';
    } else if (type === 'stairs' || type === 'stairs_frame') {
      clip = 'building/place_stairs.mp3';
    } else if (type === 'door' || type === 'double_door' || type === 'shutter') {
      clip = 'building/place_door.mp3';
    }

    this.playClip(clip, {
      category: 'ui',
      volume: 0.72,
      pitch: 0.96 + Math.random() * 0.08,
      priority: 7,
      pos,
      refDistance: 8,
      maxDistance: 45,
    });
  }

  public playUpgrade(tier: BuildingTier, pos?: { x: number; y: number; z: number }) {
    const clip: ClipKey =
      tier === 'stone'
        ? 'building/upgrade_stone.mp3'
        : tier === 'metal' || tier === 'armored'
          ? 'building/upgrade_metal.mp3'
          : 'building/upgrade_wood.mp3';

    this.playClip(clip, {
      category: 'ui',
      volume: 0.78,
      pitch: 0.97 + Math.random() * 0.06,
      priority: 7,
      pos,
      refDistance: 8,
      maxDistance: 45,
    });
  }

  public playCodeLock(pos?: { x: number; y: number; z: number }) {
    this.playClip('building/code_lock.mp3', {
      category: 'ui',
      volume: 0.65,
      priority: 7,
      pos,
      refDistance: 6,
      maxDistance: 28,
    });
  }

  public playStructureDestroy(pos?: { x: number; y: number; z: number }) {
    this.playClip('building/destroy.mp3', {
      category: 'weapons',
      volume: 0.85,
      pitch: 0.94 + Math.random() * 0.1,
      priority: 8,
      pos,
      refDistance: 12,
      maxDistance: 95,
    });
  }

  public playDoorToggle(isOpen: boolean, pos?: { x: number; y: number; z: number }) {
    this.playClip(isOpen ? 'building/door_open.mp3' : 'building/door_close.mp3', {
      category: 'ui',
      volume: 0.68,
      pitch: 0.96 + Math.random() * 0.08,
      priority: 6,
      pos,
      refDistance: 7,
      maxDistance: 35,
    });
  }

  public playChestOpen(containerType?: string) {
    const isMetal =
      containerType === 'crate_military' ||
      containerType === 'crate_elite' ||
      containerType === 'airdrop' ||
      containerType === 'recycler' ||
      containerType === 'barrel' ||
      containerType === 'chest_metal';
    this.playClip(isMetal ? 'building/chest_metal_open.mp3' : 'building/chest_wood_open.mp3', {
      category: 'ui',
      volume: 0.68,
      pitch: 0.97 + Math.random() * 0.06,
      priority: 6,
      cooldownMs: 80,
    });
  }

  public playChestClose() {
    this.playClip('building/chest_close.mp3', {
      category: 'ui',
      volume: 0.62,
      pitch: 0.97 + Math.random() * 0.06,
      priority: 6,
      cooldownMs: 80,
    });
  }

  public playInvMove() {
    this.playClip('ui/inv_move.mp3', {
      category: 'ui',
      volume: 0.55,
      pitch: 0.96 + Math.random() * 0.08,
      priority: 3,
      cooldownMs: 45,
    });
  }

  public playCraftDone() {
    this.playClip('ui/craft_done.mp3', { category: 'ui', volume: 0.72, priority: 6, cooldownMs: 90 });
  }

  // ==================== 3. HARVESTING ====================

  public playHarvest(
    kind: 'wood' | 'stone' | 'ore' | 'sulfur' | 'hqm' | 'cloth' | 'flesh',
    pos?: { x: number; y: number; z: number },
  ) {
    let clip: ClipKey;
    if (kind === 'wood') clip = pickRandom(['harvest/axe_wood_1.mp3', 'harvest/axe_wood_2.mp3']);
    else if (kind === 'ore' || kind === 'hqm') clip = 'harvest/pickaxe_ore.mp3';
    else if (kind === 'sulfur') clip = 'harvest/pickaxe_sulfur.mp3';
    else if (kind === 'cloth') clip = 'harvest/gather_plant.mp3';
    else if (kind === 'flesh') clip = 'harvest/butcher.mp3';
    else clip = 'harvest/pickaxe_stone.mp3';

    this.playClip(clip, {
      category: 'weapons',
      volume: 0.72,
      pitch: (kind === 'hqm' ? 1.15 : 0.94) + Math.random() * 0.12,
      priority: 6,
      pos,
      refDistance: 7,
      maxDistance: 45,
    });
  }

  public playTreeFall(pos?: { x: number; y: number; z: number }) {
    this.playClip('harvest/tree_fall.mp3', {
      category: 'weapons',
      volume: 0.85,
      pitch: 0.95 + Math.random() * 0.1,
      priority: 7,
      pos,
      refDistance: 12,
      maxDistance: 85,
    });
  }

  public playWeakspotHit(pos?: { x: number; y: number; z: number }) {
    this.playClip('harvest/axe_wood_2.mp3', {
      category: 'weapons',
      volume: 0.82,
      pitch: 1.14 + Math.random() * 0.08,
      priority: 8,
      pos,
      refDistance: 7,
      maxDistance: 45,
    });
    if (!pos) {
      this.playClip('weapons/hit_marker.mp3', {
        category: 'ui',
        volume: 0.56,
        pitch: 1.32,
        priority: 8,
      });
    }
  }

  public playPickup() {
    this.playClip('ui/item_pickup.mp3', {
      category: 'ui',
      volume: 0.65,
      pitch: 0.97 + Math.random() * 0.07,
      priority: 5,
      cooldownMs: 70,
    });
  }

  public playItemDrop() {
    this.playClip('ui/item_drop.mp3', {
      category: 'ui',
      volume: 0.68,
      pitch: 0.96 + Math.random() * 0.08,
      priority: 5,
      cooldownMs: 70,
    });
  }

  public playKeycardUse(granted: boolean, pos?: { x: number; y: number; z: number }) {
    this.playClip(granted ? 'building/door_open.mp3' : 'building/code_lock.mp3', {
      category: 'ui',
      volume: 0.78,
      pitch: granted ? 1.05 : 0.82,
      priority: 8,
      pos,
      refDistance: 8,
      maxDistance: 45,
    });
  }

  public playElevatorMove(pos?: { x: number; y: number; z: number }) {
    this.playClip('building/upgrade_metal.mp3', {
      category: 'ui',
      volume: 0.72,
      pitch: 0.78,
      priority: 7,
      pos,
      refDistance: 10,
      maxDistance: 55,
    });
  }

  public playSyringe() {
    this.playClip('ui/item_pickup.mp3', {
      category: 'ui',
      volume: 0.62,
      pitch: 1.15,
      priority: 6,
    });
  }

  // ==================== 4. WEAPONS & COMBAT ====================

  public playWeaponFire(itemId: string, pos?: { x: number; y: number; z: number }) {
    let clip: ClipKey = 'weapons/pistol.mp3';
    let hasShell = true;
    let shellDelay = 0.28;

    if (itemId === 'assault_rifle' || itemId === 'lr300' || itemId === 'semi_auto_rifle') {
      clip = 'weapons/ak47.mp3';
      shellDelay = 0.22;
    } else if (itemId === 'smg' || itemId === 'mp5') {
      clip = 'weapons/smg.mp3';
      shellDelay = 0.18;
    } else if (itemId === 'pump_shotgun' || itemId === 'waterpipe_shotgun') {
      clip = 'weapons/shotgun.mp3';
      shellDelay = 0.42;
    } else if (itemId === 'bolt_sniper') {
      clip = 'weapons/sniper.mp3';
      shellDelay = 0.55;
    } else if (itemId === 'hunting_bow' || itemId === 'crossbow') {
      clip = 'weapons/bow.mp3';
      hasShell = false;
    } else if (itemId === 'rocket_launcher') {
      clip = 'weapons/rocket_launch.mp3';
      hasShell = false;
    }

    this.playClip(clip, {
      category: 'weapons',
      volume: pos ? 0.88 : 0.76,
      pitch: 0.96 + Math.random() * 0.08,
      priority: pos ? 7 : 9,
      pos,
      refDistance: 16,
      maxDistance: 210,
      rolloff: 1.15,
    });

    if (hasShell && !pos) {
      this.playClip('weapons/shell_drop.mp3', {
        category: 'weapons',
        volume: 0.24,
        pitch: 0.95 + Math.random() * 0.12,
        delay: shellDelay,
        priority: 2,
      });
    }
  }

  public playBowDraw() {
    const ctx = this.ensureCtx();
    const bus = this.categoryGains.weapons;
    if (!ctx || !bus) return;
    const nowMs = performance.now();
    const prev = this.lastPlayedAt.get('__bow_draw__') || 0;
    if (nowMs - prev < 350) return;
    this.lastPlayedAt.set('__bow_draw__', nowMs);

    // Subtle organic wood-flex & cord tension sound
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(178, now + 0.28);
    osc.frequency.exponentialRampToValueAtTime(142, now + 0.44);

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(680, now + 0.36);
    filter.Q.value = 3.2;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.06);
    gain.gain.setValueAtTime(0.065, now + 0.26);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.46);

    osc.connect(filter).connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 0.48);

    this.playClip('weapons/equip.mp3', {
      category: 'weapons',
      volume: 0.22,
      pitch: 0.78 + Math.random() * 0.06,
      priority: 4,
    });
  }

  public playBowCancel() {
    this.playClip('weapons/equip.mp3', {
      category: 'weapons',
      volume: 0.18,
      pitch: 0.66,
      priority: 3,
      cooldownMs: 250,
    });
  }

  public playReload(itemId?: string) {
    let clip: ClipKey = 'weapons/reload_rifle.mp3';
    if (itemId === 'revolver' || itemId === 'm92_pistol' || itemId === 'smg' || itemId === 'mp5') {
      clip = 'weapons/reload_pistol.mp3';
    } else if (itemId === 'pump_shotgun' || itemId === 'waterpipe_shotgun') {
      clip = 'weapons/reload_shotgun.mp3';
    } else if (itemId === 'hunting_bow' || itemId === 'crossbow') {
      clip = 'weapons/equip.mp3';
    }

    this.playClip(clip, { category: 'weapons', volume: 0.65, priority: 7 });
  }

  public playEquip() {
    this.playClip('weapons/equip.mp3', {
      category: 'weapons',
      volume: 0.42,
      pitch: 0.96 + Math.random() * 0.08,
      priority: 4,
    });
  }

  public playHitmarker(headshot = false) {
    this.playClip('weapons/hit_marker.mp3', {
      category: 'weapons',
      volume: headshot ? 0.72 : 0.52,
      pitch: headshot ? 1.24 : 0.98,
      priority: 8,
    });
  }

  public playImpact(
    material: 'wood' | 'stone' | 'metal' | 'terrain' | 'flesh',
    pos: { x: number; y: number; z: number },
  ) {
    let clip: ClipKey = 'weapons/hit_stone.mp3';
    if (material === 'wood') clip = 'weapons/hit_wood.mp3';
    else if (material === 'metal') clip = 'weapons/hit_metal.mp3';
    else if (material === 'flesh') clip = 'harvest/butcher.mp3';

    this.playClip(clip, {
      category: 'weapons',
      volume: 0.55,
      pitch: 0.92 + Math.random() * 0.16,
      priority: 5,
      pos,
      refDistance: 6,
      maxDistance: 55,
    });
  }

  public playExplosion(pos?: { x: number; y: number; z: number }) {
    if (!pos) {
      this.playClip('weapons/explosion.mp3', { category: 'weapons', volume: 0.9, priority: 10 });
      return;
    }
    const dist = Math.hypot(
      pos.x - this.listenerPos.x,
      pos.y - this.listenerPos.y,
      pos.z - this.listenerPos.z,
    );
    if (dist < 50) {
      this.playClip('weapons/explosion.mp3', {
        category: 'weapons',
        volume: 0.95,
        pitch: 0.95 + Math.random() * 0.08,
        priority: 10,
        pos,
        refDistance: 18,
        maxDistance: 140,
      });
    }
    if (dist >= 32) {
      this.playClip('weapons/explosion_distant.mp3', {
        category: 'weapons',
        volume: 0.85,
        pitch: 0.95 + Math.random() * 0.08,
        priority: 9,
        pos,
        refDistance: 45,
        maxDistance: 380,
        rolloff: 0.85,
      });
    }
  }

  // ==================== 5. AMBIENT & WORLD ====================

  public playThunder() {
    this.playClip('ambient/thunder.mp3', {
      category: 'ambient',
      volume: this.isIndoors ? 0.5 : 0.78,
      pitch: 0.92 + Math.random() * 0.14,
      priority: 7,
    });
  }

  public playAnimalGrowl(kind: 'wolf' | 'bear', pos: { x: number; y: number; z: number }) {
    this.playClip(kind === 'bear' ? 'ambient/bear.mp3' : 'ambient/wolf.mp3', {
      category: 'ambient',
      volume: 0.75,
      pitch: 0.94 + Math.random() * 0.12,
      priority: 6,
      pos,
      refDistance: 9,
      maxDistance: 68,
    });
  }

  private ensureLoop(key: string, clip: ClipKey): AmbientLoop | null {
    const existing = this.ambientLoops.get(key);
    if (existing) return existing;
    const ctx = this.ctx;
    const bus = this.categoryGains.ambient;
    if (!ctx || !bus) return null;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(bus);

    const loop: AmbientLoop = { clip, source: null, gain, targetVol: 0, currentVol: 0 };
    this.ambientLoops.set(key, loop);

    this.loadBuffer(clip).then((buf) => {
      if (!buf || !this.ctx || loop.source) return;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(loop.gain);
      src.start(0, Math.random() * Math.max(0.1, buf.duration * 0.5));
      loop.source = src;
    });

    return loop;
  }

  public updateAmbient(params: {
    dt: number;
    x: number;
    y: number;
    z: number;
    biome: BiomeType;
    timeOfDay: number;
    rainIntensity: number;
    isIndoors: boolean;
    nearestFurnaceDist: number;
    weatherType?: WeatherType;
    windStrength?: number;
    isUnderwater?: boolean;
    waterKind?: string | null;
    nearestWaterfallDist?: number;
  }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.isIndoors = params.isIndoors;

    // Underwater / Indoor acoustic muffle filter
    if (this.ambientFilter) {
      const targetCutoff = params.isUnderwater ? 340 : params.isIndoors ? 680 : 18000;
      this.ambientFilter.frequency.setTargetAtTime(targetCutoff, this.ctx.currentTime, 0.22);
    }

    const sunAngle = (params.timeOfDay - 0.25) * Math.PI * 2;
    const dayFactor = Math.max(0, Math.min(1, Math.sin(sunAngle) * 1.6 + 0.3));
    const groundH = getTerrainHeight(params.x, params.z);

    // Compute ocean, river, creek & waterfall proximity
    let oceanTarget = 0;
    if (params.biome === 'ocean' || params.biome === 'beach' || groundH < WATER_LEVEL + 2.8) {
      oceanTarget = params.biome === 'ocean' ? 0.42 : 0.26;
    }
    const streamTarget =
      params.waterKind === 'creek' || params.waterKind === 'river'
        ? 0.26
        : params.waterKind === 'pond' || params.waterKind === 'lake'
          ? 0.14
          : 0;
    const wfDist = params.nearestWaterfallDist ?? 999;
    const waterfallTarget = wfDist < 68 ? Math.pow(1 - wfDist / 68, 1.35) * 0.56 : 0;
    let waterTarget = Math.max(oceanTarget, streamTarget, waterfallTarget);
    if (params.isUnderwater) waterTarget = Math.max(waterTarget, 0.36);

    // Compute industrial / military hum proximity
    let indTarget = 0;
    for (const poi of POIS) {
      if (poi.radiation >= 1.2) {
        const d = Math.hypot(params.x - poi.x, params.z - poi.z);
        if (d < poi.radius + 35) {
          indTarget = Math.max(indTarget, (1 - d / (poi.radius + 35)) * 0.36);
        }
      }
    }

    // Wind: stronger on mountains/snow/plains/storms
    const windBase =
      params.biome === 'mountain' || params.biome === 'snow'
        ? 0.34
        : params.biome === 'desert' || params.biome === 'plains'
          ? 0.22
          : 0.14;
    const windStrength = params.windStrength ?? 0.25;
    const windTarget = Math.min(
      0.62,
      windBase + windStrength * 0.36 + params.rainIntensity * 0.14 + (1 - dayFactor) * 0.06,
    );

    // Forest & meadow birds: daytime when not storming or underwater
    const birdsTarget =
      !params.isUnderwater &&
      (params.biome === 'forest' || params.biome === 'plains' || params.biome === 'beach' || params.biome === 'swamp') &&
      params.rainIntensity < 0.45 &&
      windStrength < 0.72
        ? dayFactor * (params.biome === 'forest' ? 0.3 : 0.22)
        : 0;

    // Rain (silent during snowfall)
    const isSnow = params.weatherType === 'snow' || params.biome === 'snow';
    const rainTarget = isSnow ? 0 : params.rainIntensity * 0.52;

    // Campfire / Furnace proximity
    const fireTarget =
      params.nearestFurnaceDist < 16
        ? Math.pow(1 - params.nearestFurnaceDist / 16, 1.4) * 0.68
        : 0;

    const targets: [string, ClipKey, number][] = [
      ['wind', 'ambient/wind.mp3', windTarget],
      ['birds', 'ambient/forest_birds.mp3', birdsTarget],
      ['ocean', 'ambient/ocean.mp3', waterTarget],
      ['rain', 'ambient/rain.mp3', rainTarget],
      ['industrial', 'ambient/industrial.mp3', indTarget],
      ['campfire', 'ambient/campfire.mp3', fireTarget],
    ];

    for (const [key, clip, targetVol] of targets) {
      if (targetVol > 0.01 || this.ambientLoops.has(key)) {
        const loop = this.ensureLoop(key, clip);
        if (loop) {
          loop.targetVol = targetVol;
          loop.currentVol += (loop.targetVol - loop.currentVol) * Math.min(1, params.dt * 2.5);
          loop.gain.gain.setTargetAtTime(loop.currentVol, this.ctx.currentTime, 0.12);
        }
      }
    }
  }

  private lastAlarmPulseAt = 0;
  private lastRotorPulseAt = 0;

  public playOilRigAlarm(pos?: { x: number; y: number; z: number }) {
    const ctx = this.ensureCtx();
    const bus = this.categoryGains.ambient || this.masterGain;
    if (!ctx || !bus || ctx.state !== 'running') return;

    let atten = 0.24;
    if (pos) {
      const dist = Math.hypot(
        pos.x - this.listenerPos.x,
        pos.y - this.listenerPos.y,
        pos.z - this.listenerPos.z,
      );
      if (dist > 340) return;
      atten = Math.max(0.02, Math.pow(1 - dist / 340, 1.35) * 0.26);
    }

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.38);
    osc.frequency.setValueAtTime(760, now + 0.55);
    osc.frequency.exponentialRampToValueAtTime(460, now + 1.05);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950;
    filter.Q.value = 1.6;

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(atten, now + 0.06);
    gain.gain.setValueAtTime(atten * 0.88, now + 0.85);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);

    osc.connect(filter).connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + 1.2);
  }

  public updateOilRigAndHeliAudio(params: {
    nowMs: number;
    rigDist: number;
    rigPos: { x: number; y: number; z: number };
    alarmActive: boolean;
    heliDist: number | null;
  }) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (params.alarmActive && params.rigDist < 320 && params.nowMs - this.lastAlarmPulseAt > 2600) {
      this.lastAlarmPulseAt = params.nowMs;
      this.playOilRigAlarm(params.rigPos);
    }
    if (params.heliDist !== null && params.heliDist < 480 && params.nowMs - this.lastRotorPulseAt > 95) {
      this.lastRotorPulseAt = params.nowMs;
      const bus = this.categoryGains.ambient || this.masterGain;
      if (!bus) return;
      const atten = Math.pow(1 - params.heliDist / 480, 1.45) * 0.16;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(72, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.075);
      gain.gain.setValueAtTime(atten, now);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
      osc.connect(gain).connect(bus);
      osc.start(now);
      osc.stop(now + 0.09);
    }
  }

  public dispose() {
    if (this.menuMusicStopTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.menuMusicStopTimer);
      this.menuMusicStopTimer = null;
    }
    if (this.menuMusicSource) {
      try {
        this.menuMusicSource.stop();
        this.menuMusicSource.disconnect();
      } catch {
        // ignore
      }
      this.menuMusicSource = null;
    }
    for (const v of this.activeVoices) {
      try {
        v.source.stop();
      } catch {
        // ignore
      }
    }
    this.activeVoices = [];
    for (const l of this.ambientLoops.values()) {
      try {
        l.source?.stop();
      } catch {
        // ignore
      }
    }
    this.ambientLoops.clear();
  }
}

export const soundEngine = new SoundEngine();
