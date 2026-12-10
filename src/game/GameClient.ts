import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { BUILDING_CONFIG, getRadialHoveredBuildType, ITEMS, VEHICLE_CONFIG } from '../shared/items.ts';
import { computeBuildPlacement, TRI_CIRCUMRADIUS, TRI_INRADIUS } from '../shared/buildingRules.ts';
import {
  DEFAULT_CHARACTER_ID,
  EQUIP_SLOTS,
  type CharacterModelId,
  type ContainerState,
  type EquipmentAppearanceMap,
  type EquipmentMap,
  type NpcState,
  type OilRigEventState,
  type RemotePlayerState,
  type ResourceNodeState,
  type SelfPlayerState,
  type ServerMessage,
  type StructureState,
  type StructureType,
  type VehicleState,
  type WeatherState,
  type WorldEventInfo,
  type WorldInteractableState,
} from '../shared/types.ts';
import {
  BRIDGE_CENTER,
  BRIDGE_NORTH,
  getBiome,
  getRoadFactor,
  getTerrainHeight,
  getTerrainSlope,
  getWaterSurfaceAt,
  getWaterfallSites,
  MISSILE_SILO_POS,
  OIL_RIG_POS,
  WALL_HEIGHT,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
} from '../shared/world.ts';
import { soundEngine } from './audio.ts';
import { createMaterialBank, type MaterialBank } from './materials.ts';
import {
  BirdFlockSystem,
  createCharacterMesh,
  createContainerMesh,
  createHelicopterMesh,
  createStructureMesh,
  createVehicleMesh,
  GrassFieldRenderer,
  ResourceNodeRenderer,
  TerrainChunkManager,
  WaterSystem,
} from './models.ts';
import { buildWorldMonuments, type MonumentWorld } from './monuments.ts';
import { WorldEnvironmentRenderer } from './worldProps.ts';
import {
  loadControlsSettings,
  loadGraphicsSettings,
  loadSensitivitySettings,
  saveControlsSettings,
  saveGraphicsSettings,
  saveSensitivitySettings,
  type ControlsSettings,
  type GraphicsSettings,
  type SensitivitySettings,
} from './settings.ts';
import { FirstPersonViewmodel } from './viewmodel.ts';
import { CharacterRigInstance, preloadAllCharacterAssets } from './characters.ts';
import { DEFAULT_WORKSHOP_SKINS, type SkinFinishConfig, type WorkshopSkinDef } from '../shared/skins.ts';
import { disposeSkinMaterialCache } from './skinTextures.ts';

export interface InteractionPrompt {
  label: string;
  subLabel?: string;
  targetKind:
    | 'container'
    | 'structure'
    | 'node'
    | 'npc'
    | 'door'
    | 'upgrade'
    | 'interactable'
    | 'station'
    | 'vehicle'
    | 'locked_crate';
  targetId: string;
  structure?: StructureState;
  actionArg?: number;
}

export interface BuildGhostStatus {
  valid: boolean;
  reason?: string;
  type: StructureType;
}

export interface RadialMenuState {
  open: boolean;
  dx: number;
  dy: number;
}

export interface RenderStats {
  fps: number;
  drawCalls: number;
  triangles: number;
}

export interface GameClientCallbacks {
  onPromptChange: (prompt: InteractionPrompt | null) => void;
  onPointerLockChange: (locked: boolean) => void;
  onSendMove: (
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    headYawOffset: number,
    crouching: boolean,
    swimming: boolean,
  ) => void;
  onUseItem: (dirX: number, dirY: number, dirZ: number, originX: number, originY: number, originZ: number) => void;
  onReload: () => void;
  onInteract: (prompt: InteractionPrompt) => void;
  onPlaceStructure: (type: StructureType, x: number, y: number, z: number, rotY: number) => void;
  onBuildGhostStatus?: (status: BuildGhostStatus | null) => void;
  onRadialMenuChange?: (state: RadialMenuState) => void;
  onVehicleAction?: (
    action: 'enter' | 'exit' | 'refuel' | 'repair',
    vehicleId: string,
    pose?: { x: number; y: number; z: number; rotY: number; speed: number },
  ) => void;
  onVehicleDrive?: (vehicleId: string, x: number, y: number, z: number, rotY: number, speed: number) => void;
  onUnlockCrate?: (containerId: string) => void;
  onStats?: (stats: RenderStats) => void;
  onWeakspotHit?: (bonusQty: number) => void;
  onFreeLookChange?: (active: boolean) => void;
  onThirdPersonChange?: (active: boolean) => void;
}

interface FxTracer {
  mesh: THREE.Line;
  life: number;
}

interface FxBurst {
  mesh: THREE.Mesh;
  vel?: THREE.Vector3;
  life: number;
  maxLife: number;
  growSpeed: number;
}

interface WeakspotVisual {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  curPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  curYaw: number;
  targetYaw: number;
  spawnPop: number;
}

const _vec3 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _tmpPos = new THREE.Vector3();
const _camEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _projScreenMatrix = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _cullSphere = new THREE.Sphere();
const _dayColor = new THREE.Color(0x9bc0d9);
const _duskColor = new THREE.Color(0xd27a52);
const _nightColor = new THREE.Color(0x0b1220);
const _rainTint = new THREE.Color(0x5b6773);
const _skyCur = new THREE.Color();

function toEquipAppearance(eq?: EquipmentMap | null): EquipmentAppearanceMap {
  const out: EquipmentAppearanceMap = {};
  if (!eq) return out;
  for (const s of EQUIP_SLOTS) {
    out[s.key] = eq[s.key]?.itemId ?? null;
  }
  return out;
}

const CELL_SIZE = 16;
function cellKey(x: number, z: number): string {
  return `${Math.floor(x / CELL_SIZE)},${Math.floor(z / CELL_SIZE)}`;
}

function createWeakspotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);

  // Subtle dark bark halo ring for high legibility
  const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 58);
  grad.addColorStop(0, 'rgba(255, 65, 30, 0.42)');
  grad.addColorStop(0.6, 'rgba(220, 38, 38, 0.18)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);

  // Outer shadow outline of X
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(20, 10, 8, 0.88)';
  ctx.lineWidth = 24;
  ctx.beginPath();
  ctx.moveTo(28, 28);
  ctx.lineTo(100, 100);
  ctx.moveTo(100, 28);
  ctx.lineTo(28, 100);
  ctx.stroke();

  // Bright Rust crimson/orange X stroke
  ctx.strokeStyle = '#ff3b1f';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(28, 28);
  ctx.lineTo(100, 100);
  ctx.moveTo(100, 28);
  ctx.lineTo(28, 100);
  ctx.stroke();

  // Inner hot core
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(32, 32);
  ctx.lineTo(96, 96);
  ctx.moveTo(96, 32);
  ctx.lineTo(32, 96);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class GameClient {
  private container: HTMLElement;
  private callbacks: GameClientCallbacks;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private fxaaPass: ShaderPass | null = null;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private viewmodel: FirstPersonViewmodel;
  private bank: MaterialBank;
  private terrainChunks: TerrainChunkManager;
  private waterSystem: WaterSystem;
  private worldEnv: WorldEnvironmentRenderer;
  private birdFlocks: BirdFlockSystem;
  private nodeRenderer: ResourceNodeRenderer;
  private grassRenderer: GrassFieldRenderer;
  private waterfallSites = getWaterfallSites();

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private skyDome: THREE.Mesh;
  private skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uNightFactor: { value: number };
  };

  // Tree X-mark weakspot pool
  private weakspotTex: THREE.CanvasTexture;
  private weakspotGeo = new THREE.PlaneGeometry(0.54, 0.54);
  private weakspots = new Map<string, WeakspotVisual>();

  // Weather & dynamic local lights
  private rainPoints: THREE.Points;
  private rainGeo: THREE.BufferGeometry;
  private serverWeather: WeatherState = {
    type: 'clear',
    intensity: 0,
    windStrength: 0.25,
    windAngle: 0.6,
    fogDensity: 1,
  };
  private rainIntensity = 0;
  private curWindStrength = 0.25;
  private curFogMult = 1.0;
  private isUnderwater = false;
  private nextThunderAt = 0;
  private lightningFlash = 0;
  private furnaceLightPool: THREE.PointLight[] = [];
  private monumentLights: THREE.PointLight[] = [];

  public readonly isSoftwareGl: boolean;
  public readonly maxTextureSize: number;
  private graphics: GraphicsSettings;
  private controls: ControlsSettings;
  private sensitivity: SensitivitySettings;
  private frameId = 0;
  private disposed = false;

  // Spatial Indices & Entity Maps
  private monumentWorld!: MonumentWorld;
  private interactablesById = new Map<string, WorldInteractableState>();
  private prevElevatorY = new Map<string, number>();
  private nodesById = new Map<string, ResourceNodeState>();
  private nodeGrid = new Map<string, ResourceNodeState[]>();
  private structureMeshes = new Map<string, { group: THREE.Group; state: StructureState }>();
  private structureGrid = new Map<string, StructureState[]>();
  private containerMeshes = new Map<string, { group: THREE.Group; state: ContainerState }>();
  private vehicleMeshes = new Map<
    string,
    { group: THREE.Group; state: VehicleState; targetPos: THREE.Vector3; targetRotY: number }
  >();
  private eventBeacons = new Map<string, THREE.Group>();
  private oilRigState: OilRigEventState | null = null;
  private oilRigHeliGroup: THREE.Group | null = null;
  private oilRigHeliTargetPos = new THREE.Vector3();
  private oilRigHeliTargetYaw = 0;
  private lastRenderStats: RenderStats = { fps: 60, drawCalls: 0, triangles: 0 };
  private remoteMeshes = new Map<
    string,
    { rig: CharacterRigInstance; state: RemotePlayerState; targetPos: THREE.Vector3; prevPos: THREE.Vector3; deadAt: number }
  >();
  private localRig: CharacterRigInstance | null = null;
  private thirdPerson = false;
  private lastLocalActionTime = 0;
  private lastLocalActionType: 'swing' | 'shoot' | 'none' = 'none';
  private npcMeshes = new Map<string, { group: THREE.Group; state: NpcState; targetPos: THREE.Vector3; lastGrowlAt: number }>();
  private tracers: FxTracer[] = [];
  private bursts: FxBurst[] = [];

  private fxBurstGeo = new THREE.SphereGeometry(0.75, 10, 10);
  private fxSparkGeo = new THREE.OctahedronGeometry(0.14, 0);

  // Local player physics + FreeLook state
  public playerPos = new THREE.Vector3(0, 10, 0);
  private playerVel = new THREE.Vector3(0, 0, 0);
  public yaw = 0;
  public pitch = 0;
  private isFreeLooking = false;
  private freeLookYawOffset = 0;
  private freeLookPitchOffset = 0;

  private onGround = false;
  private inWater = false;
  private eyeHeight = 1.68;
  private keys = new Set<string>();
  private mouseDownLeft = false;
  private mouseDownRight = false;
  private lastFootstepAt = 0;
  private lastMoveSendAt = 0;
  private lastVehicleDriveSendAt = 0;
  private lastCullYaw = 0;
  private lastCullPitch = 0;
  private currentVehicleSpeed = 0;
  private currentVehicleSteer = 0;
  private pendingVehicleExitId: string | null = null;
  private pendingVehicleExitAt = 0;
  private coastingVehicleSpeeds = new Map<string, number>();
  private lastFireAt = 0;
  private lastAmbientAt = 0;
  private lastLodUpdateAt = 0;
  private screenShake = 0;
  private timeOfDay = 0.35;
  private lastEquippedItemId: string | null = null;
  private wasBowDrawing = false;

  private fpsFrames = 0;
  private fpsWindowStart = performance.now();
  private lastRenderTick = performance.now();

  // Building preview + radial menu state
  public selectedBuildType: StructureType = 'foundation';
  private buildRotIndex = 0;
  private ghostGroup: THREE.Group | null = null;
  private ghostType: StructureType | null = null;
  private ghostValid = false;
  private ghostPos = new THREE.Vector3();
  private ghostRotY = 0;
  private lastGhostStatusKey = '';
  private radialOpen = false;
  private radialDx = 0;
  private radialDy = 0;

  private selfState: SelfPlayerState | null = null;
  private currentPrompt: InteractionPrompt | null = null;
  private lastPromptCheckAt = 0;
  public uiBlocking = false;
  private workshopSkins = new Map<string, SkinFinishConfig>();
  private resolveSkinFinish = (skinId: string): SkinFinishConfig | null => this.workshopSkins.get(skinId) ?? null;

  constructor(container: HTMLElement, callbacks: GameClientCallbacks, opts?: { deferBuild?: boolean }) {
    this.container = container;
    this.callbacks = callbacks;

    let software = true;
    let maxTex = 4096;
    const probeGl = document.createElement('canvas').getContext('webgl2');
    if (probeGl) {
      const ext = probeGl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER;
      const gpu = String(probeGl.getParameter(param));
      maxTex = Number(probeGl.getParameter(probeGl.MAX_TEXTURE_SIZE)) || 4096;
      software = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      probeGl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.isSoftwareGl = software;
    this.maxTextureSize = maxTex;

    this.graphics = loadGraphicsSettings(this.isSoftwareGl);
    this.controls = loadControlsSettings();
    this.sensitivity = loadSensitivitySettings();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && this.graphics.antiAliasing === 'msaa',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.graphics.shadowQuality !== 'off';
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bc0d9);
    this.fog = new THREE.FogExp2(0x9bc0d9, 0.0022);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(this.sensitivity.fov, w / h, 0.08, Math.max(1250, this.graphics.drawDistance + 400));
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Atmospheric Sky Dome
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color(0x3b7ab8) },
      uHorizonColor: { value: new THREE.Color(0x9bc0d9) },
      uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.4).normalize() },
      uNightFactor: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform float uNightFactor;
        varying vec3 vWorldDir;
        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y * 1.15, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.65));
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          col += vec3(1.0, 0.85, 0.62) * pow(sunDot, 220.0) * 1.8 * (1.0 - uNightFactor * 0.85);
          col += vec3(1.0, 0.72, 0.45) * pow(sunDot, 12.0) * 0.25 * (1.0 - uNightFactor);
          if (uNightFactor > 0.15 && d.y > 0.05) {
            float star = step(0.9965, hash(floor(d * 220.0)));
            col += vec3(star * uNightFactor * 0.85);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(920, 20, 14), skyMat);
    this.skyDome.frustumCulled = false;
    this.scene.add(this.skyDome);

    this.hemiLight = new THREE.HemisphereLight(0xbbe0ff, 0x4f4739, 0.68);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 1.45);
    this.sunLight.position.set(140, 220, 90);
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    for (let i = 0; i < 4; i++) {
      const fl = new THREE.PointLight(0xff7b2e, 0, 18, 1.6);
      fl.visible = false;
      this.scene.add(fl);
      this.furnaceLightPool.push(fl);
    }

    const maxRain = 900;
    const rainPos = new Float32Array(maxRain * 3);
    for (let i = 0; i < maxRain; i++) {
      rainPos[i * 3] = (Math.random() - 0.5) * 44;
      rainPos[i * 3 + 1] = Math.random() * 24;
      rainPos[i * 3 + 2] = (Math.random() - 0.5) * 44;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    const rainMat = new THREE.PointsMaterial({
      color: 0xaec6d9,
      size: 0.14,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.rainPoints = new THREE.Points(this.rainGeo, rainMat);
    this.rainPoints.visible = false;
    this.rainPoints.frustumCulled = false;
    this.scene.add(this.rainPoints);

    this.weakspotTex = createWeakspotTexture();

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const targetAniso = Math.min(maxAniso, this.graphics.anisotropicFiltering || 8);
    this.bank = createMaterialBank(targetAniso, this.graphics.textureQuality);
    for (const sk of DEFAULT_WORKSHOP_SKINS) {
      this.workshopSkins.set(sk.id, sk.finish);
    }
    this.viewmodel = new FirstPersonViewmodel(this.bank);
    this.camera.add(this.viewmodel.root);

    this.terrainChunks = new TerrainChunkManager(this.bank, Boolean(opts?.deferBuild));
    this.waterSystem = new WaterSystem(this.bank);
    this.scene.add(this.terrainChunks.root, this.waterSystem.root);

    this.nodeRenderer = new ResourceNodeRenderer(this.bank);
    this.scene.add(this.nodeRenderer.root);

    this.grassRenderer = new GrassFieldRenderer();
    this.scene.add(this.grassRenderer.root);

    this.worldEnv = new WorldEnvironmentRenderer(this.bank);
    this.scene.add(this.worldEnv.root);

    this.birdFlocks = new BirdFlockSystem();
    this.scene.add(this.birdFlocks.root);

    this.monumentWorld = buildWorldMonuments(this.scene, this.bank, []);
    this.monumentLights = this.monumentWorld.lights;

    this.applyGraphicsSettings(this.graphics, false);

    if (!opts?.deferBuild) {
      if (!this.isSoftwareGl) {
        this.renderer.compile(this.scene, this.camera);
      }
      preloadAllCharacterAssets().catch(() => {});
    }

    this.bindEvents();
    this.startRenderLoop();
  }

  public getRenderStats(): RenderStats {
    return { ...this.lastRenderStats };
  }

  public async initWorldStaged(
    welcome: Extract<ServerMessage, { type: 'welcome' }>,
    onProgress: (stageIndex: number, loaded: number, total: number) => void,
    signal?: AbortSignal,
  ) {
    const yieldFrame = () => new Promise<void>((r) => setTimeout(r, 0));

    // Stage 3: Map Terrain Chunks
    const totalChunks = this.terrainChunks.totalChunks;
    onProgress(3, 0, totalChunks);
    await yieldFrame();
    while (!signal?.aborted && !this.disposed) {
      const { built, total, done } = this.terrainChunks.buildNextBatch(4);
      onProgress(3, built, total);
      await yieldFrame();
      if (done) break;
    }
    if (signal?.aborted || this.disposed) return;

    // Stage 4: World Objects (nodes, structures, containers, interactables)
    const nodes = welcome.nodes || [];
    const structures = welcome.structures || [];
    const containers = welcome.containers || [];
    const interactables = welcome.interactables || [];
    const totalObjects = Math.max(1, nodes.length + structures.length + containers.length + interactables.length);
    let loadedObjects = 0;

    onProgress(4, 0, totalObjects);
    await yieldFrame();
    if (signal?.aborted || this.disposed) return;

    this.syncNodes(nodes);
    loadedObjects += nodes.length;
    onProgress(4, loadedObjects, totalObjects);
    await yieldFrame();
    if (signal?.aborted || this.disposed) return;

    const batchSize = 120;
    for (let i = 0; i < structures.length; i += batchSize) {
      if (signal?.aborted || this.disposed) return;
      const slice = structures.slice(i, i + batchSize);
      for (const s of slice) this.upsertStructure(s, true);
      loadedObjects += slice.length;
      onProgress(4, loadedObjects, totalObjects);
      await yieldFrame();
    }

    for (let i = 0; i < containers.length; i += batchSize) {
      if (signal?.aborted || this.disposed) return;
      const slice = containers.slice(i, i + batchSize);
      for (const c of slice) this.upsertContainer(c);
      loadedObjects += slice.length;
      onProgress(4, loadedObjects, totalObjects);
      await yieldFrame();
    }

    if (interactables.length > 0) {
      this.syncInteractables(interactables);
      loadedObjects += interactables.length;
      onProgress(4, loadedObjects, totalObjects);
      await yieldFrame();
    }
    if (signal?.aborted || this.disposed) return;

    // Stage 5: Players, Vehicles & 3D Character Rigs
    const vehicles = welcome.vehicles || [];
    const playerStageTotal = Math.max(1, vehicles.length + 1);
    onProgress(5, 0, playerStageTotal);
    this.syncVehicles(vehicles);
    onProgress(5, vehicles.length, playerStageTotal);
    await preloadAllCharacterAssets().catch(() => {});
    if (signal?.aborted || this.disposed) return;
    onProgress(5, playerStageTotal, playerStageTotal);
    await yieldFrame();

    // Stage 6: World Preparation & Shader Compile
    onProgress(6, 0, 3);
    this.syncSelf(welcome.self, true);
    this.setTimeOfDay(welcome.timeOfDay);
    if (welcome.weather) this.setWeather(welcome.weather);
    this.syncEvents(welcome.events || []);
    onProgress(6, 1, 3);
    this.terrainChunks.updateVisibility(this.playerPos.x, this.playerPos.z, this.graphics.drawDistance);
    this.monumentWorld.updateVisibility(this.playerPos.x, this.playerPos.z, this.graphics.drawDistance);
    this.nodeRenderer.updateLodVisibility(this.playerPos.x, this.playerPos.z, this.graphics.drawDistance);
    this.worldEnv.updateVisibility(this.playerPos.x, this.playerPos.z, this.graphics.drawDistance);
    onProgress(6, 2, 3);
    await yieldFrame();
    if (signal?.aborted || this.disposed) return;

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    soundEngine.unlockAndPreload();
    onProgress(6, 3, 3);
    await yieldFrame();
  }

  public getGraphicsSettings(): GraphicsSettings {
    return { ...this.graphics };
  }

  public getControlsSettings(): ControlsSettings {
    return { ...this.controls };
  }

  public getSensitivitySettings(): SensitivitySettings {
    return { ...this.sensitivity };
  }

  public applyControlsSettings(next: ControlsSettings, persist = true) {
    this.controls = { ...next };
    if (persist) saveControlsSettings(this.controls);
  }

  public applySensitivitySettings(next: SensitivitySettings, persist = true) {
    this.sensitivity = { ...next };
    if (persist) saveSensitivitySettings(this.sensitivity);
    this.camera.fov = this.sensitivity.fov;
    this.camera.updateProjectionMatrix();
  }

  private rebuildPostProcessing() {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.fxaaPass = null;
    }
    this.renderer.toneMappingExposure = this.graphics.brightness ?? 1.08;
    if (this.isSoftwareGl || !this.graphics.postProcessing) {
      return;
    }

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1) * this.graphics.resolutionScale;

    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);

    composer.addPass(new RenderPass(this.scene, this.camera));

    if (this.graphics.ambientOcclusion) {
      const ssao = new SSAOPass(this.scene, this.camera, w, h);
      ssao.kernelRadius = 1.25;
      ssao.minDistance = 0.00015;
      ssao.maxDistance = 0.0042;
      composer.addPass(ssao);
    }

    if (this.graphics.effectsQuality !== 'low' && this.graphics.shaderQuality !== 'low') {
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        this.graphics.effectsQuality === 'high' ? 0.16 : 0.1,
        0.3,
        0.92,
      );
      composer.addPass(bloom);
    }

    composer.addPass(new OutputPass());

    if (this.graphics.antiAliasing === 'fxaa') {
      const fxaa = new ShaderPass(FXAAShader);
      fxaa.material.uniforms.resolution.value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
      composer.addPass(fxaa);
      this.fxaaPass = fxaa;
    }

    this.composer = composer;
  }

  public applyGraphicsSettings(next: GraphicsSettings, persist = true) {
    const prevTex = this.graphics.textureQuality;
    const prevAniso = this.graphics.anisotropicFiltering;
    const prevPost = this.graphics.postProcessing;
    const prevAo = this.graphics.ambientOcclusion;
    const prevAa = this.graphics.antiAliasing;
    const prevFx = this.graphics.effectsQuality;
    const prevShader = this.graphics.shaderQuality;
    const prevRes = this.graphics.resolutionScale;
    const prevDist = this.graphics.drawDistance;

    this.graphics = { ...next };
    if (persist) saveGraphicsSettings(this.graphics);

    // Brightness & shader tone mapping
    this.renderer.toneMapping =
      this.graphics.shaderQuality === 'low' ? THREE.LinearToneMapping : THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.graphics.brightness ?? 1.08;

    // Fullscreen toggle if requested by user click
    if (typeof document !== 'undefined') {
      const isFs = Boolean(document.fullscreenElement);
      const wantFs = next.fullscreen || next.displayMode === 'fullscreen';
      if (wantFs && !isFs && this.container.requestFullscreen) {
        this.container.requestFullscreen().catch(() => {});
      } else if (!wantFs && isFs && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    }

    this.camera.far = Math.max(1250, this.graphics.drawDistance + 400);
    this.camera.updateProjectionMatrix();

    // Resolution Scale
    const baseDpr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    const targetPr = Math.max(0.5, Math.min(2.25, baseDpr * this.graphics.resolutionScale));
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : targetPr);
    if (prevRes !== this.graphics.resolutionScale) {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.renderer.setSize(w, h, false);
    }

    // Shadows & Lighting Quality
    const shadowEnabled = !this.isSoftwareGl && this.graphics.shadowQuality !== 'off';
    this.renderer.shadowMap.enabled = shadowEnabled;
    this.sunLight.castShadow = shadowEnabled;
    const smSize =
      this.graphics.shadowQuality === 'high' ? 2048 : this.graphics.shadowQuality === 'medium' ? 1024 : 512;
    if (this.sunLight.shadow.mapSize.width !== smSize) {
      this.sunLight.shadow.mapSize.set(smSize, smSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    const frustumD = Math.max(
      70,
      Math.min(240, this.graphics.shadowDistance || (this.graphics.shadowQuality === 'high' ? 175 : 130)),
    );
    this.sunLight.shadow.camera.left = -frustumD;
    this.sunLight.shadow.camera.right = frustumD;
    this.sunLight.shadow.camera.top = frustumD;
    this.sunLight.shadow.camera.bottom = -frustumD;
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 520;
    this.sunLight.shadow.camera.updateProjectionMatrix();

    // Lighting quality scales local point lights & environment feel
    const lightRangeScale = this.graphics.lightingQuality === 'low' ? 0.55 : this.graphics.lightingQuality === 'medium' ? 0.8 : 1.0;
    this.furnaceLightPool.forEach((fl) => {
      fl.distance = 18 * lightRangeScale;
    });
    for (const ml of this.monumentLights) {
      if (ml.userData.baseDist === undefined) ml.userData.baseDist = ml.distance;
      ml.distance = (ml.userData.baseDist as number) * lightRangeScale;
    }

    // Vegetation & Water & Environment effects quality
    this.grassRenderer.applyQuality(this.graphics.vegetationQuality);
    this.worldEnv.applyQuality(this.graphics.vegetationQuality);
    this.waterSystem.setQuality(this.graphics.waterQuality || 'high');
    this.birdFlocks.root.visible = this.graphics.envEffectsEnabled !== false;

    // Rain particle count by effects quality & particles toggle
    const rainCount = !this.graphics.particlesEnabled
      ? 0
      : this.graphics.effectsQuality === 'high'
        ? 900
        : this.graphics.effectsQuality === 'medium'
          ? 420
          : 0;
    this.rainGeo.setDrawRange(0, rainCount);

    // Rebuild PBR materials if texture resolution or anisotropic filtering changed
    if (prevTex !== this.graphics.textureQuality || prevAniso !== this.graphics.anisotropicFiltering) {
      const oldBank = this.bank;
      const targetAniso = Math.min(
        this.renderer.capabilities.getMaxAnisotropy(),
        this.graphics.anisotropicFiltering || 8,
      );
      this.bank = createMaterialBank(targetAniso, this.graphics.textureQuality);
      this.terrainChunks.updateMaterial(this.bank.terrain);
      this.waterSystem.updateMaterials(this.bank);
      this.waterSystem.setQuality(this.graphics.waterQuality || 'high');
      this.nodeRenderer.updateMaterials(this.bank);
      this.worldEnv.updateMaterials(this.bank);
      this.viewmodel.updateMaterials(this.bank);
      for (const entry of this.remoteMeshes.values()) {
        entry.rig.setBank(this.bank);
      }
      this.localRig?.setBank(this.bank);
      for (const s of Array.from(this.structureMeshes.values())) {
        this.upsertStructure(s.state, true);
      }
      oldBank.dispose();
    }

    if (
      !this.composer ||
      prevPost !== this.graphics.postProcessing ||
      prevAo !== this.graphics.ambientOcclusion ||
      prevAa !== this.graphics.antiAliasing ||
      prevFx !== this.graphics.effectsQuality ||
      prevShader !== this.graphics.shaderQuality ||
      prevRes !== this.graphics.resolutionScale ||
      prevDist !== this.graphics.drawDistance
    ) {
      this.rebuildPostProcessing();
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('contextmenu', this.onContextMenu);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
  }

  public requestPointerLock() {
    if (this.disposed) return;
    soundEngine.unlockAndPreload();
    try {
      this.renderer.domElement.requestPointerLock();
    } catch {
      // ignore
    }
  }

  public exitPointerLock() {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
  }

  private releaseFreeLook() {
    if (this.isFreeLooking) {
      this.isFreeLooking = false;
      this.callbacks.onFreeLookChange?.(false);
    }
  }

  private closeRadialMenu(commitSelection: boolean) {
    if (!this.radialOpen) return;
    if (commitSelection) {
      const hovered = getRadialHoveredBuildType(this.radialDx, this.radialDy);
      if (hovered) {
        this.selectedBuildType = hovered;
        this.buildRotIndex = 0;
        soundEngine.playEquip();
      }
    }
    this.radialOpen = false;
    this.radialDx = 0;
    this.radialDy = 0;
    this.callbacks.onRadialMenuChange?.({ open: false, dx: 0, dy: 0 });
  }

  public setSelectedBuildType(type: StructureType) {
    this.selectedBuildType = type;
    this.buildRotIndex = 0;
  }

  public getSelectedBuildType(): StructureType {
    return this.selectedBuildType;
  }

  private onWindowBlur = () => {
    this.keys.clear();
    this.mouseDownLeft = false;
    this.mouseDownRight = false;
    this.closeRadialMenu(false);
    this.releaseFreeLook();
  };

  private onPointerLockChange = () => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    if (!locked) {
      this.keys.clear();
      this.mouseDownLeft = false;
      this.mouseDownRight = false;
      this.closeRadialMenu(false);
      this.releaseFreeLook();
    }
    this.callbacks.onPointerLockChange(locked);
  };

  private onResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      const dpr = Math.min(2, window.devicePixelRatio || 1) * this.graphics.resolutionScale;
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      if (this.fxaaPass) {
        this.fxaaPass.material.uniforms.resolution.value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
      }
    }
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'Escape' && this.radialOpen) {
      e.preventDefault();
      this.mouseDownRight = false;
      this.closeRadialMenu(false);
      return;
    }
    if (this.uiBlocking) return;
    const locked = document.pointerLockElement === this.renderer.domElement;

    // Riding vehicle hotkeys
    const ridingId = this.selfState?.ridingVehicleId;
    if (ridingId && this.pendingVehicleExitId !== ridingId && locked) {
      if (e.code === this.controls.interact) {
        const vehEntry = this.vehicleMeshes.get(ridingId);
        let exitPose: { x: number; y: number; z: number; rotY: number; speed: number } | undefined;
        if (vehEntry) {
          const vx = vehEntry.group.position.x;
          const vy = vehEntry.group.position.y;
          const vz = vehEntry.group.position.z;
          const vRotY = vehEntry.group.rotation.y;
          const spd = this.currentVehicleSpeed;
          exitPose = { x: vx, y: vy, z: vz, rotY: vRotY, speed: spd };
          this.coastingVehicleSpeeds.set(ridingId, spd);
          vehEntry.state = { ...vehEntry.state, driverId: null, driverName: null, speed: spd, x: vx, y: vy, z: vz, rotY: vRotY };
          vehEntry.targetPos.set(vx, vy, vz);
          vehEntry.targetRotY = vRotY;
          this.callbacks.onVehicleDrive?.(ridingId, vx, vy, vz, vRotY, spd);

          // Find same collision-free side-exit position locally for zero-snap transition
          const cos = Math.cos(vRotY);
          const sin = Math.sin(vRotY);
          const fwdX = -sin;
          const fwdZ = -cos;
          const candidates: [number, number][] = [
            [cos * 2.15, -sin * 2.15],
            [-cos * 2.15, sin * 2.15],
            [cos * 1.9 - fwdX * 1.5, -sin * 1.9 - fwdZ * 1.5],
            [-cos * 1.9 - fwdX * 1.5, sin * 1.9 - fwdZ * 1.5],
            [-fwdX * 2.7, -fwdZ * 2.7],
            [cos * 1.55, -sin * 1.55],
            [-cos * 1.55, sin * 1.55],
          ];
          let placed = false;
          for (const [ox, oz] of candidates) {
            const cx = THREE.MathUtils.clamp(vx + ox, -WORLD_HALF_SIZE + 12, WORLD_HALF_SIZE - 12);
            const cz = THREE.MathUtils.clamp(vz + oz, -WORLD_HALF_SIZE + 12, WORLD_HALF_SIZE - 12);
            const cy = Math.max(WATER_LEVEL + 0.12, this.getFloorHeightAt(cx, vy + 0.8, cz));
            if (!this.collidesHorizontally(cx, cy, cz, 0.42, ridingId)) {
              this.playerPos.set(cx, cy, cz);
              placed = true;
              break;
            }
          }
          if (!placed) {
            this.playerPos.set(vx, Math.max(vy + 0.8, this.getFloorHeightAt(vx, vy + 1.0, vz)), vz);
          }
          this.playerVel.set(
            fwdX * THREE.MathUtils.clamp(spd * 0.25, -2.5, 4.0),
            0,
            fwdZ * THREE.MathUtils.clamp(spd * 0.25, -2.5, 4.0),
          );
          this.onGround = true;
        }
        this.pendingVehicleExitId = ridingId;
        this.pendingVehicleExitAt = performance.now();
        this.currentVehicleSpeed = 0;
        this.currentVehicleSteer = 0;
        this.callbacks.onVehicleAction?.('exit', ridingId, exitPose);
        return;
      }
      if (e.code === 'KeyF') {
        this.callbacks.onVehicleAction?.('refuel', ridingId);
        return;
      }
      if (e.code === 'KeyX') {
        this.callbacks.onVehicleAction?.('repair', ridingId);
        return;
      }
    }

    if (e.code === this.controls.freelook && locked) {
      e.preventDefault();
      if (!this.isFreeLooking) {
        this.isFreeLooking = true;
        this.callbacks.onFreeLookChange?.(true);
      }
    }
    this.keys.add(e.code);

    if (e.code === 'KeyV' || e.code === 'F5') {
      if (e.code === 'F5') e.preventDefault();
      this.toggleThirdPerson();
      return;
    }

    if (e.code === this.controls.rotateBuild) {
      const held = this.getHeldItemId();
      if (held === 'building_plan' || (held && ITEMS[held]?.deployStructureType)) {
        this.buildRotIndex = (this.buildRotIndex + 1) % 12;
      }
    } else if (e.code === this.controls.reload) {
      const held = this.getHeldItemId();
      if (held === 'building_plan' || (held && ITEMS[held]?.deployStructureType)) {
        this.buildRotIndex = (this.buildRotIndex + 1) % 12;
      } else if (held && ITEMS[held]?.isRanged) {
        const def = ITEMS[held];
        soundEngine.playReload(held);
        this.viewmodel.triggerReload(def.reloadTime || 1.4);
        this.callbacks.onReload();
      }
    } else if (e.code === this.controls.interact) {
      if (this.currentPrompt) {
        this.viewmodel.triggerInteract();
        if (this.currentPrompt.targetKind === 'node') {
          soundEngine.playPickup();
        } else if (this.currentPrompt.targetKind === 'vehicle') {
          this.callbacks.onVehicleAction?.('enter', this.currentPrompt.targetId);
          return;
        } else if (this.currentPrompt.targetKind === 'locked_crate') {
          this.callbacks.onUnlockCrate?.(this.currentPrompt.targetId);
          return;
        }
        this.callbacks.onInteract(this.currentPrompt);
      }
    }
  };

  public toggleThirdPerson(force?: boolean) {
    const next = typeof force === 'boolean' ? force : !this.thirdPerson;
    if (this.thirdPerson === next) return;
    this.thirdPerson = next;
    this.callbacks.onThirdPersonChange?.(next);
  }

  public isThirdPersonActive(): boolean {
    return this.thirdPerson;
  }

  private ensureLocalRig(charId: CharacterModelId) {
    if (this.localRig && this.localRig.characterId === charId) return;
    if (this.localRig) {
      this.scene.remove(this.localRig.root);
      this.localRig.dispose();
      this.localRig = null;
    }
    const rig = new CharacterRigInstance(charId, this.bank);
    rig.root.visible = this.thirdPerson;
    this.scene.add(rig.root);
    this.localRig = rig;
  }

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
    if (e.code === this.controls.freelook) {
      this.releaseFreeLook();
    }
  };

  private onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement !== this.renderer.domElement) return;
    if (this.radialOpen) {
      this.radialDx = THREE.MathUtils.clamp(this.radialDx + e.movementX, -220, 220);
      this.radialDy = THREE.MathUtils.clamp(this.radialDy + e.movementY, -220, 220);
      this.callbacks.onRadialMenuChange?.({ open: true, dx: this.radialDx, dy: this.radialDy });
      return;
    }

    const heldId = this.getHeldItemId();
    const isAiming = this.mouseDownRight && Boolean(heldId && ITEMS[heldId]?.isRanged);

    let sens = 0.0022 * this.sensitivity.mouseSensitivity;
    if (isAiming) {
      if (heldId === 'bolt_sniper') {
        sens = 0.0022 * this.sensitivity.mouseSensitivity * this.sensitivity.adsMultiplier * this.sensitivity.scopeSensitivity;
      } else {
        sens = 0.0022 * this.sensitivity.adsSensitivity * this.sensitivity.adsMultiplier;
      }
    }

    const ySign = this.sensitivity.invertY ? -1 : 1;
    const dx = e.movementX * sens;
    const dy = e.movementY * sens * ySign;

    if (this.isFreeLooking) {
      // 360-degree horizontal FreeLook around body orientation + smooth vertical freedom
      this.freeLookYawOffset -= dx;
      while (this.freeLookYawOffset > Math.PI) this.freeLookYawOffset -= Math.PI * 2;
      while (this.freeLookYawOffset < -Math.PI) this.freeLookYawOffset += Math.PI * 2;
      this.freeLookPitchOffset =
        THREE.MathUtils.clamp(this.pitch + this.freeLookPitchOffset - dy, -Math.PI * 0.48, Math.PI * 0.48) - this.pitch;
    } else {
      this.yaw -= dx;
      this.pitch = THREE.MathUtils.clamp(this.pitch - dy, -Math.PI * 0.48, Math.PI * 0.48);
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.uiBlocking) return;
    soundEngine.unlockAndPreload();
    if (document.pointerLockElement !== this.renderer.domElement) {
      if (e.target === this.renderer.domElement) {
        this.requestPointerLock();
      }
      return;
    }
    if (e.button === 0) {
      if (this.radialOpen) return;
      this.mouseDownLeft = true;
      this.tryPrimaryAction(true);
    } else if (e.button === 2) {
      this.mouseDownRight = true;
      const held = this.getHeldItemId();
      if (held === 'building_plan') {
        this.radialOpen = true;
        this.radialDx = 0;
        this.radialDy = 0;
        this.callbacks.onRadialMenuChange?.({ open: true, dx: 0, dy: 0 });
      } else if (held && ITEMS[held]?.deployStructureType) {
        this.buildRotIndex = (this.buildRotIndex + 1) % 12;
      }
    }
  };

  private onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) this.mouseDownLeft = false;
    if (e.button === 2) {
      this.mouseDownRight = false;
      this.closeRadialMenu(true);
    }
  };

  private onContextMenu = (e: MouseEvent) => {
    if (e.target === this.renderer.domElement) e.preventDefault();
  };

  private getHeldItemId(): string | null {
    if (!this.selfState) return null;
    return this.selfState.hotbar[this.selfState.selectedHotbar]?.itemId || null;
  }

  private tryPrimaryAction(isInitialClick: boolean) {
    if (!this.selfState || !this.selfState.alive) return;
    const heldId = this.getHeldItemId();
    if (!heldId) return;
    const def = ITEMS[heldId];
    if (!def) return;

    const isAuto =
      heldId === 'assault_rifle' || heldId === 'smg' || heldId === 'lr300' || heldId === 'mp5';
    if (!isInitialClick && !isAuto) return;

    const now = performance.now();
    const cooldownMs = (def.fireRate || 0.5) * 1000;
    if (now - this.lastFireAt < cooldownMs) return;

    // Building placement
    if (heldId === 'building_plan' || def.deployStructureType) {
      if (!isInitialClick) return;
      const targetType = def.deployStructureType || this.selectedBuildType;
      if (this.ghostValid) {
        this.lastFireAt = now;
        soundEngine.playPlaceStructure(targetType);
        this.viewmodel.triggerBuild();
        this.callbacks.onPlaceStructure(
          targetType,
          this.ghostPos.x,
          this.ghostPos.y,
          this.ghostPos.z,
          this.ghostRotY,
        );
      }
      return;
    }

    // Hammer repair / upgrade trigger
    if (heldId === 'hammer') {
      if (!isInitialClick) return;
      if (this.currentPrompt?.structure) {
        this.lastFireAt = now;
        this.viewmodel.triggerSwing();
        this.callbacks.onInteract({
          ...this.currentPrompt,
          targetKind: 'upgrade',
        });
      }
      return;
    }

    // Combat / Harvest / Consumable
    this.lastFireAt = now;
    this.camera.getWorldDirection(_dir);
    this.callbacks.onUseItem(
      _dir.x,
      _dir.y,
      _dir.z,
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
    );

    if (def.isMelee) {
      this.viewmodel.triggerSwing();
      this.lastLocalActionTime = Date.now();
      this.lastLocalActionType = 'swing';
    } else if (def.isRanged) {
      const stack = this.selfState.hotbar[this.selfState.selectedHotbar];
      if ((stack?.ammo ?? 0) > 0) {
        if (def.id === 'hunting_bow') {
          this.wasBowDrawing = false;
        }
        this.viewmodel.triggerShoot(def.recoil || 0.05);
        this.lastLocalActionTime = Date.now();
        this.lastLocalActionType = 'shoot';
        this.pitch = Math.min(Math.PI * 0.48, this.pitch + (def.recoil || 0.03) * 0.65);
        this.screenShake = Math.max(this.screenShake, (def.recoil || 0.03) * 0.4);
        soundEngine.playWeaponFire(def.id);
        this.birdFlocks.scatterNear(this.playerPos.x, this.playerPos.z);
      }
    }
  }

  public syncSelf(self: SelfPlayerState, snapPosition = false) {
    const prevAlive = this.selfState?.alive;
    const prevRiding = this.selfState?.ridingVehicleId;
    const nowPerf = performance.now();
    const waitExitConfirm =
      Boolean(this.pendingVehicleExitId) &&
      self.ridingVehicleId === this.pendingVehicleExitId &&
      nowPerf - this.pendingVehicleExitAt < 1200;

    if (!self.ridingVehicleId) {
      this.pendingVehicleExitId = null;
    }

    this.selfState = waitExitConfirm ? { ...self, ridingVehicleId: null } : self;
    const heldId = this.getHeldItemId();
    if (heldId !== this.lastEquippedItemId) {
      if (this.lastEquippedItemId !== null && heldId) {
        soundEngine.playEquip();
      }
      this.lastEquippedItemId = heldId;
      this.wasBowDrawing = false;
      this.viewmodel.setBowState(0, true);
      if (heldId !== 'building_plan' && this.radialOpen) {
        this.closeRadialMenu(false);
      }
    }
    const chestArmorId = self.equipment?.chest?.itemId || self.armorSlot?.itemId || null;
    const gloveArmorId = self.equipment?.gloves?.itemId || null;
    this.viewmodel.setEquippedSkins(self.equippedSkins, this.resolveSkinFinish);
    this.viewmodel.setAppearance(self.characterId || DEFAULT_CHARACTER_ID, chestArmorId, gloveArmorId);
    this.viewmodel.setItem(heldId);
    if (this.thirdPerson || this.localRig) {
      this.ensureLocalRig(self.characterId || DEFAULT_CHARACTER_ID);
    }

    if (waitExitConfirm) {
      return;
    }

    const distToServer = Math.hypot(self.x - this.playerPos.x, self.z - this.playerPos.z);
    if (
      snapPosition ||
      (prevAlive === false && self.alive) ||
      (!self.ridingVehicleId && distToServer > (prevRiding ? 6.5 : 20))
    ) {
      this.playerPos.set(self.x, self.y, self.z);
      this.playerVel.set(0, 0, 0);
    } else if (prevRiding && !self.ridingVehicleId && distToServer > 2.2) {
      // Gently align only if server chose a markedly different safe spot (e.g. obstacle pushout)
      this.playerPos.set(self.x, self.y, self.z);
    }
  }

  private syncWeakspotVisual(n: ResourceNodeState) {
    if (n.type !== 'tree' || !n.alive || !n.weakspotActive) {
      const existing = this.weakspots.get(n.id);
      if (existing) {
        this.scene.remove(existing.group);
        existing.mat.dispose();
        this.weakspots.delete(n.id);
      }
      return;
    }

    const worldAng = n.rotY + (n.weakspotAngle ?? 0);
    const lh = n.weakspotHeight ?? 1.45;
    // Matches sculpted lower trunk radius formula (r = 0.36 * (1 - 0.12*y)) plus crisp surface offset
    const surfR = (0.36 * (1 - 0.12 * lh) + 0.035) * n.scale;
    const tx = n.x + Math.sin(worldAng) * surfR;
    const ty = n.y + lh * n.scale;
    const tz = n.z + Math.cos(worldAng) * surfR;

    let vis = this.weakspots.get(n.id);
    if (!vis) {
      const group = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({
        map: this.weakspotTex,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      const decal = new THREE.Mesh(this.weakspotGeo, mat);
      group.add(decal);
      group.position.set(tx, ty, tz);
      group.rotation.y = worldAng;
      this.scene.add(group);
      vis = {
        group,
        mat,
        curPos: new THREE.Vector3(tx, ty, tz),
        targetPos: new THREE.Vector3(tx, ty, tz),
        curYaw: worldAng,
        targetYaw: worldAng,
        spawnPop: 1.0,
      };
      this.weakspots.set(n.id, vis);
    } else {
      vis.targetPos.set(tx, ty, tz);
      vis.targetYaw = worldAng;
      vis.spawnPop = 0.72;
    }
  }

  public syncNodes(nodes: ResourceNodeState[]) {
    this.nodesById.clear();
    this.nodeGrid.clear();
    for (const v of this.weakspots.values()) {
      this.scene.remove(v.group);
      v.mat.dispose();
    }
    this.weakspots.clear();

    for (const n of nodes) {
      this.nodesById.set(n.id, n);
      const key = cellKey(n.x, n.z);
      let bucket = this.nodeGrid.get(key);
      if (!bucket) {
        bucket = [];
        this.nodeGrid.set(key, bucket);
      }
      bucket.push(n);
      if (n.type === 'tree' && n.alive && n.weakspotActive) {
        this.syncWeakspotVisual(n);
      }
    }
    this.nodeRenderer.buildFromNodes(nodes);
  }

  public upsertNode(n: ResourceNodeState) {
    const prev = this.nodesById.get(n.id);
    if (prev) {
      Object.assign(prev, n);
    } else {
      this.nodesById.set(n.id, n);
    }
    this.nodeRenderer.updateNode(n);
    this.syncWeakspotVisual(n);
  }

  public syncStructures(list: StructureState[]) {
    for (const s of list) this.upsertStructure(s, true);
  }

  private addToStructureGrid(s: StructureState) {
    const key = cellKey(s.x, s.z);
    let bucket = this.structureGrid.get(key);
    if (!bucket) {
      bucket = [];
      this.structureGrid.set(key, bucket);
    }
    const idx = bucket.findIndex((item) => item.id === s.id);
    if (idx >= 0) bucket[idx] = s;
    else bucket.push(s);
  }

  private removeFromStructureGrid(s: StructureState) {
    const key = cellKey(s.x, s.z);
    const bucket = this.structureGrid.get(key);
    if (!bucket) return;
    const idx = bucket.findIndex((item) => item.id === s.id);
    if (idx >= 0) bucket.splice(idx, 1);
  }

  public upsertStructure(s: StructureState, silent = false) {
    const old = this.structureMeshes.get(s.id);
    if (old) {
      if (!silent) {
        if (old.state.tier !== s.tier) {
          soundEngine.playUpgrade(s.tier, { x: s.x, y: s.y, z: s.z });
        } else if (old.state.isOpen !== s.isOpen) {
          soundEngine.playDoorToggle(s.isOpen, { x: s.x, y: s.y, z: s.z });
        } else if (old.state.hasCodeLock !== s.hasCodeLock || old.state.isLocked !== s.isLocked) {
          soundEngine.playCodeLock({ x: s.x, y: s.y, z: s.z });
        }
      }

      // Smoothly animate doors / shutters / hatches in-place instead of snapping via mesh rebuild
      if (
        !silent &&
        old.state.type === s.type &&
        old.state.tier === s.tier &&
        old.state.hasCodeLock === s.hasCodeLock &&
        old.state.isLocked === s.isLocked &&
        (old.state.skinId || null) === (s.skinId || null)
      ) {
        old.state = s;
        this.addToStructureGrid(s);
        return;
      }

      this.scene.remove(old.group);
    } else if (!silent) {
      if (s.ownerId !== this.selfState?.id) {
        soundEngine.playPlaceStructure(s.type, { x: s.x, y: s.y, z: s.z });
      }
    }

    const group = createStructureMesh(s.type, s.tier, this.bank, {
      isOpen: s.isOpen,
      hasCodeLock: s.hasCodeLock,
      isLocked: s.isLocked,
      skinFinish: s.skinId ? this.resolveSkinFinish(s.skinId) : null,
    });
    group.userData.openAlpha = s.isOpen ? 1 : 0;
    group.position.set(s.x, s.y, s.z);
    group.rotation.y = s.rotY;
    this.scene.add(group);
    this.structureMeshes.set(s.id, { group, state: s });
    this.addToStructureGrid(s);
  }

  public removeStructure(id: string) {
    const old = this.structureMeshes.get(id);
    if (old) {
      soundEngine.playStructureDestroy({ x: old.state.x, y: old.state.y, z: old.state.z });
      this.scene.remove(old.group);
      this.removeFromStructureGrid(old.state);
      this.structureMeshes.delete(id);
    }
  }

  public syncContainers(list: ContainerState[]) {
    for (const c of list) this.upsertContainer(c);
  }

  public upsertContainer(c: ContainerState) {
    const old = this.containerMeshes.get(c.id);
    if (old) {
      old.state = c;
      return;
    }
    const group = c.type === 'chest' ? new THREE.Group() : createContainerMesh(c.type, this.bank);
    group.position.set(c.x, c.y, c.z);
    group.rotation.y = c.rotY;
    this.scene.add(group);
    this.containerMeshes.set(c.id, { group, state: c });
  }

  public removeContainer(id: string) {
    const old = this.containerMeshes.get(id);
    if (old) {
      this.scene.remove(old.group);
      this.containerMeshes.delete(id);
    }
  }

  public syncInteractables(list: WorldInteractableState[]) {
    for (const it of list) {
      if (it.kind === 'elevator' && !this.prevElevatorY.has(it.id)) {
        this.prevElevatorY.set(it.id, it.currentY ?? it.y);
      }
      this.interactablesById.set(it.id, it);
    }
    this.monumentWorld.syncInteractables(list);
  }

  public upsertInteractable(it: WorldInteractableState) {
    if (it.kind === 'elevator' && !this.prevElevatorY.has(it.id)) {
      this.prevElevatorY.set(it.id, it.currentY ?? it.y);
    }
    this.interactablesById.set(it.id, it);
    this.monumentWorld.syncInteractables([it]);
  }

  public syncRemotePlayers(players: RemotePlayerState[]) {
    const seen = new Set<string>();
    const now = performance.now();
    for (const rp of players) {
      seen.add(rp.id);
      const desiredChar: CharacterModelId = rp.characterId || DEFAULT_CHARACTER_ID;
      let entry = this.remoteMeshes.get(rp.id);
      if (entry && entry.rig.characterId !== desiredChar) {
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.remoteMeshes.delete(rp.id);
        entry = undefined;
      }
      if (!entry) {
        const rig = new CharacterRigInstance(desiredChar, this.bank);
        rig.root.position.set(rp.x, rp.y, rp.z);
        this.scene.add(rig.root);
        entry = {
          rig,
          state: rp,
          targetPos: new THREE.Vector3(rp.x, rp.y, rp.z),
          prevPos: new THREE.Vector3(rp.x, rp.y, rp.z),
          deadAt: rp.alive ? 0 : now,
        };
        this.remoteMeshes.set(rp.id, entry);
      } else {
        if (entry.state.alive && !rp.alive) {
          entry.deadAt = now;
        } else if (rp.alive) {
          entry.deadAt = 0;
        }
        entry.state = rp;
        entry.targetPos.set(rp.x, rp.y, rp.z);
      }
      entry.rig.root.visible = rp.alive || now - entry.deadAt < 2500;
    }
    for (const [id, entry] of this.remoteMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.remoteMeshes.delete(id);
      }
    }
  }

  public syncNpcs(npcs: NpcState[]) {
    const seen = new Set<string>();
    const now = performance.now();
    for (const npc of npcs) {
      seen.add(npc.id);
      let entry = this.npcMeshes.get(npc.id);
      if (!entry) {
        const group = createCharacterMesh(npc.type, this.bank);
        group.position.set(npc.x, npc.y, npc.z);
        this.scene.add(group);
        entry = { group, state: npc, targetPos: new THREE.Vector3(npc.x, npc.y, npc.z), lastGrowlAt: 0 };
        this.npcMeshes.set(npc.id, entry);
      } else {
        entry.state = npc;
        entry.targetPos.set(npc.x, npc.y, npc.z);
      }
      entry.group.visible = npc.alive;

      if (
        npc.alive &&
        (npc.type === 'wolf' || npc.type === 'bear') &&
        (npc.state === 'chase' || npc.state === 'attack') &&
        now - entry.lastGrowlAt > 6500
      ) {
        const d = Math.hypot(npc.x - this.playerPos.x, npc.z - this.playerPos.z);
        if (d < 55) {
          entry.lastGrowlAt = now;
          soundEngine.playAnimalGrowl(npc.type, { x: npc.x, y: npc.y + 1, z: npc.z });
        }
      }
    }
    for (const [id, entry] of this.npcMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(entry.group);
        this.npcMeshes.delete(id);
      }
    }
  }

  public syncVehicles(vehicles: VehicleState[]) {
    const seen = new Set<string>();
    for (const v of vehicles) {
      seen.add(v.id);
      let entry = this.vehicleMeshes.get(v.id);
      if (!entry) {
        const group = createVehicleMesh(v.type, this.bank);
        group.position.set(v.x, v.y, v.z);
        group.rotation.y = v.rotY;
        this.scene.add(group);
        entry = {
          group,
          state: v,
          targetPos: new THREE.Vector3(v.x, v.y, v.z),
          targetRotY: v.rotY,
        };
        this.vehicleMeshes.set(v.id, entry);
      } else {
        const waitingExitHere =
          this.pendingVehicleExitId === v.id &&
          v.driverId === this.selfState?.id &&
          performance.now() - this.pendingVehicleExitAt < 1200;
        if (!waitingExitHere) {
          entry.state = v;
          if (this.selfState?.ridingVehicleId !== v.id) {
            entry.targetPos.set(v.x, v.y, v.z);
            entry.targetRotY = v.rotY;
            this.coastingVehicleSpeeds.set(v.id, v.speed || 0);
          }
        }
      }
      entry.group.visible = v.hp > 0;
    }
    for (const [id, entry] of this.vehicleMeshes) {
      if (!seen.has(id)) {
        this.scene.remove(entry.group);
        this.vehicleMeshes.delete(id);
      }
    }
  }

  public syncEvents(events: WorldEventInfo[]) {
    const seen = new Set<string>();
    let foundOilRig: OilRigEventState | null = null;
    for (const ev of events) {
      if (ev.type === 'oil_rig') {
        foundOilRig = ev.oilRig || null;
        if (!ev.hackEndsAt && !ev.oilRig?.alarmActive) continue;
      }
      if (!ev.active) continue;
      seen.add(ev.id);
      let beacon = this.eventBeacons.get(ev.id);
      if (!beacon) {
        beacon = new THREE.Group();
        const color =
          ev.type === 'locked_crate' || ev.type === 'oil_rig'
            ? 0xef4444
            : ev.type === 'airdrop'
              ? 0xf59e0b
              : ev.type === 'boss'
                ? 0xdc2626
                : 0x38bdf8;
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.45, 0.9, 130, 10, 1, true),
          new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.16,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        beam.position.y = 65;
        beacon.add(beam);
        this.scene.add(beacon);
        this.eventBeacons.set(ev.id, beacon);
      }
      beacon.position.set(ev.x, ev.y, ev.z);
    }

    this.oilRigState = foundOilRig;
    if (foundOilRig && foundOilRig.heliPhase !== 'idle') {
      if (!this.oilRigHeliGroup) {
        this.oilRigHeliGroup = createHelicopterMesh(this.bank);
        this.oilRigHeliGroup.position.set(foundOilRig.heliX, foundOilRig.heliY, foundOilRig.heliZ);
        this.oilRigHeliGroup.rotation.y = foundOilRig.heliYaw;
        this.scene.add(this.oilRigHeliGroup);
      }
      this.oilRigHeliTargetPos.set(foundOilRig.heliX, foundOilRig.heliY, foundOilRig.heliZ);
      this.oilRigHeliTargetYaw = foundOilRig.heliYaw;
    } else if (this.oilRigHeliGroup) {
      this.scene.remove(this.oilRigHeliGroup);
      this.oilRigHeliGroup = null;
    }

    for (const [id, beacon] of this.eventBeacons) {
      if (!seen.has(id)) {
        this.scene.remove(beacon);
        beacon.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
          }
        });
        this.eventBeacons.delete(id);
      }
    }
  }

  public setTimeOfDay(t: number) {
    this.timeOfDay = t;
  }

  public setWeather(w: WeatherState) {
    this.serverWeather = w;
  }

  public spawnCombatFx(
    kind: 'shot' | 'hit' | 'impact' | 'explosion' | 'harvest' | 'elevator' | 'card_door' | 'oil_rig_alarm',
    x: number,
    y: number,
    z: number,
    toX?: number,
    toY?: number,
    toZ?: number,
    headshot?: boolean,
    opts?: {
      itemId?: string;
      material?: 'wood' | 'stone' | 'metal' | 'ore' | 'sulfur' | 'hqm' | 'cloth' | 'flesh' | 'terrain';
      destroyed?: boolean;
      sourceId?: string;
      weakspotHit?: boolean;
      bonusQty?: number;
    },
  ) {
    if (kind === 'oil_rig_alarm') {
      soundEngine.playOilRigAlarm({ x, y, z });
      return;
    }
    if (kind === 'elevator') {
      soundEngine.playElevatorMove({ x, y, z });
      return;
    }
    if (kind === 'card_door') {
      soundEngine.playKeycardUse(true, { x, y, z });
      return;
    }
    if (kind === 'shot' && toX !== undefined && toY !== undefined && toZ !== undefined) {
      if (opts?.sourceId && opts.sourceId !== this.selfState?.id && opts.itemId) {
        soundEngine.playWeaponFire(opts.itemId, { x, y, z });
      }
      if (this.graphics.effectsQuality !== 'low' && this.graphics.particlesEnabled) {
        const geo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(x, y, z),
          new THREE.Vector3(toX, toY, toZ),
        ]);
        const mat = new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85 });
        const line = new THREE.Line(geo, mat);
        this.scene.add(line);
        this.tracers.push({ mesh: line, life: 0.085 });
      }
    } else if (kind === 'explosion') {
      soundEngine.playExplosion({ x, y, z });
      if (this.graphics.particlesEnabled) {
        const sphere = new THREE.Mesh(
          this.fxBurstGeo,
          new THREE.MeshBasicMaterial({ color: 0xff6b1a, transparent: true, opacity: 0.9 }),
        );
        sphere.position.set(x, y, z);
        this.scene.add(sphere);
        this.bursts.push({ mesh: sphere, life: 0.5, maxLife: 0.5, growSpeed: 13 });
      }
      if (this.graphics.dynamicEffects !== false) {
        const dist = Math.hypot(this.playerPos.x - x, this.playerPos.y - y, this.playerPos.z - z);
        if (dist < 48) this.screenShake = Math.max(this.screenShake, (1 - dist / 48) * 0.55);
      }
    } else if (kind === 'harvest') {
      const mat = opts?.material || 'stone';
      const pos = { x, y, z };
      const isSelf = opts?.sourceId === this.selfState?.id;

      if (opts?.weakspotHit && mat === 'wood') {
        soundEngine.playWeakspotHit(isSelf ? undefined : pos);
        if (isSelf && opts?.bonusQty) {
          this.callbacks.onWeakspotHit?.(opts.bonusQty);
        }
      } else if (mat === 'wood' || mat === 'stone' || mat === 'ore' || mat === 'sulfur' || mat === 'hqm' || mat === 'cloth') {
        soundEngine.playHarvest(mat, pos);
      }
      if (opts?.destroyed && mat === 'wood') {
        soundEngine.playTreeFall(pos);
      }

      if (this.graphics.effectsQuality !== 'low' && this.graphics.particlesEnabled) {
        const count = opts?.weakspotHit ? 5 : 1;
        for (let k = 0; k < count; k++) {
          const sparkColor =
            opts?.weakspotHit
              ? k % 2 === 0
                ? 0xff5a1f
                : 0xfacc15
              : mat === 'wood'
                ? 0xa37848
                : mat === 'sulfur'
                  ? 0xfacc15
                  : mat === 'hqm'
                    ? 0x7dd3fc
                    : mat === 'cloth'
                      ? 0x4ade80
                      : 0xd4d4d8;
          const spark = new THREE.Mesh(
            this.fxSparkGeo,
            new THREE.MeshBasicMaterial({ color: sparkColor, transparent: true, opacity: 0.95 }),
          );
          spark.position.set(x, y, z);
          const vel =
            count > 1
              ? new THREE.Vector3((Math.random() - 0.5) * 4.5, 1.2 + Math.random() * 2.5, (Math.random() - 0.5) * 4.5)
              : undefined;
          this.scene.add(spark);
          this.bursts.push({ mesh: spark, vel, life: opts?.weakspotHit ? 0.24 : 0.16, maxLife: 0.24, growSpeed: 2.2 });
        }
      }
    } else if (kind === 'impact') {
      const mat = opts?.material === 'wood' || opts?.material === 'metal' || opts?.material === 'flesh' ? opts.material : 'stone';
      soundEngine.playImpact(mat, { x, y, z });
      if (this.graphics.effectsQuality !== 'low' && this.graphics.particlesEnabled) {
        const spark = new THREE.Mesh(
          this.fxSparkGeo,
          new THREE.MeshBasicMaterial({ color: mat === 'metal' ? 0xfbbf24 : 0xd6d3d1, transparent: true, opacity: 0.8 }),
        );
        spark.position.set(x, y, z);
        this.scene.add(spark);
        this.bursts.push({ mesh: spark, life: 0.12, maxLife: 0.12, growSpeed: 2.2 });
      }
    } else if (kind === 'hit') {
      soundEngine.playHitmarker(Boolean(headshot));
      if (opts?.material === 'flesh') {
        soundEngine.playImpact('flesh', { x, y, z });
      }
    }
  }

  private startRenderLoop() {
    let prev = performance.now();

    const afterDraw = (cb: () => void) => {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (this.disposed) return;

      const now = performance.now();
      if (!this.isSoftwareGl && this.graphics.fpsCap > 0 && (!this.graphics.vsync || this.graphics.fpsCap <= 120)) {
        const minInterval = 1000 / this.graphics.fpsCap;
        if (now - this.lastRenderTick < minInterval - 1.5) {
          this.frameId = requestAnimationFrame(tick);
          return;
        }
      }
      this.lastRenderTick = now;

      const dt = Math.min(0.08, (now - prev) / 1000);
      prev = now;

      if (!this.selfState && this.uiBlocking) {
        this.frameId = window.setTimeout(tick, 180);
        return;
      }

      this.update(dt, now);
      if (this.composer && !this.isSoftwareGl && this.graphics.postProcessing) {
        this.composer.render();
      } else {
        this.renderer.render(this.scene, this.camera);
      }

      this.fpsFrames++;
      if (now - this.fpsWindowStart >= 500) {
        const fps = Math.round((this.fpsFrames * 1000) / (now - this.fpsWindowStart));
        this.lastRenderStats = {
          fps,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
        };
        if (this.callbacks.onStats) {
          this.callbacks.onStats(this.lastRenderStats);
        }
        this.fpsFrames = 0;
        this.fpsWindowStart = now;
      }

      if (this.isSoftwareGl) {
        afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    if (this.isSoftwareGl) {
      this.frameId = window.setTimeout(tick, 16);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private checkIsIndoors(): boolean {
    if (
      Math.hypot(this.playerPos.x - MISSILE_SILO_POS.x, this.playerPos.z - MISSILE_SILO_POS.z) < 22 &&
      this.playerPos.y < MISSILE_SILO_POS.padHeight - 1.5
    ) {
      return true;
    }
    const odx = this.playerPos.x - OIL_RIG_POS.x;
    const odz = this.playerPos.z - OIL_RIG_POS.z;
    if (Math.hypot(odx, odz) < OIL_RIG_POS.radius && this.playerPos.y >= OIL_RIG_POS.deck1Y - 0.5 && this.playerPos.y < OIL_RIG_POS.deck3Y - 0.2) {
      return true;
    }
    const key = cellKey(this.playerPos.x, this.playerPos.z);
    const list = this.structureGrid.get(key);
    if (!list) return false;
    for (const s of list) {
      if (s.type === 'ceiling' || s.type === 'roof' || s.type === 'hatch') {
        if (
          Math.abs(this.playerPos.x - s.x) < 2.2 &&
          Math.abs(this.playerPos.z - s.z) < 2.2 &&
          s.y > this.playerPos.y + 1.5 &&
          s.y < this.playerPos.y + 8
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private getWalkSurface(x: number, y: number, z: number): 'grass' | 'stone' | 'sand' | 'snow' | 'wood' | 'metal' {
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.structureGrid.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const s of list) {
          if (s.type !== 'foundation' && s.type !== 'ceiling' && s.type !== 'stairs' && s.type !== 'hatch') continue;
          if (Math.abs(x - s.x) < 2.15 && Math.abs(z - s.z) < 2.15 && Math.abs(y - s.y) < 1.2) {
            if (s.tier === 'metal' || s.tier === 'armored') return 'metal';
            if (s.tier === 'stone') return 'stone';
            return 'wood';
          }
        }
      }
    }
    for (const it of this.interactablesById.values()) {
      if (it.kind === 'elevator' && Math.abs(x - it.x) <= 2.4 && Math.abs(z - it.z) <= 2.4 && Math.abs(y - ((it.currentY ?? it.y) + 0.32)) < 0.8) {
        return 'metal';
      }
    }
    if (
      (Math.abs(x - BRIDGE_CENTER.x) <= BRIDGE_CENTER.length * 0.5 && Math.abs(z - BRIDGE_CENTER.z) <= BRIDGE_CENTER.width * 0.5 && y >= 2.2) ||
      (Math.abs(x - BRIDGE_NORTH.x) <= BRIDGE_NORTH.length * 0.5 && Math.abs(z - BRIDGE_NORTH.z) <= BRIDGE_NORTH.width * 0.5 && y >= 2.2)
    ) {
      return 'stone';
    }
    if (Math.hypot(x - MISSILE_SILO_POS.x, z - MISSILE_SILO_POS.z) < 22) {
      return 'metal';
    }
    if (Math.hypot(x - OIL_RIG_POS.x, z - OIL_RIG_POS.z) <= OIL_RIG_POS.radius + 5 && y >= 1.5) {
      return 'metal';
    }
    if (getWaterSurfaceAt(x, z).frozen) return 'snow';
    const biome = getBiome(x, z);
    if (biome === 'snow') return 'snow';
    if (biome === 'beach' || biome === 'desert') return 'sand';
    if (biome === 'mountain' || getRoadFactor(x, z) > 0.35) return 'stone';
    return 'grass';
  }

  private update(dt: number, nowMs: number) {
    const elapsed = nowMs * 0.001;
    // 1. Synchronized Dynamic Weather & Day/Night Sky Atmosphere
    const w = this.serverWeather;
    const targetPrecip =
      w.type === 'storm'
        ? 1.0 * w.intensity
        : w.type === 'heavy_rain'
          ? 0.92 * w.intensity
          : w.type === 'rain'
            ? 0.56 * w.intensity
            : w.type === 'snow'
              ? 0.82 * w.intensity
              : 0;
    this.rainIntensity += (targetPrecip - this.rainIntensity) * Math.min(1, dt * 0.35);
    this.curWindStrength += (w.windStrength - this.curWindStrength) * Math.min(1, dt * 0.35);
    this.curFogMult += (w.fogDensity - this.curFogMult) * Math.min(1, dt * 0.35);

    if (w.type === 'storm' && this.rainIntensity > 0.4 && nowMs > this.nextThunderAt) {
      this.nextThunderAt = nowMs + 12000 + Math.random() * 16000;
      this.lightningFlash = this.graphics.envEffectsEnabled ? 1.0 : 0;
      soundEngine.playThunder();
    }
    this.lightningFlash = Math.max(0, this.lightningFlash - dt * 3.8);

    const sunAngle = (this.timeOfDay - 0.25) * Math.PI * 2;
    const sunY = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle);
    const dayFactor = THREE.MathUtils.clamp(sunY * 1.6 + 0.3, 0, 1);
    const duskFactor = THREE.MathUtils.clamp(1 - Math.abs(dayFactor - 0.38) * 3.2, 0, 1);
    const overcastAmt =
      w.type === 'storm'
        ? 0.78
        : w.type === 'heavy_rain' || w.type === 'fog'
          ? 0.62
          : w.type === 'rain' || w.type === 'snow'
            ? 0.52
            : w.type === 'cloudy' || w.type === 'windy'
              ? 0.32
              : 0;

    this.sunLight.position.set(
      this.playerPos.x + sunX * 160,
      Math.max(18, sunY * 210),
      this.playerPos.z + 90,
    );
    this.sunLight.target.position.set(this.playerPos.x, this.playerPos.y, this.playerPos.z);
    this.sunLight.intensity =
      (0.22 + dayFactor * 1.48) * (1 - overcastAmt * 0.55) + this.lightningFlash * 1.6;
    this.sunLight.color.setHex(0xfff1d6).lerp(_duskColor, duskFactor * 0.65);
    this.hemiLight.intensity = (0.3 + dayFactor * 0.56) * (1 - overcastAmt * 0.2) + this.lightningFlash * 0.45;

    _skyCur
      .copy(_nightColor)
      .lerp(_duskColor, THREE.MathUtils.clamp(dayFactor * 2, 0, 1))
      .lerp(_dayColor, THREE.MathUtils.clamp((dayFactor - 0.3) * 1.5, 0, 1))
      .lerp(_rainTint, Math.max(this.rainIntensity * 0.65, overcastAmt * 0.65));

    (this.scene.background as THREE.Color).copy(_skyCur);
    this.fog.color.copy(_skyCur);
    const baseFog = 0.72 / Math.max(180, this.graphics.drawDistance);
    const envFogBoost = this.graphics.envEffectsEnabled ? Math.max(1, this.curFogMult) * (1 + this.rainIntensity * 0.45) : 1;
    this.fog.density = baseFog * envFogBoost;

    this.skyUniforms.uHorizonColor.value.copy(_skyCur);
    this.skyUniforms.uTopColor.value
      .setHex(0x2d68a8)
      .lerp(_nightColor, 1 - dayFactor)
      .lerp(_rainTint, Math.max(this.rainIntensity * 0.68, overcastAmt * 0.65));
    this.skyUniforms.uSunDir.value.set(sunX, sunY, 0.45).normalize();
    this.skyUniforms.uNightFactor.value = 1 - dayFactor;
    this.skyDome.position.copy(this.playerPos);

    this.waterSystem.update(elapsed, this.skyUniforms.uSunDir.value, _skyCur);
    this.grassRenderer.updateCenter(this.playerPos.x, this.playerPos.z);
    const windAmt = this.graphics.envEffectsEnabled ? this.curWindStrength : 0.08;
    this.grassRenderer.update(elapsed, windAmt);
    this.worldEnv.update(elapsed, windAmt);
    if (this.graphics.envEffectsEnabled) {
      this.birdFlocks.update(dt, elapsed, this.playerPos.x, this.playerPos.z, this.graphics.drawDistance);
    }
    this.monumentWorld.updateOilRigEffects(elapsed, Boolean(this.oilRigState?.alarmActive));

    if (this.oilRigHeliGroup) {
      this.oilRigHeliGroup.position.lerp(this.oilRigHeliTargetPos, Math.min(1, dt * 6));
      let dYaw = this.oilRigHeliTargetYaw - this.oilRigHeliGroup.rotation.y;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      this.oilRigHeliGroup.rotation.y += dYaw * Math.min(1, dt * 5);
      const isMovingHeli = this.oilRigState?.heliPhase === 'incoming' || this.oilRigState?.heliPhase === 'departing';
      this.oilRigHeliGroup.rotation.x = THREE.MathUtils.damp(this.oilRigHeliGroup.rotation.x, isMovingHeli ? -0.14 : 0, 4, dt);
      const mr = this.oilRigHeliGroup.userData.mainRotor as THREE.Object3D | undefined;
      const tr = this.oilRigHeliGroup.userData.tailRotor as THREE.Object3D | undefined;
      const bm = this.oilRigHeliGroup.userData.beaconMat as THREE.MeshBasicMaterial | undefined;
      if (mr) mr.rotation.y += dt * 28;
      if (tr) tr.rotation.x += dt * 36;
      if (bm) bm.color.setHex(Math.sin(elapsed * 11) > 0 ? 0xff2222 : 0x450a0a);
    }

    // 2. Player Movement, Vehicle Driving & Physics (bodyYaw independent of FreeLook!)
    const alive = Boolean(this.selfState?.alive);
    const locked = document.pointerLockElement === this.renderer.domElement;
    const crouching = locked && (this.keys.has(this.controls.crouch) || this.keys.has('ControlLeft'));
    const sprinting =
      locked && (this.keys.has(this.controls.sprint) || this.keys.has('ShiftRight')) && !crouching && !this.mouseDownRight;

    const targetEye = crouching ? 1.05 : 1.68;
    this.eyeHeight = THREE.MathUtils.damp(this.eyeHeight, targetEye, 14, dt);

    // Smooth FreeLook return when ALT is released
    if (!this.isFreeLooking) {
      if (Math.abs(this.freeLookYawOffset) > 0.0005) {
        this.freeLookYawOffset = THREE.MathUtils.damp(this.freeLookYawOffset, 0, 15, dt);
      } else {
        this.freeLookYawOffset = 0;
      }
      if (Math.abs(this.freeLookPitchOffset) > 0.0005) {
        this.freeLookPitchOffset = THREE.MathUtils.damp(this.freeLookPitchOffset, 0, 15, dt);
      } else {
        this.freeLookPitchOffset = 0;
      }
    }

    const rawRidingId = alive ? this.selfState?.ridingVehicleId : null;
    const ridingId =
      rawRidingId && !(this.pendingVehicleExitId === rawRidingId && nowMs - this.pendingVehicleExitAt < 1200)
        ? rawRidingId
        : null;
    const ridingEntry = ridingId ? this.vehicleMeshes.get(ridingId) : undefined;
    const waterBefore = getWaterSurfaceAt(this.playerPos.x, this.playerPos.z);
    const submergeDepth = waterBefore.hasWater && !waterBefore.frozen ? waterBefore.waterY - this.playerPos.y : -10;
    let isSwimming = !ridingEntry && submergeDepth > 0.82;
    const isWading = !ridingEntry && !isSwimming && submergeDepth > 0.16;

    let moveSpeed = 0;
    let jumpingOrClimbing = false;

    if (ridingEntry) {
      const v = ridingEntry.state;
      const cfg = VEHICLE_CONFIG[v.type];
      let throttle = 0;
      let steer = 0;
      const boost = locked && !this.uiBlocking && (this.keys.has(this.controls.sprint) || this.keys.has('ShiftRight'));
      if (locked && !this.uiBlocking) {
        if (this.keys.has(this.controls.forward)) throttle += 1;
        if (this.keys.has(this.controls.backward)) throttle -= 1;
        if (this.keys.has(this.controls.left)) steer += 1;
        if (this.keys.has(this.controls.right)) steer -= 1;
      }
      const hasFuel = v.fuel > 0.05;
      const targetSpd = !hasFuel
        ? 0
        : throttle > 0
          ? boost
            ? cfg.boostSpeed
            : cfg.maxSpeed
          : throttle < 0
            ? -9.5
            : 0;
      this.currentVehicleSpeed = THREE.MathUtils.damp(
        this.currentVehicleSpeed,
        targetSpd,
        throttle === 0 ? 3.2 : 4.5,
        dt,
      );
      this.currentVehicleSteer = THREE.MathUtils.damp(this.currentVehicleSteer, steer, 10, dt);

      const speedFactor = Math.min(1, Math.abs(this.currentVehicleSpeed) / 4.0);
      const turnDir = this.currentVehicleSpeed >= -0.1 ? 1 : -1;
      const turnRate = v.type === 'boat' ? 1.9 : 2.3;
      const nextRotY = ridingEntry.group.rotation.y + this.currentVehicleSteer * turnRate * speedFactor * turnDir * dt;

      const fwdX = -Math.sin(nextRotY);
      const fwdZ = -Math.cos(nextRotY);
      const candX = THREE.MathUtils.clamp(
        ridingEntry.group.position.x + fwdX * this.currentVehicleSpeed * dt,
        -WORLD_HALF_SIZE + 14,
        WORLD_HALF_SIZE - 14,
      );
      const candZ = THREE.MathUtils.clamp(
        ridingEntry.group.position.z + fwdZ * this.currentVehicleSpeed * dt,
        -WORLD_HALF_SIZE + 14,
        WORLD_HALF_SIZE - 14,
      );

      let canMove = true;
      let nextY = ridingEntry.group.position.y;
      if (v.type === 'boat') {
        const vw = getWaterSurfaceAt(candX, candZ);
        if (!vw.hasWater || vw.frozen || getTerrainHeight(candX, candZ) > vw.waterY - 0.15) {
          canMove = false;
        } else {
          nextY = vw.waterY;
        }
      } else {
        const vw = getWaterSurfaceAt(candX, candZ);
        const onBridge =
          (Math.abs(candZ - BRIDGE_CENTER.z) < BRIDGE_CENTER.width * 0.7 &&
            Math.abs(candX - BRIDGE_CENTER.x) < BRIDGE_CENTER.length * 0.55) ||
          (Math.abs(candZ - BRIDGE_NORTH.z) < BRIDGE_NORTH.width * 0.7 &&
            Math.abs(candX - BRIDGE_NORTH.x) < BRIDGE_NORTH.length * 0.55);
        if (vw.hasWater && !vw.frozen && vw.depth > 0.85 && !onBridge) {
          canMove = false;
        } else {
          nextY = Math.max(WATER_LEVEL + 0.05, this.getFloorHeightAt(candX, ridingEntry.group.position.y + 0.6, candZ));
          if (this.collidesHorizontally(candX, nextY, candZ, 1.35, v.id)) {
            canMove = false;
          }
        }
      }

      if (canMove) {
        ridingEntry.group.position.set(candX, nextY, candZ);
      } else {
        this.currentVehicleSpeed *= -0.25;
      }
      ridingEntry.group.rotation.y = nextRotY;
      ridingEntry.targetPos.copy(ridingEntry.group.position);
      ridingEntry.targetRotY = nextRotY;
      this.playerPos.set(ridingEntry.group.position.x, ridingEntry.group.position.y + 0.65, ridingEntry.group.position.z);
      this.playerVel.set(0, 0, 0);
      this.onGround = true;
      isSwimming = false;
      moveSpeed = Math.abs(this.currentVehicleSpeed);

      if (nowMs - this.lastVehicleDriveSendAt > 50) {
        this.lastVehicleDriveSendAt = nowMs;
        this.callbacks.onVehicleDrive?.(
          v.id,
          ridingEntry.group.position.x,
          ridingEntry.group.position.y,
          ridingEntry.group.position.z,
          nextRotY,
          this.currentVehicleSpeed,
        );
      }
    } else {
      this.currentVehicleSpeed = 0;
      this.currentVehicleSteer = 0;

      if (alive && locked && !this.uiBlocking) {
        let forward = 0;
        let strafe = 0;
        if (this.keys.has(this.controls.forward)) forward += 1;
        if (this.keys.has(this.controls.backward)) forward -= 1;
        if (this.keys.has(this.controls.right)) strafe += 1;
        if (this.keys.has(this.controls.left)) strafe -= 1;

        const sinY = Math.sin(this.yaw);
        const cosY = Math.cos(this.yaw);
        let moveX = -sinY * forward + cosY * strafe;
        let moveZ = -cosY * forward - sinY * strafe;
        const len = Math.hypot(moveX, moveZ);
        if (len > 0.01) {
          moveX /= len;
          moveZ /= len;
          const speed = isSwimming
            ? sprinting
              ? 4.4
              : 3.1
            : isWading
              ? 3.8
              : crouching
                ? 3.1
                : sprinting
                  ? 8.3
                  : 5.3;
          moveSpeed = speed;
          this.playerVel.x = moveX * speed;
          this.playerVel.z = moveZ * speed;
        } else {
          this.playerVel.x = THREE.MathUtils.damp(this.playerVel.x, 0, isSwimming ? 6 : 16, dt);
          this.playerVel.z = THREE.MathUtils.damp(this.playerVel.z, 0, isSwimming ? 6 : 16, dt);
        }

        if (isSwimming) {
          jumpingOrClimbing = this.keys.has(this.controls.jump);
          if (jumpingOrClimbing) {
            this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, 4.6, 8, dt);
          } else if (crouching) {
            this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, -3.4, 8, dt);
          } else {
            const floatTargetY = waterBefore.waterY - 1.12;
            const floatDiff = floatTargetY - this.playerPos.y;
            const targetVy = THREE.MathUtils.clamp(floatDiff * 3.8, -2.5, 3.2);
            this.playerVel.y = THREE.MathUtils.damp(this.playerVel.y, targetVy, 6, dt);
          }
        } else if (this.keys.has(this.controls.jump) && this.onGround) {
          this.playerVel.y = 8.1;
          this.onGround = false;
          soundEngine.playJump();
        }

        if (this.mouseDownLeft && !this.radialOpen) {
          this.tryPrimaryAction(false);
        }
      } else {
        this.playerVel.x = 0;
        this.playerVel.z = 0;
      }

      const prevVelY = this.playerVel.y;
      const wasOnGround = this.onGround;
      const wasInWater = this.inWater;
      if (!isSwimming) {
        this.playerVel.y -= 20.5 * dt;
      }

      const flowX = isSwimming || isWading ? waterBefore.flowX * 1.15 : 0;
      const flowZ = isSwimming || isWading ? waterBefore.flowZ * 1.15 : 0;

      const nextX = THREE.MathUtils.clamp(
        this.playerPos.x + (this.playerVel.x + flowX) * dt,
        -WORLD_HALF_SIZE + 12,
        WORLD_HALF_SIZE - 12,
      );
      const nextZ = THREE.MathUtils.clamp(
        this.playerPos.z + (this.playerVel.z + flowZ) * dt,
        -WORLD_HALF_SIZE + 12,
        WORLD_HALF_SIZE - 12,
      );

      // Steep cliff uphill guard (allows downhill & stairs/foundations while blocking sheer cliff rock)
      const curFloorY = this.getFloorHeightAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      const curTerY = getTerrainHeight(this.playerPos.x, this.playerPos.z);
      const onManmade = curFloorY > curTerY + 0.18;

      const nextFloorX = this.getFloorHeightAt(nextX, this.playerPos.y, this.playerPos.z);
      const blockedSlopeX =
        !isSwimming &&
        !onManmade &&
        nextFloorX > curFloorY + 0.04 &&
        nextFloorX <= getTerrainHeight(nextX, this.playerPos.z) + 0.12 &&
        getTerrainSlope(nextX, this.playerPos.z) > 0.72;

      if (!blockedSlopeX && !this.collidesHorizontally(nextX, this.playerPos.y, this.playerPos.z)) {
        this.playerPos.x = nextX;
      }

      const nextFloorZ = this.getFloorHeightAt(this.playerPos.x, this.playerPos.y, nextZ);
      const blockedSlopeZ =
        !isSwimming &&
        !onManmade &&
        nextFloorZ > curFloorY + 0.04 &&
        nextFloorZ <= getTerrainHeight(this.playerPos.x, nextZ) + 0.12 &&
        getTerrainSlope(this.playerPos.x, nextZ) > 0.72;

      if (!blockedSlopeZ && !this.collidesHorizontally(this.playerPos.x, this.playerPos.y, nextZ)) {
        this.playerPos.z = nextZ;
      }

      // Anti-stuck gentle pushout if closing a door/hatch traps player collider
      if (this.collidesHorizontally(this.playerPos.x, this.playerPos.y, this.playerPos.z)) {
        for (let a = 0; a < 8; a++) {
          const ang = (a * Math.PI) / 4;
          const px = this.playerPos.x + Math.cos(ang) * 0.56;
          const pz = this.playerPos.z + Math.sin(ang) * 0.56;
          if (!this.collidesHorizontally(px, this.playerPos.y, pz)) {
            this.playerPos.x = px;
            this.playerPos.z = pz;
            break;
          }
        }
      }

      this.playerPos.y += this.playerVel.y * dt;

      // Smooth vertical riding when standing on active Silo Elevator
      for (const it of this.interactablesById.values()) {
        if (it.kind !== 'elevator') continue;
        const curElY = (it.currentY ?? it.y) + 0.32;
        const prevElY = (this.prevElevatorY.get(it.id) ?? (it.currentY ?? it.y)) + 0.32;
        if (Math.abs(this.playerPos.x - it.x) <= 2.35 && Math.abs(this.playerPos.z - it.z) <= 2.35) {
          if (Math.abs(this.playerPos.y - prevElY) <= 1.25 || Math.abs(this.playerPos.y - curElY) <= 1.25) {
            this.playerPos.y = curElY;
            this.playerVel.y = 0;
            this.onGround = true;
          }
        }
        this.prevElevatorY.set(it.id, it.currentY ?? it.y);
      }

      const floorY = this.getFloorHeightAt(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      if (this.playerPos.y <= floorY) {
        if (!wasOnGround && !isSwimming && prevVelY < -4.5) {
          soundEngine.playLand(prevVelY);
        }
        this.playerPos.y = floorY;
        if (jumpingOrClimbing && floorY > waterBefore.waterY - 1.0) {
          this.playerVel.y = 5.4;
          this.onGround = false;
        } else {
          this.playerVel.y = 0;
          this.onGround = true;
        }
      } else {
        this.onGround = false;
      }

      const waterAfterCheck = getWaterSurfaceAt(this.playerPos.x, this.playerPos.z);
      this.inWater = waterAfterCheck.hasWater && !waterAfterCheck.frozen && this.playerPos.y < waterAfterCheck.waterY - 0.16;
      if (this.inWater && !wasInWater) {
        soundEngine.playWaterSplash();
      }

      if ((this.onGround || this.inWater) && moveSpeed > 1.1) {
        const interval = this.inWater ? 520 : sprinting ? 305 : crouching ? 540 : 435;
        if (nowMs - this.lastFootstepAt > interval) {
          this.lastFootstepAt = nowMs;
          if (this.inWater) {
            soundEngine.playSwim();
          } else {
            const surface = this.getWalkSurface(this.playerPos.x, this.playerPos.y, this.playerPos.z);
            soundEngine.playFootstep(surface, sprinting, crouching);
          }
        }
      }

      if (alive && nowMs - this.lastMoveSendAt > 50) {
        this.lastMoveSendAt = nowMs;
        this.callbacks.onSendMove(
          this.playerPos.x,
          this.playerPos.y,
          this.playerPos.z,
          this.yaw + Math.PI,
          this.pitch,
          this.freeLookYawOffset,
          crouching,
          isSwimming,
        );
      }
    }

    if (this.interactablesById.size > 0) {
      this.monumentWorld.syncInteractables(Array.from(this.interactablesById.values()));
    }
    const waterAfter = getWaterSurfaceAt(this.playerPos.x, this.playerPos.z);

    // 3. Camera (1st-Person, 3rd-Person, or Vehicle Follow) + Underwater Fog + Audio Listener
    this.screenShake = THREE.MathUtils.damp(this.screenShake, 0, 12, dt);
    const shakeScale = this.graphics.dynamicEffects !== false ? this.screenShake * 0.08 : 0;
    const shakeX = (Math.random() - 0.5) * shakeScale;
    const shakeY = (Math.random() - 0.5) * shakeScale;

    const camYaw = this.yaw + this.freeLookYawOffset + shakeX;
    const camPitch = THREE.MathUtils.clamp(this.pitch + this.freeLookPitchOffset + shakeY, -Math.PI * 0.48, Math.PI * 0.48);

    const heldId = this.getHeldItemId();
    const heldStack = this.selfState ? this.selfState.hotbar[this.selfState.selectedHotbar] : null;
    const heldHasAmmo = (heldStack?.ammo ?? 0) > 0;
    const isAiming = this.mouseDownRight && !this.radialOpen && Boolean(heldId && ITEMS[heldId]?.isRanged);

    if (heldId === 'hunting_bow') {
      const isBowDrawing = isAiming && heldHasAmmo && !ridingEntry && alive;
      if (isBowDrawing && !this.wasBowDrawing) {
        soundEngine.playBowDraw();
      } else if (!isBowDrawing && this.wasBowDrawing) {
        soundEngine.playBowCancel();
      }
      this.wasBowDrawing = isBowDrawing;
      this.viewmodel.setBowState(isBowDrawing ? 1 : 0, heldHasAmmo);
    } else {
      this.wasBowDrawing = false;
      if (heldId === 'crossbow') {
        this.viewmodel.setBowState(0, heldHasAmmo);
      }
    }

    if (ridingEntry) {
      this.viewmodel.root.visible = false;
      if (this.selfState) {
        this.ensureLocalRig(this.selfState.characterId || DEFAULT_CHARACTER_ID);
        if (this.localRig) {
          this.localRig.root.visible = true;
          this.localRig.root.position.set(
            ridingEntry.group.position.x,
            ridingEntry.group.position.y + 0.35,
            ridingEntry.group.position.z,
          );
          this.localRig.root.rotation.y = ridingEntry.group.rotation.y + Math.PI;
          this.localRig.update({
            dt,
            moveSpeed: 0,
            crouching: true,
            swimming: false,
            onGround: true,
            headYawOffset: 0,
            headPitch: 0,
            alive,
            hairStyle: this.selfState.hairStyle,
            heldItemId: null,
            armorItemId: this.selfState.equipment?.chest?.itemId || this.selfState.armorSlot?.itemId || null,
            equipment: toEquipAppearance(this.selfState.equipment),
            equippedSkins: this.selfState.equippedSkins,
            skinResolver: this.resolveSkinFinish,
            lastActionTime: 0,
            lastActionType: 'none',
            isAiming: false,
          });
        }
      }
      const distVeh = 6.2;
      _camEuler.set(THREE.MathUtils.clamp(camPitch, -0.35, 0.72), camYaw, 0, 'YXZ');
      const lookDir = _dir.set(0, 0, -1).applyEuler(_camEuler);
      const targetCamX = ridingEntry.group.position.x - lookDir.x * distVeh;
      const targetCamZ = ridingEntry.group.position.z - lookDir.z * distVeh;
      const minCamGroundY = this.getFloorHeightAt(targetCamX, ridingEntry.group.position.y + 1.5, targetCamZ) + 0.55;
      const targetCamY = Math.max(minCamGroundY, ridingEntry.group.position.y + 2.5 - lookDir.y * distVeh);
      this.camera.position.set(targetCamX, targetCamY, targetCamZ);
      this.camera.lookAt(ridingEntry.group.position.x, ridingEntry.group.position.y + 1.15, ridingEntry.group.position.z);
    } else if (this.thirdPerson && this.selfState) {
      this.ensureLocalRig(this.selfState.characterId || DEFAULT_CHARACTER_ID);
      if (this.localRig) {
        this.localRig.root.visible = true;
        this.localRig.root.position.copy(this.playerPos);
        this.localRig.root.rotation.y = this.yaw + Math.PI;
        this.localRig.update({
          dt,
          moveSpeed,
          crouching,
          swimming: isSwimming,
          onGround: this.onGround,
          verticalSpeed: this.playerVel.y,
          headYawOffset: this.freeLookYawOffset,
          headPitch: this.pitch + this.freeLookPitchOffset,
          alive,
          hairStyle: this.selfState.hairStyle,
          heldItemId: heldId,
          armorItemId: this.selfState.equipment?.chest?.itemId || this.selfState.armorSlot?.itemId || null,
          equipment: toEquipAppearance(this.selfState.equipment),
          equippedSkins: this.selfState.equippedSkins,
          skinResolver: this.resolveSkinFinish,
          lastActionTime: this.lastLocalActionTime,
          lastActionType: this.lastLocalActionType,
          isAiming,
        });
      }
      this.viewmodel.root.visible = false;

      const dist3p = isAiming ? 1.85 : 3.1;
      const shoulderOffset = isAiming ? 0.48 : 0.36;
      _camEuler.set(camPitch, camYaw, 0, 'YXZ');
      const lookDir = _dir.set(0, 0, -1).applyEuler(_camEuler);
      const rightX = Math.cos(camYaw);
      const rightZ = -Math.sin(camYaw);
      const targetCamX = this.playerPos.x - lookDir.x * dist3p + rightX * shoulderOffset;
      const targetCamZ = this.playerPos.z - lookDir.z * dist3p + rightZ * shoulderOffset;
      const minCamGroundY = this.getFloorHeightAt(targetCamX, this.playerPos.y + 1.5, targetCamZ) + 0.35;
      const targetCamY = Math.max(minCamGroundY, this.playerPos.y + this.eyeHeight + 0.28 - lookDir.y * dist3p);
      this.camera.position.set(targetCamX, targetCamY, targetCamZ);
      this.camera.rotation.set(camPitch, camYaw, 0, 'YXZ');
    } else {
      if (this.localRig) this.localRig.root.visible = false;
      this.viewmodel.root.visible = true;
      this.camera.position.set(this.playerPos.x, this.playerPos.y + this.eyeHeight, this.playerPos.z);
      this.camera.rotation.set(camPitch, camYaw, 0, 'YXZ');
    }

    const camWater = getWaterSurfaceAt(this.camera.position.x, this.camera.position.z);
    this.isUnderwater = camWater.hasWater && !camWater.frozen && this.camera.position.y < camWater.waterY - 0.04;
    if (this.isUnderwater) {
      this.fog.color.setHex(0x0d3646);
      this.fog.density = 0.068;
      (this.scene.background as THREE.Color).setHex(0x0d3646);
    }

    this.camera.getWorldDirection(_dir);
    soundEngine.setListener(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      _dir.x,
      _dir.y,
      _dir.z,
      _up.x,
      _up.y,
      _up.z,
    );

    const baseFov = this.sensitivity.fov;
    const targetFov = isAiming
      ? heldId === 'bolt_sniper'
        ? 30
        : heldId === 'hunting_bow'
          ? Math.max(54, baseFov - 10)
          : Math.max(44, baseFov - 22)
      : sprinting && this.graphics.dynamicEffects !== false
        ? Math.min(115, baseFov + 5)
        : baseFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 12, dt);
      this.camera.updateProjectionMatrix();
    }

    // 4. First-Person Viewmodel & Smooth Door/Hatch Animations & Vehicles
    this.viewmodel.update(
      dt,
      this.graphics.dynamicEffects !== false ? moveSpeed : 0,
      isAiming,
      this.onGround,
      this.freeLookYawOffset,
      this.graphics.dynamicEffects !== false && sprinting,
    );

    for (const entry of this.structureMeshes.values()) {
      const t = entry.state.type;
      if (t !== 'door' && t !== 'double_door' && t !== 'hatch' && t !== 'shutter') continue;
      const targetAlpha = entry.state.isOpen ? 1 : 0;
      const curAlpha =
        typeof entry.group.userData.openAlpha === 'number' ? entry.group.userData.openAlpha : targetAlpha;
      const nextAlpha =
        Math.abs(curAlpha - targetAlpha) > 0.002 ? THREE.MathUtils.damp(curAlpha, targetAlpha, 12, dt) : targetAlpha;
      entry.group.userData.openAlpha = nextAlpha;

      if (t === 'door') {
        const pivot = entry.group.userData.pivot as THREE.Object3D | undefined;
        if (pivot) pivot.rotation.y = nextAlpha * Math.PI * 0.48;
      } else if (t === 'double_door') {
        const lp = entry.group.userData.leftPivot as THREE.Object3D | undefined;
        const rp = entry.group.userData.rightPivot as THREE.Object3D | undefined;
        if (lp) lp.rotation.y = nextAlpha * Math.PI * 0.48;
        if (rp) rp.rotation.y = -nextAlpha * Math.PI * 0.48;
      } else if (t === 'hatch') {
        const lid = entry.group.userData.lidPivot as THREE.Object3D | undefined;
        if (lid) lid.rotation.x = -nextAlpha * 1.32;
      } else if (t === 'shutter') {
        const lp = entry.group.userData.leftPivot as THREE.Object3D | undefined;
        const rp = entry.group.userData.rightPivot as THREE.Object3D | undefined;
        if (lp) lp.rotation.y = -nextAlpha * Math.PI * 0.65;
        if (rp) rp.rotation.y = nextAlpha * Math.PI * 0.65;
      }
    }

    for (const entry of this.vehicleMeshes.values()) {
      const isDriven = entry.state.id === ridingId;
      if (!isDriven) {
        let coastSpd = this.coastingVehicleSpeeds.get(entry.state.id) ?? (entry.state.speed || 0);
        if (!entry.state.driverId && Math.abs(coastSpd) > 0.08) {
          const drag = (entry.state.type === 'boat' ? 1.85 : 4.2) * dt + Math.abs(coastSpd) * coastSpd * (entry.state.type === 'boat' ? 0.04 : 0.025) * dt;
          coastSpd = coastSpd > 0 ? Math.max(0, coastSpd - Math.abs(drag)) : Math.min(0, coastSpd + Math.abs(drag));
          this.coastingVehicleSpeeds.set(entry.state.id, coastSpd);
          const fwdX = -Math.sin(entry.group.rotation.y);
          const fwdZ = -Math.cos(entry.group.rotation.y);
          const nx = entry.group.position.x + fwdX * coastSpd * dt;
          const nz = entry.group.position.z + fwdZ * coastSpd * dt;
          if (!this.collidesHorizontally(nx, entry.group.position.y, nz, 1.25, entry.state.id)) {
            entry.group.position.x = nx;
            entry.group.position.z = nz;
            if (entry.state.type !== 'boat') {
              entry.group.position.y = Math.max(WATER_LEVEL + 0.05, this.getFloorHeightAt(nx, entry.group.position.y + 0.6, nz));
            }
          }
          // Gently blend toward authoritative server coast position once snapshots catch up
          if (this.pendingVehicleExitId !== entry.state.id) {
            entry.group.position.lerp(entry.targetPos, Math.min(1, dt * 8));
          }
        } else {
          entry.group.position.lerp(entry.targetPos, Math.min(1, dt * 12));
        }
        let dRot = entry.targetRotY - entry.group.rotation.y;
        while (dRot > Math.PI) dRot -= Math.PI * 2;
        while (dRot < -Math.PI) dRot += Math.PI * 2;
        entry.group.rotation.y += dRot * Math.min(1, dt * 12);
      }
      const spd = isDriven ? this.currentVehicleSpeed : (this.coastingVehicleSpeeds.get(entry.state.id) ?? entry.state.speed ?? 0);
      const wheels = entry.group.userData.wheels as THREE.Object3D[] | undefined;
      if (wheels) {
        const spin = (spd * dt) / 0.44;
        for (const wh of wheels) wh.rotation.x -= spin;
      }
      const frontWheels = entry.group.userData.frontWheels as THREE.Object3D[] | undefined;
      if (frontWheels && isDriven) {
        for (const fw of frontWheels) fw.rotation.y = this.currentVehicleSteer * 0.42;
      }
      const prop = entry.group.userData.propeller as THREE.Object3D | undefined;
      if (prop && (entry.state.driverId || Math.abs(spd) > 0.2)) {
        prop.rotation.z += (2.0 + Math.abs(spd) * 2.5) * dt;
      }
    }

    // 5. Building Ghost Preview
    this.updateBuildingGhost();

    // 6. Animate Tree X-Mark Weakspot decals (smooth bark relocation + pop + subtle glow pulse)
    for (const vis of this.weakspots.values()) {
      vis.curPos.lerp(vis.targetPos, Math.min(1, dt * 16));
      vis.curYaw = THREE.MathUtils.damp(vis.curYaw, vis.targetYaw, 16, dt);
      if (vis.spawnPop > 0) vis.spawnPop = Math.max(0, vis.spawnPop - dt * 4.5);
      const popScale = 1 + Math.sin(vis.spawnPop * Math.PI) * 0.35;
      const pulse = 1 + Math.sin(nowMs * 0.008) * 0.07;
      vis.group.position.copy(vis.curPos);
      vis.group.rotation.y = vis.curYaw;
      vis.group.scale.setScalar(popScale * pulse);
    }

    // 7. Rain/Snow Particles & Furnace Lights & Ambient Audio Update
    const indoors = this.checkIsIndoors();
    const playerBiome = getBiome(this.playerPos.x, this.playerPos.z);
    const isSnowPrecip = w.type === 'snow' || (playerBiome === 'snow' && this.rainIntensity > 0.15);
    if (
      this.graphics.particlesEnabled &&
      this.graphics.envEffectsEnabled &&
      this.rainIntensity > 0.08 &&
      !indoors &&
      !this.isUnderwater &&
      this.graphics.effectsQuality !== 'low'
    ) {
      this.rainPoints.visible = true;
      this.rainPoints.position.set(this.playerPos.x, this.playerPos.y, this.playerPos.z);
      const rainMat = this.rainPoints.material as THREE.PointsMaterial;
      rainMat.color.setHex(isSnowPrecip ? 0xf1f5f9 : 0xaec6d9);
      rainMat.size = isSnowPrecip ? 0.22 : 0.14;
      rainMat.opacity = isSnowPrecip ? Math.min(0.85, this.rainIntensity * 0.78) : this.rainIntensity * 0.55;

      const posAttr = this.rainGeo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const count = this.rainGeo.drawRange.count;
      const fallStep = dt * (isSnowPrecip ? 6.5 : 26);
      const windStepX = Math.cos(w.windAngle) * this.curWindStrength * dt * (isSnowPrecip ? 4.2 : 3.0);
      const windStepZ = Math.sin(w.windAngle) * this.curWindStrength * dt * (isSnowPrecip ? 4.2 : 3.0);
      for (let i = 0; i < count; i++) {
        let px = arr[i * 3] + windStepX;
        let py = arr[i * 3 + 1] - fallStep;
        let pz = arr[i * 3 + 2] + windStepZ;
        if (py < 0) py = 24;
        if (px > 22) px -= 44;
        else if (px < -22) px += 44;
        if (pz > 22) pz -= 44;
        else if (pz < -22) pz += 44;
        arr[i * 3] = px;
        arr[i * 3 + 1] = py;
        arr[i * 3 + 2] = pz;
      }
      posAttr.needsUpdate = true;
    } else {
      this.rainPoints.visible = false;
    }

    const turnDelta = Math.abs(this.yaw - this.lastCullYaw) + Math.abs(this.pitch - this.lastCullPitch);
    if (nowMs - this.lastLodUpdateAt > 110 || turnDelta > 0.14) {
      this.lastLodUpdateAt = nowMs;
      this.lastCullYaw = this.yaw;
      this.lastCullPitch = this.pitch;

      this.camera.updateMatrixWorld();
      _projScreenMatrix.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
      _frustum.setFromProjectionMatrix(_projScreenMatrix);

      const drawDist = this.graphics.drawDistance;
      this.terrainChunks.updateVisibility(this.playerPos.x, this.playerPos.z, drawDist, _frustum);
      this.worldEnv.updateVisibility(this.playerPos.x, this.playerPos.z, drawDist, _frustum);
      this.nodeRenderer.updateLodVisibility(this.playerPos.x, this.playerPos.z, drawDist, _frustum);
      this.monumentWorld.updateVisibility(this.playerPos.x, this.playerPos.z, drawDist, _frustum);

      const nearFurnaces: { x: number; y: number; z: number; d: number }[] = [];
      for (const entry of this.structureMeshes.values()) {
        const d = Math.hypot(entry.state.x - this.playerPos.x, entry.state.z - this.playerPos.z);
        let vis = d <= drawDist;
        if (vis && d > 75) {
          _cullSphere.center.set(entry.state.x, entry.state.y + 1.5, entry.state.z);
          _cullSphere.radius = 4.2;
          if (!_frustum.intersectsSphere(_cullSphere)) vis = false;
        }
        entry.group.visible = vis;
        if ((entry.state.type === 'furnace' || entry.state.type === 'refinery') && d < 36) {
          nearFurnaces.push({ x: entry.state.x, y: entry.state.y + 0.8, z: entry.state.z, d });
        }
      }
      nearFurnaces.sort((a, b) => a.d - b.d);
      const maxFurnaceLights = this.graphics.lightingQuality === 'low' ? 1 : this.graphics.lightingQuality === 'medium' ? 2 : this.furnaceLightPool.length;
      for (let i = 0; i < this.furnaceLightPool.length; i++) {
        const fl = this.furnaceLightPool[i];
        const f = i < maxFurnaceLights ? nearFurnaces[i] : undefined;
        if (f) {
          fl.visible = true;
          fl.position.set(f.x, f.y, f.z);
          fl.intensity = 2.8 + Math.sin(nowMs * 0.015 + i) * 0.65;
        } else {
          fl.visible = false;
        }
      }

      for (const entry of this.containerMeshes.values()) {
        const d = Math.hypot(entry.state.x - this.playerPos.x, entry.state.z - this.playerPos.z);
        let vis = d <= Math.min(drawDist, 240);
        if (vis && d > 55) {
          _cullSphere.center.set(entry.state.x, entry.state.y + 0.7, entry.state.z);
          _cullSphere.radius = 2.6;
          if (!_frustum.intersectsSphere(_cullSphere)) vis = false;
        }
        entry.group.visible = vis;
      }

      for (const entry of this.vehicleMeshes.values()) {
        const d = Math.hypot(entry.group.position.x - this.playerPos.x, entry.group.position.z - this.playerPos.z);
        let vis = entry.state.hp > 0 && d <= drawDist;
        if (vis && d > 65) {
          _cullSphere.center.set(entry.group.position.x, entry.group.position.y + 1.0, entry.group.position.z);
          _cullSphere.radius = 3.8;
          if (!_frustum.intersectsSphere(_cullSphere)) vis = false;
        }
        entry.group.visible = vis;
      }

      const monLightDistScale = this.graphics.lightingQuality === 'low' ? 0.25 : this.graphics.lightingQuality === 'medium' ? 0.5 : 0.75;
      for (const ml of this.monumentLights) {
        const d = Math.hypot(ml.position.x - this.playerPos.x, ml.position.z - this.playerPos.z);
        ml.visible = d <= drawDist * monLightDistScale;
      }

      if (nowMs - this.lastAmbientAt > 200) {
        this.lastAmbientAt = nowMs;
        let nearestWf = 999;
        for (const wf of this.waterfallSites) {
          const d = Math.hypot(wf.x - this.playerPos.x, wf.z - this.playerPos.z);
          if (d < nearestWf) nearestWf = d;
        }
        const campfireDist = this.worldEnv.getNearestCampfireDist(this.playerPos.x, this.playerPos.z);
        soundEngine.updateAmbient({
          dt: 0.2,
          x: this.playerPos.x,
          y: this.playerPos.y,
          z: this.playerPos.z,
          biome: playerBiome,
          timeOfDay: this.timeOfDay,
          rainIntensity: this.rainIntensity,
          isIndoors: indoors,
          nearestFurnaceDist: Math.min(nearFurnaces[0]?.d ?? 999, campfireDist),
          weatherType: w.type,
          windStrength: this.curWindStrength,
          isUnderwater: this.isUnderwater,
          waterKind: waterAfter.hasWater ? waterAfter.kind : null,
          nearestWaterfallDist: nearestWf,
        });
        const rigDist = Math.hypot(this.playerPos.x - OIL_RIG_POS.x, this.playerPos.z - OIL_RIG_POS.z);
        const heliDist = this.oilRigHeliGroup
          ? this.playerPos.distanceTo(this.oilRigHeliGroup.position)
          : null;
        soundEngine.updateOilRigAndHeliAudio({
          nowMs,
          rigDist,
          rigPos: { x: OIL_RIG_POS.x, y: OIL_RIG_POS.deck3Y, z: OIL_RIG_POS.z },
          alarmActive: Boolean(this.oilRigState?.alarmActive),
          heliDist,
        });
      }
    }

    // 8. Interaction Prompt Check
    if (nowMs - this.lastPromptCheckAt > 100) {
      this.lastPromptCheckAt = nowMs;
      this.updateInteractionPrompt();
    }

    // 9. Smoothly interpolate & animate rigged remote players + NPCs
    const drawDist = this.graphics.drawDistance;
    for (const entry of this.remoteMeshes.values()) {
      const dist = Math.hypot(entry.state.x - this.playerPos.x, entry.state.z - this.playerPos.z);
      const showDead = !entry.state.alive && nowMs - entry.deadAt < 2500;
      let vis = (entry.state.alive || showDead) && dist <= drawDist;
      if (vis && dist > 60) {
        _cullSphere.center.set(entry.state.x, entry.state.y + 1.0, entry.state.z);
        _cullSphere.radius = 2.4;
        if (!_frustum.intersectsSphere(_cullSphere)) vis = false;
      }
      entry.rig.root.visible = vis;
      if (!vis) continue;

      entry.prevPos.copy(entry.rig.root.position);
      entry.rig.root.position.lerp(entry.targetPos, Math.min(1, dt * 12));
      entry.rig.root.rotation.y = entry.state.yaw;

      const movedDist = entry.prevPos.distanceTo(entry.rig.root.position);
      const approxSpeed = dt > 0.0001 ? movedDist / dt : 0;

      entry.rig.update({
        dt,
        moveSpeed: approxSpeed,
        crouching: Boolean(entry.state.crouching),
        swimming: Boolean(entry.state.swimming),
        onGround: true,
        headYawOffset: entry.state.headYawOffset || 0,
        headPitch: entry.state.pitch || 0,
        alive: entry.state.alive,
        hairStyle: entry.state.hairStyle,
        heldItemId: entry.state.heldItemId,
        armorItemId: entry.state.armorItemId || null,
        equipment: entry.state.equipment,
        equippedSkins: entry.state.equippedSkins,
        skinResolver: this.resolveSkinFinish,
        lastActionTime: entry.state.lastActionTime,
        lastActionType: entry.state.lastActionType,
        lastHitTime: entry.state.lastHitTime,
      });
    }
    for (const entry of this.npcMeshes.values()) {
      const dist = Math.hypot(entry.state.x - this.playerPos.x, entry.state.z - this.playerPos.z);
      let vis = entry.state.alive && dist <= drawDist;
      if (vis && dist > 60) {
        _cullSphere.center.set(entry.state.x, entry.state.y + 1.0, entry.state.z);
        _cullSphere.radius = 2.6;
        if (!_frustum.intersectsSphere(_cullSphere)) vis = false;
      }
      entry.group.visible = vis;
      if (!vis) continue;
      _tmpPos.copy(entry.group.position);
      entry.group.position.lerp(entry.targetPos, Math.min(1, dt * 10));
      entry.group.rotation.y = entry.state.yaw;
      if (dist < 75) {
        const moved = _tmpPos.distanceTo(entry.group.position);
        const lLeg = entry.group.getObjectByName('leftLeg');
        const rLeg = entry.group.getObjectByName('rightLeg');
        if (lLeg && rLeg) {
          const swing = moved > 0.01 ? Math.sin(nowMs * 0.01) * 0.45 : 0;
          lLeg.rotation.x = swing;
          rLeg.rotation.x = -swing;
        }
      }
    }

    // 10. Transient Combat FX
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) {
        this.scene.remove(tr.mesh);
        tr.mesh.geometry.dispose();
        (tr.mesh.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      if (b.vel) {
        b.mesh.position.addScaledVector(b.vel, dt);
        b.vel.y -= 9.5 * dt;
      }
      b.mesh.scale.addScalar(b.growSpeed * dt);
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, b.life / b.maxLife);
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
      }
    }
  }

  public projectToScreen(wx: number, wy: number, wz: number): { x: number; y: number } | null {
    _vec3.set(wx, wy, wz).project(this.camera);
    if (_vec3.z > 1) return null;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    return { x: (_vec3.x * 0.5 + 0.5) * w, y: (-_vec3.y * 0.5 + 0.5) * h };
  }

  private getFloorHeightAt(x: number, y: number, z: number): number {
    let h = getTerrainHeight(x, z);

    const water = getWaterSurfaceAt(x, z);
    if (water.frozen && y >= water.waterY - 0.35) {
      h = Math.max(h, water.waterY + 0.12);
    }

    const wf = this.worldEnv.getFloorHeightAt(x, y, z);
    if (wf !== null) {
      h = Math.max(h, wf);
    }

    const mf = this.monumentWorld.getFloorHeightAt(x, y, z);
    if (mf !== null) {
      h = Math.max(h, mf);
    }

    for (const it of this.interactablesById.values()) {
      if (it.kind === 'elevator') {
        const ey = (it.currentY ?? it.y) + 0.32;
        if (Math.abs(x - it.x) <= 2.4 && Math.abs(z - it.z) <= 2.4 && y >= ey - 1.35) {
          h = Math.max(h, ey);
        }
      }
    }

    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const bucket = this.structureGrid.get(`${cx + ox},${cz + oz}`);
        if (!bucket) continue;
        for (const s of bucket) {
          const dx = x - s.x;
          const dz = z - s.z;
          if (Math.abs(dx) > 2.6 || Math.abs(dz) > 2.6) continue;

          const cos = Math.cos(-s.rotY);
          const sin = Math.sin(-s.rotY);
          const lx = dx * cos + dz * sin;
          const lz = -dx * sin + dz * cos;

          if (s.type === 'triangle_foundation' || s.type === 'triangle_ceiling') {
            const insideTri = lz <= TRI_INRADIUS + 0.1 && lz >= -TRI_CIRCUMRADIUS + 1.73205 * Math.abs(lx) - 0.12;
            if (!insideTri) continue;
            if (s.type === 'triangle_foundation' && y >= s.y - 0.2) {
              h = Math.max(h, s.y + 0.72);
            } else if (s.type === 'triangle_ceiling' && y >= s.y - 0.35) {
              h = Math.max(h, s.y + 0.3);
            }
            continue;
          }

          if (s.type === 'balcony') {
            if (Math.abs(lx) <= 2.08 && Math.abs(lz) <= 1.08 && y >= s.y - 0.35) {
              h = Math.max(h, s.y + 0.24);
            }
            continue;
          }

          if (Math.abs(lx) > 2.08 || Math.abs(lz) > 2.08) continue;

          if (s.type === 'foundation' && y >= s.y - 0.2) {
            h = Math.max(h, s.y + 0.72);
          } else if (s.type === 'ceiling' && y >= s.y - 0.35) {
            h = Math.max(h, s.y + 0.3);
          } else if (s.type === 'hatch' && y >= s.y - 0.35) {
            const inHatchHole = Math.abs(lx) < 0.78 && Math.abs(lz) < 0.78;
            if (!inHatchHole || !s.isOpen) {
              h = Math.max(h, s.y + 0.26);
            }
          } else if ((s.type === 'stairs' || s.type === 'stairs_frame') && y >= s.y - 0.4) {
            const maxHalfW = s.type === 'stairs_frame' ? 1.25 : 1.95;
            if (Math.abs(lx) <= maxHalfW) {
              const t = THREE.MathUtils.clamp((lz + 1.85) / 3.7, 0, 1);
              h = Math.max(h, s.y + t * WALL_HEIGHT);
            }
          } else if (s.type === 'roof' && y >= s.y - 0.35) {
            const roofSlope = s.y + Math.max(0.25, (1 - Math.min(1, Math.abs(lz) / 2.0)) * 2.25);
            h = Math.max(h, roofSlope);
          } else if (s.type === 'triangle_roof' && y >= s.y - 0.35) {
            const dTri = Math.max(Math.abs(lx) / 1.8, Math.abs(lz + 0.3) / 1.4);
            if (dTri <= 1.05) {
              h = Math.max(h, s.y + Math.max(0.25, (1 - Math.min(1, dTri)) * 1.9));
            }
          }
        }
      }
    }

    return h;
  }

  private collidesObbXZ(
    px: number,
    pz: number,
    r: number,
    cx: number,
    cz: number,
    rotY: number,
    halfW: number,
    halfD: number,
  ): boolean {
    const cos = Math.cos(-rotY);
    const sin = Math.sin(-rotY);
    const dx = px - cx;
    const dz = pz - cz;
    const lx = dx * cos + dz * sin;
    const lz = -dx * sin + dz * cos;
    return Math.abs(lx) < halfW + r && Math.abs(lz) < halfD + r;
  }

  private collidesHorizontally(
    x: number,
    y: number,
    z: number,
    r = 0.42,
    ignoreVehicleId: string | null = null,
  ): boolean {
    if (this.worldEnv.collidesHorizontally(x, y, z, r)) return true;
    if (this.monumentWorld.collidesHorizontally(x, y, z, r)) return true;

    // Closed keycard & oneway blast doors
    for (const it of this.interactablesById.values()) {
      if ((it.kind === 'keycard_door' || it.kind === 'oneway_door') && !it.isOpen) {
        if (Math.hypot(x - it.x, z - it.z) > 4.2) continue;
        if (y + 1.5 > it.y && y + 0.3 < it.y + 3.0) {
          if (this.collidesObbXZ(x, z, r, it.x, it.z, it.rotY, 0.25, 1.38)) return true;
        }
      }
    }

    // World & Monument containers (barrels, crates, airdrops)
    for (const { state: c } of this.containerMeshes.values()) {
      if (c.type === 'loot_bag' || c.type === 'chest') continue;
      if (Math.hypot(x - c.x, z - c.z) > 2.2) continue;
      if (y + 1.4 > c.y && y + 0.25 < c.y + 1.45) {
        const cr = c.type === 'airdrop' ? 0.92 : c.type === 'barrel' ? 0.48 : 0.72;
        if (Math.hypot(x - c.x, z - c.z) < cr + r) return true;
      }
    }

    // Vehicles OBB colliders
    for (const entry of this.vehicleMeshes.values()) {
      if (entry.state.hp <= 0 || entry.state.id === ignoreVehicleId) continue;
      const vx = entry.group.position.x;
      const vy = entry.group.position.y;
      const vz = entry.group.position.z;
      if (Math.hypot(x - vx, z - vz) > 4.0) continue;
      if (y + 1.5 > vy && y + 0.25 < vy + 1.75) {
        if (this.collidesObbXZ(x, z, r, vx, vz, entry.group.rotation.y, 1.15, 2.0)) return true;
      }
    }

    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const key = `${cx + ox},${cz + oz}`;
        const nodes = this.nodeGrid.get(key);
        if (nodes) {
          for (const n of nodes) {
            if (!n.alive || n.type === 'hemp') continue;
            const nr = n.type === 'tree' ? 0.38 * n.scale : 1.32 * n.scale;
            if (y < n.y + 3.0 && Math.hypot(x - n.x, z - n.z) < nr + r) return true;
          }
        }
        const structs = this.structureGrid.get(key);
        if (structs) {
          for (const s of structs) {
            if (
              s.type === 'foundation' ||
              s.type === 'triangle_foundation' ||
              s.type === 'ceiling' ||
              s.type === 'triangle_ceiling' ||
              s.type === 'stairs' ||
              s.type === 'stairs_frame' ||
              s.type === 'sleeping_bag' ||
              s.type === 'hatch'
            ) {
              continue;
            }
            if (Math.hypot(x - s.x, z - s.z) > 3.6) continue;

            const cos = Math.cos(-s.rotY);
            const sin = Math.sin(-s.rotY);
            const dx = x - s.x;
            const dz = z - s.z;
            const lx = dx * cos + dz * sin;
            const lz = -dx * sin + dz * cos;

            if (s.type === 'balcony') {
              if (y + 1.5 > s.y + 0.25 && y + 0.3 < s.y + 1.15) {
                const hitFrontRail = lz > 0.86 - r && lz < 1.08 + r && Math.abs(lx) < 2.04 + r;
                const hitSideRail = Math.abs(lx) > 1.84 - r && Math.abs(lx) < 2.04 + r && Math.abs(lz) < 1.04 + r;
                if (hitFrontRail || hitSideRail) return true;
              }
              continue;
            }

            if (s.type === 'shutter') {
              const entry = this.structureMeshes.get(s.id);
              const openAlpha =
                typeof entry?.group.userData.openAlpha === 'number'
                  ? entry.group.userData.openAlpha
                  : s.isOpen
                    ? 1
                    : 0;
              if (openAlpha < 0.35 && y + 1.5 > s.y + 1.04 && y + 0.3 < s.y + 2.26) {
                if (Math.abs(lx) < 0.86 + r && Math.abs(lz) < 0.14 + r) return true;
              }
              continue;
            }

            if (s.type === 'roof') {
              if (y + 1.5 > s.y && y + 0.3 < s.y + 2.35 && Math.abs(lx) < 2.02 + r) {
                const roofSlope = s.y + Math.max(0.25, (1 - Math.min(1, Math.abs(lz) / 2.0)) * 2.25);
                if (y < roofSlope - 0.45) {
                  if (y + 0.3 < s.y + 1.05 && Math.abs(lz) < 1.95 + r) return true;
                  if (y + 1.5 > s.y + 1.05 && y + 0.3 < s.y + 1.85 && Math.abs(lz) < 1.1 + r) return true;
                  if (y + 1.5 > s.y + 1.85 && Math.abs(lz) < 0.45 + r) return true;
                }
              }
              continue;
            }

            if (s.type === 'triangle_roof') {
              if (y + 1.5 > s.y && y + 0.3 < s.y + 1.95 && Math.abs(lx) < 1.75 + r && lz > -1.65 - r && lz < 1.05 + r) {
                const dTri = Math.max(Math.abs(lx) / 1.8, Math.abs(lz + 0.3) / 1.4);
                const roofSlope = s.y + Math.max(0.25, (1 - Math.min(1, dTri)) * 1.9);
                if (y < roofSlope - 0.45) return true;
              }
              continue;
            }

            if (s.type === 'door' || s.type === 'double_door') {
              if (y + 1.5 <= s.y || y + 0.3 >= s.y + 2.52) continue;
              const entry = this.structureMeshes.get(s.id);
              const openAlpha =
                typeof entry?.group.userData.openAlpha === 'number'
                  ? entry.group.userData.openAlpha
                  : s.isOpen
                    ? 1
                    : 0;
              if (openAlpha < 0.35) {
                const hw = s.type === 'double_door' ? 1.16 : 0.72;
                if (Math.abs(lx) < hw + r && Math.abs(lz) < 0.14 + r) return true;
              } else if (s.type === 'door') {
                const hingeAng = openAlpha * Math.PI * 0.48;
                const locX = -0.69 + Math.cos(hingeAng) * 0.69;
                const locZ = -Math.sin(hingeAng) * 0.69;
                const cX = s.x + locX * Math.cos(s.rotY) + locZ * Math.sin(s.rotY);
                const cZ = s.z - locX * Math.sin(s.rotY) + locZ * Math.cos(s.rotY);
                if (this.collidesObbXZ(x, z, r, cX, cZ, s.rotY + hingeAng, 0.69, 0.1)) return true;
              } else {
                const hingeAng = openAlpha * Math.PI * 0.48;
                const leafHalf = 0.57;
                const lLocX = -1.14 + Math.cos(hingeAng) * leafHalf;
                const lLocZ = -Math.sin(hingeAng) * leafHalf;
                const lcX = s.x + lLocX * Math.cos(s.rotY) + lLocZ * Math.sin(s.rotY);
                const lcZ = s.z - lLocX * Math.sin(s.rotY) + lLocZ * Math.cos(s.rotY);
                if (this.collidesObbXZ(x, z, r, lcX, lcZ, s.rotY + hingeAng, leafHalf, 0.1)) return true;

                const rLocX = 1.14 - Math.cos(hingeAng) * leafHalf;
                const rLocZ = -Math.sin(hingeAng) * leafHalf;
                const rcX = s.x + rLocX * Math.cos(s.rotY) + rLocZ * Math.sin(s.rotY);
                const rcZ = s.z - rLocX * Math.sin(s.rotY) + rLocZ * Math.cos(s.rotY);
                if (this.collidesObbXZ(x, z, r, rcX, rcZ, s.rotY - hingeAng, leafHalf, 0.1)) return true;
              }
              continue;
            }

            if (s.type === 'doorway') {
              if (y + 1.5 > s.y && y + 0.3 < s.y + WALL_HEIGHT) {
                if (Math.abs(lz) < 0.24 + r) {
                  const hitLeftJamb = lx < -0.68 + r && lx > -2.05 - r;
                  const hitRightJamb = lx > 0.68 - r && lx < 2.05 + r;
                  if (hitLeftJamb || hitRightJamb) return true;
                }
              }
              continue;
            }

            if (s.type === 'window_wall') {
              if (y + 1.5 > s.y && y + 0.3 < s.y + WALL_HEIGHT && Math.abs(lz) < 0.24 + r && Math.abs(lx) < 2.05 + r) {
                // Window sill & top lintel or side piers
                if (Math.abs(lx) > 0.86 - r || y + 0.3 < s.y + 1.05 || y + 1.5 > s.y + 2.25) return true;
              }
              continue;
            }

            const hw =
              s.type === 'wall' ||
              s.type === 'low_wall' ||
              s.type === 'high_wall' ||
              s.type === 'triangle_wall'
                ? 2.05
                : s.type === 'pillar'
                  ? 0.22
                  : 0.72;
            const hd =
              s.type === 'wall' ||
              s.type === 'low_wall' ||
              s.type === 'high_wall' ||
              s.type === 'triangle_wall'
                ? 0.24
                : s.type === 'pillar'
                  ? 0.22
                  : 0.55;
            const hHeight =
              s.type === 'low_wall'
                ? WALL_HEIGHT * 0.5
                : s.type === 'high_wall'
                  ? WALL_HEIGHT * 1.45
                  : s.type === 'wood_chest'
                    ? 0.82
                    : WALL_HEIGHT;

            if (y + 1.5 > s.y && y + 0.3 < s.y + hHeight) {
              if (Math.abs(lx) < hw + r && Math.abs(lz) < hd + r) return true;
            }
          }
        }
      }
    }

    return false;
  }

  private emitGhostStatus(status: BuildGhostStatus | null) {
    const key = status ? `${status.type}:${status.valid ? 1 : 0}:${status.reason || ''}` : '';
    if (key !== this.lastGhostStatusKey) {
      this.lastGhostStatusKey = key;
      this.callbacks.onBuildGhostStatus?.(status);
    }
  }

  private updateBuildingGhost() {
    const heldId = this.getHeldItemId();
    const def = heldId ? ITEMS[heldId] : null;
    const isBuilding = Boolean(
      this.selfState?.alive && !this.selfState.ridingVehicleId && (heldId === 'building_plan' || def?.deployStructureType),
    );

    if (!isBuilding) {
      if (this.ghostGroup) this.ghostGroup.visible = false;
      this.emitGhostStatus(null);
      return;
    }

    const buildType: StructureType = def?.deployStructureType || this.selectedBuildType;
    if (this.ghostType !== buildType || !this.ghostGroup) {
      if (this.ghostGroup) this.scene.remove(this.ghostGroup);
      this.ghostGroup = createStructureMesh(buildType, 'twig', this.bank);
      this.ghostGroup.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          (obj as THREE.Mesh).castShadow = false;
          (obj as THREE.Mesh).receiveShadow = false;
        }
      });
      this.scene.add(this.ghostGroup);
      this.ghostType = buildType;
    }

    this.camera.getWorldDirection(_dir);
    _vec3.copy(this.camera.position).addScaledVector(_dir, 4.8);

    const nearbyStructures: StructureState[] = [];
    for (const entry of this.structureMeshes.values()) {
      if (Math.hypot(entry.state.x - _vec3.x, entry.state.z - _vec3.z) < 16) {
        nearbyStructures.push(entry.state);
      }
    }

    const placement = computeBuildPlacement(
      buildType,
      _vec3.x,
      _vec3.y,
      _vec3.z,
      this.buildRotIndex,
      nearbyStructures,
      {
        getTerrainHeight,
        getTerrainSlope,
        getWaterSurfaceAt,
        getRoadFactor,
        getFloorHeightAt: (fx, fy, fz) => this.getFloorHeightAt(fx, fy, fz),
      },
      Boolean(this.selfState?.buildingAuthorized),
    );

    this.ghostPos.set(placement.x, placement.y, placement.z);
    this.ghostRotY = placement.rotY;
    this.ghostValid = placement.valid;

    const ghostMat = this.ghostValid ? this.bank.ghostValid : this.bank.ghostInvalid;
    this.ghostGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).material = ghostMat;
      }
    });
    this.ghostGroup.visible = true;
    this.ghostGroup.position.copy(this.ghostPos);
    this.ghostGroup.rotation.y = placement.rotY;
    this.emitGhostStatus({ valid: placement.valid, reason: placement.reason, type: buildType });
  }

  private updateInteractionPrompt() {
    if (!this.selfState?.alive || this.selfState.ridingVehicleId) {
      this.setPrompt(null);
      return;
    }

    this.camera.getWorldDirection(_dir);
    let best: InteractionPrompt | null = null;
    let bestScore = 999;

    const consider = (x: number, y: number, z: number, maxDist: number, prompt: InteractionPrompt) => {
      const dx = x - this.camera.position.x;
      const dy = y - this.camera.position.y;
      const dz = z - this.camera.position.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > maxDist) return;
      const dot = (dx * _dir.x + dy * _dir.y + dz * _dir.z) / (dist || 1);
      if (dot < 0.72) return;
      const score = dist * (1.2 - dot * 0.4);
      if (score < bestScore) {
        bestScore = score;
        best = prompt;
      }
    };

    const nowWall = Date.now();
    for (const { state: c } of this.containerMeshes.values()) {
      if (c.lockedUntil && c.lockedUntil > nowWall) {
        const remSec = Math.ceil((c.lockedUntil - nowWall) / 1000);
        consider(c.x, c.y + 0.5, c.z, 5.2, {
          label: 'Запустить взлом ящика',
          subLabel: `Заблокирован (${remSec} сек)`,
          targetKind: 'locked_crate',
          targetId: c.id,
        });
        continue;
      }
      const label =
        c.type === 'crate_elite'
          ? 'Открыть Элитный ящик'
          : c.type === 'crate_military'
            ? 'Обыскать Военный ящик'
            : c.type === 'crate_medical'
              ? 'Открыть Мед. ящик'
              : c.type === 'crate_component'
                ? 'Обыскать Ящик компонентов'
                : c.type === 'crate_secret'
                  ? 'Вскрыть Секретный ящик'
                  : c.type === 'airdrop'
                    ? 'Открыть Аирдроп'
                    : c.type === 'barrel'
                      ? 'Обыскать Бочку'
                      : c.type === 'loot_bag'
                        ? 'Обыскать Мешок с лутом'
                        : 'Открыть Ящик';
      consider(c.x, c.y + 0.5, c.z, 4.5, { label, targetKind: 'container', targetId: c.id });
    }

    for (const entry of this.vehicleMeshes.values()) {
      const v = entry.state;
      if (v.hp <= 0) continue;
      consider(entry.group.position.x, entry.group.position.y + 0.9, entry.group.position.z, 5.4, {
        label: v.driverId ? `Занято (${v.driverName || 'Игрок'})` : `Сесть: ${v.name}`,
        subLabel: `HP ${Math.round(v.hp)}/${v.maxHp} · Топливо ${Math.round(v.fuel)}/${v.maxFuel}`,
        targetKind: 'vehicle',
        targetId: v.id,
      });
    }

    for (const it of this.interactablesById.values()) {
      const d2 = Math.hypot(it.x - this.playerPos.x, it.z - this.playerPos.z);
      if (d2 > 8.5) continue;
      if (it.kind === 'recycler') {
        consider(it.x, it.y + 1.0, it.z, 4.8, {
          label: 'Открыть Переработчик',
          subLabel: it.label,
          targetKind: 'interactable',
          targetId: it.id,
        });
      } else if (it.kind === 'keycard_door') {
        const cardName = it.cardTier === 'red' ? 'Красную карту' : it.cardTier === 'blue' ? 'Синюю карту' : 'Зелёную карту';
        consider(it.x, it.y + 1.4, it.z, 4.8, {
          label: it.isOpen ? 'Шлюз открыт' : `Вставить ${cardName}`,
          subLabel: it.label,
          targetKind: 'interactable',
          targetId: it.id,
        });
      } else if (it.kind === 'oneway_door') {
        consider(it.x, it.y + 1.4, it.z, 4.8, {
          label: it.isOpen ? 'Выход открыт' : 'Аварийный выход (изнутри)',
          subLabel: it.isOpen ? it.label : 'Открывается только рычагом изнутри',
          targetKind: 'interactable',
          targetId: it.id,
        });
      } else if (it.kind === 'oneway_switch') {
        consider(it.x, it.y + 1.4, it.z, 4.5, {
          label: 'Активировать рычаг выхода',
          subLabel: it.label,
          targetKind: 'interactable',
          targetId: it.id,
        });
      } else if (it.kind === 'oil_rig_switch') {
        consider(it.x, it.y + 1.4, it.z, 4.5, {
          label: it.isOpen ? 'Питание Oil Rig активно' : 'Включить питание карт-доступа',
          subLabel: it.label,
          targetKind: 'interactable',
          targetId: it.id,
        });
      } else if (it.kind === 'elevator') {
        const curY = it.currentY ?? it.y;
        const curLabel = curY > 10 ? '16м (Поверхность)' : curY > -4 ? '2м (Средний)' : '-14м (Хранилище)';
        consider(it.x, this.playerPos.y + 1.2, it.z, 6.2, {
          label: 'Лифт шахты (следующий этаж)',
          subLabel: `Текущий уровень: ${curLabel}`,
          targetKind: 'interactable',
          targetId: it.id,
        });
      }
    }

    const cx = Math.floor(this.playerPos.x / CELL_SIZE);
    const cz = Math.floor(this.playerPos.z / CELL_SIZE);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const nodes = this.nodeGrid.get(`${cx + ox},${cz + oz}`);
        if (!nodes) continue;
        for (const n of nodes) {
          if (!n.alive || n.type !== 'hemp') continue;
          consider(n.x, n.y + 0.6, n.z, 3.8, { label: 'Собрать Ткань', targetKind: 'node', targetId: n.id });
        }
      }
    }

    for (const { state: npc } of this.npcMeshes.values()) {
      if (!npc.alive || npc.type !== 'trader') continue;
      consider(npc.x, npc.y + 1.4, npc.z, 5.0, {
        label: `Торговать (${npc.name})`,
        targetKind: 'npc',
        targetId: npc.id,
      });
    }

    const holdingHammer = this.getHeldItemId() === 'hammer';
    for (const { state: s } of this.structureMeshes.values()) {
      if (Math.abs(s.x - this.playerPos.x) > 8 || Math.abs(s.z - this.playerPos.z) > 8) continue;
      if (s.type === 'door' || s.type === 'double_door' || s.type === 'hatch' || s.type === 'shutter') {
        consider(s.x, s.y + 1.2, s.z, 4.2, {
          label: s.isOpen ? 'Закрыть' : 'Открыть',
          subLabel: `${s.hp}/${s.maxHp} HP${s.hasCodeLock ? ' · Замок' : ''}`,
          targetKind: 'door',
          targetId: s.id,
          structure: s,
        });
      } else if (s.type === 'furnace' || s.type === 'refinery') {
        consider(s.x, s.y + 0.85, s.z, 4.6, {
          label: s.type === 'refinery' ? 'Открыть Переработчик / НПЗ' : 'Открыть Печь',
          subLabel: `${s.hp}/${s.maxHp} HP`,
          targetKind: 'station',
          targetId: `st_${s.id}`,
          structure: s,
        });
      } else if (s.type === 'wood_chest') {
        const linked = Array.from(this.containerMeshes.values()).find((c) => c.state.structureId === s.id);
        consider(s.x, s.y + 0.5, s.z, 4.2, {
          label: 'Открыть Ящик',
          subLabel: `${s.hp}/${s.maxHp} HP`,
          targetKind: 'container',
          targetId: linked ? linked.state.id : s.id,
          structure: s,
        });
      } else if (s.type === 'tool_cupboard') {
        consider(s.x, s.y + 1.0, s.z, 4.2, {
          label: 'Авторизоваться в Шкафу',
          subLabel: `Владелец: ${s.ownerName} (${s.hp}/${s.maxHp})`,
          targetKind: 'structure',
          targetId: s.id,
          structure: s,
        });
      } else if (holdingHammer && BUILDING_CONFIG[s.type]?.isStructural) {
        consider(s.x, s.y + 1.2, s.z, 5.2, {
          label: `Улучшить / Ремонт (${BUILDING_CONFIG[s.type].name})`,
          subLabel: `${s.tier} · ${s.hp}/${s.maxHp} HP`,
          targetKind: 'upgrade',
          targetId: s.id,
          structure: s,
        });
      }
    }

    this.setPrompt(best);
  }

  private setPrompt(next: InteractionPrompt | null) {
    const prevKey = this.currentPrompt ? `${this.currentPrompt.targetId}:${this.currentPrompt.label}` : '';
    const nextKey = next ? `${next.targetId}:${next.label}` : '';
    if (prevKey !== nextKey) {
      this.currentPrompt = next;
      this.callbacks.onPromptChange(next);
    } else {
      this.currentPrompt = next;
    }
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('contextmenu', this.onContextMenu);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    soundEngine.dispose();
    this.monumentWorld.dispose();
    this.terrainChunks.dispose();
    this.waterSystem.dispose();
    this.worldEnv.dispose();
    this.birdFlocks.dispose();
    this.nodeRenderer.dispose();
    this.grassRenderer.dispose();
    for (const v of this.weakspots.values()) {
      v.mat.dispose();
    }
    this.weakspotGeo.dispose();
    this.weakspotTex.dispose();
    this.fxBurstGeo.dispose();
    this.fxSparkGeo.dispose();
    this.rainGeo.dispose();
    (this.rainPoints.material as THREE.Material).dispose();
    this.skyDome.geometry.dispose();
    (this.skyDome.material as THREE.Material).dispose();
    for (const entry of this.vehicleMeshes.values()) {
      this.scene.remove(entry.group);
    }
    this.vehicleMeshes.clear();
    for (const beacon of this.eventBeacons.values()) {
      this.scene.remove(beacon);
      beacon.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      });
    }
    this.eventBeacons.clear();
    if (this.oilRigHeliGroup) {
      this.scene.remove(this.oilRigHeliGroup);
      this.oilRigHeliGroup = null;
    }
    for (const entry of this.remoteMeshes.values()) {
      entry.rig.dispose();
    }
    this.remoteMeshes.clear();
    this.localRig?.dispose();
    this.localRig = null;
    this.composer?.dispose();
    this.bank.dispose();
    disposeSkinMaterialCache();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  public setWorkshopSkins(list: WorkshopSkinDef[]) {
    this.workshopSkins.clear();
    for (const sk of DEFAULT_WORKSHOP_SKINS) {
      this.workshopSkins.set(sk.id, sk.finish);
    }
    for (const sk of list) {
      this.workshopSkins.set(sk.id, sk.finish);
    }
    if (this.selfState) {
      this.viewmodel.setEquippedSkins(this.selfState.equippedSkins, this.resolveSkinFinish);
    }
    for (const entry of Array.from(this.structureMeshes.values())) {
      if (entry.state.skinId) {
        this.upsertStructure(entry.state, true);
      }
    }
  }

  public getCompassBearingDeg(): number {
    const camYaw = this.yaw + this.freeLookYawOffset;
    return (((-camYaw * 180) / Math.PI) % 360 + 360) % 360;
  }
}
