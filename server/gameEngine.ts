import crypto from 'crypto';
import type { WebSocket } from 'ws';
import {
  ACHIEVEMENTS,
  BUILDING_CONFIG,
  createEmptyStats,
  ITEMS,
  RECIPES,
  RECYCLER_YIELDS,
  STATION_SMELT_MAP,
  TIER_HP_MULTIPLIER,
  TIER_UPGRADE_COST,
  TRADER_OFFERS,
  VEHICLE_CONFIG,
  xpForNextLevel,
} from '../src/shared/items.ts';
import {
  CHARACTER_DEFS,
  DEFAULT_CHARACTER_ID,
  DEFAULT_HAIR_STYLE,
  EQUIP_SLOTS,
  HAIR_STYLE_DEFS,
  isCharacterModelId,
  isHairStyleId,
  type BaseLogEntry,
  type BuildingTier,
  type CharacterModelId,
  type HairStyleId,
  type ChatMessage,
  type ClanInfo,
  type ClientMessage,
  type ContainerState,
  type ContainerType,
  type CraftingQueueItem,
  type DeathCauseKind,
  type DeathMarkerInfo,
  type EquipmentAppearanceMap,
  type EquipmentMap,
  type EquipSlotKey,
  type ItemStack,
  type LeaderboardEntry,
  type NpcState,
  type NpcType,
  type PlayerStats,
  type ProcessingStationState,
  type RemotePlayerState,
  type ResourceNodeState,
  type ResourceNodeType,
  type SelfPlayerState,
  type ServerMessage,
  type SleepingBagInfo,
  type StationKind,
  type StructureState,
  type StructureType,
  type TeamMemberPos,
  type VehicleState,
  type VehicleType,
  type WeatherState,
  type WeatherType,
  type WorldEventInfo,
  type WorldInteractableState,
  type OilRigEventState,
} from '../src/shared/types.ts';
import { validateBuildPlacementServer } from '../src/shared/buildingRules.ts';
import {
  buildStaticWorldColliders,
  circleOverlapsCollider,
  getColliderBoundsXZ,
  getStructureColliderBoxes,
  getStructureTileFloorHeight,
  intersectRayCollider,
  intersectRayCyl,
  intersectRayObb,
  SpatialHashGrid,
  type AnyWorldCollider,
  type ColliderMaterial,
  type ObbCollider,
} from '../src/shared/worldCollision.ts';
import {
  BRIDGE_CENTER,
  BRIDGE_NORTH,
  getAmbientTemp,
  getBiome,
  getForestDensityAt,
  getMapGridCoord,
  getRiverCenterX,
  getRoadFactor,
  getSpawnPoint,
  getTerrainHeight,
  getTerrainSlope,
  getWaterSurfaceAt,
  getZoneRadiation,
  isInSafeZone,
  MISSILE_SILO_POS,
  OIL_RIG_POS,
  POIS,
  ROAD_SEGMENTS,
  WALL_HEIGHT,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_MICRO_POIS,
} from '../src/shared/world.ts';
import {
  collectWorkshopSkin,
  createWorkshopSkin,
  deleteWorkshopSkin,
  favoriteWorkshopSkin,
  getWorkshopSkinById,
  isSkinOwnedOrPublic,
  listWorkshopSkins,
  publishWorkshopSkin,
  updateWorkshopSkin,
  voteWorkshopSkin,
  type WorldDb,
} from './db.ts';

const CODE_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function hashPin(pin: string): string {
  return crypto.createHmac('sha256', CODE_SECRET).update(pin).digest('hex');
}

function uid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidInt(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface DamageMeta {
  causeKind: DeathCauseKind;
  cause: string;
  killerName?: string | null;
  killerId?: string | null;
  killerKind?: 'player' | 'npc' | null;
  weaponItemId?: string | null;
  weaponName?: string | null;
  sourceX?: number;
  sourceY?: number;
  sourceZ?: number;
  attackerPlayer?: InternalPlayer;
}

function generateRandomAppearance(): { characterId: CharacterModelId; hairStyle: HairStyleId } {
  const charDef = CHARACTER_DEFS[crypto.randomInt(CHARACTER_DEFS.length)];
  const hairDef = HAIR_STYLE_DEFS[crypto.randomInt(HAIR_STYLE_DEFS.length)];
  return {
    characterId: charDef?.id || DEFAULT_CHARACTER_ID,
    hairStyle: hairDef?.id || DEFAULT_HAIR_STYLE,
  };
}

interface InternalPlayer extends SelfPlayerState {
  token: string;
  appearanceWipeId: string;
  bornAt: number;
  oxygen: number;
  fallPeakY: number;
  lastMoveY: number;
  ws: WebSocket | null;
  headYawOffset: number;
  crouching: boolean;
  swimming: boolean;
  lastShotAt: number;
  reloadingUntil: number;
  lastActionTime: number;
  lastActionType: 'swing' | 'shoot' | 'none';
  lastHitTime: number;
  pendingInvites: { clanId: string; clanName: string; clanTag: string }[];
  dirtySave: boolean;
  rateLimits: Map<string, number>;
  playTimeAccum: number;
  isAdmin: boolean;
  adminFailCount: number;
  adminLockedUntil: number;
}

interface InternalStructure extends StructureState {
  codeHash: string | null;
  createdAt: number;
  dirtyDb?: boolean;
}

interface InternalContainer extends ContainerState {
  respawnAt: number;
}

interface InternalNode extends ResourceNodeState {
  respawnAt: number;
}

interface InternalNpc extends NpcState {
  homeX: number;
  homeZ: number;
  fixedY?: number;
  patrolRadius?: number;
  patrolAngle: number;
  respawnAt: number;
  lastAttackAt: number;
  targetPlayerId: string | null;
  fleeUntil?: number;
  alertedUntil?: number;
  alertX?: number;
  alertZ?: number;
  coverUntil?: number;
  coverX?: number;
  coverZ?: number;
  eventId?: string;
  avoidSign?: number;
}

interface InternalVehicle extends VehicleState {
  homeX: number;
  homeY: number;
  homeZ: number;
  homeRotY: number;
  respawnAt: number;
  dirtySave: boolean;
  lastMoveAt: number;
}

function createStarterInventory(): {
  inventory: (ItemStack | null)[];
  hotbar: (ItemStack | null)[];
  unlockedRecipes: string[];
} {
  const inventory: (ItemStack | null)[] = Array(24).fill(null);
  const hotbar: (ItemStack | null)[] = Array(6).fill(null);
  hotbar[0] = { itemId: 'rock', qty: 1 };
  hotbar[1] = { itemId: 'building_plan', qty: 1 };
  hotbar[2] = { itemId: 'bandage', qty: 2 };
  hotbar[3] = { itemId: 'water_bottle', qty: 1 };
  inventory[0] = { itemId: 'wood', qty: 120 };
  inventory[1] = { itemId: 'stone', qty: 40 };

  const unlockedRecipes = RECIPES.filter((r) => r.defaultUnlocked).map((r) => r.id);
  return { inventory, hotbar, unlockedRecipes };
}

function getStructureDims(type: StructureType): { w: number; h: number; d: number; yOffset: number } {
  switch (type) {
    case 'foundation':
      return { w: 4.0, h: 0.7, d: 4.0, yOffset: 0.35 };
    case 'triangle_foundation':
      return { w: 3.8, h: 0.7, d: 3.2, yOffset: 0.35 };
    case 'ceiling':
    case 'roof':
    case 'hatch':
      return { w: 4.0, h: 0.35, d: 4.0, yOffset: 0.175 };
    case 'triangle_ceiling':
    case 'triangle_roof':
      return { w: 3.8, h: 0.35, d: 3.2, yOffset: 0.175 };
    case 'balcony':
      return { w: 4.0, h: 0.9, d: 2.1, yOffset: 0.45 };
    case 'wall':
    case 'doorway':
    case 'window_wall':
    case 'triangle_wall':
      return { w: 4.0, h: WALL_HEIGHT, d: 0.35, yOffset: WALL_HEIGHT * 0.5 };
    case 'low_wall':
      return { w: 4.0, h: WALL_HEIGHT * 0.5, d: 0.35, yOffset: WALL_HEIGHT * 0.25 };
    case 'high_wall':
      return { w: 4.0, h: WALL_HEIGHT * 1.45, d: 0.42, yOffset: WALL_HEIGHT * 0.725 };
    case 'pillar':
      return { w: 0.42, h: WALL_HEIGHT, d: 0.42, yOffset: WALL_HEIGHT * 0.5 };
    case 'door':
      return { w: 1.4, h: 2.5, d: 0.2, yOffset: 1.25 };
    case 'double_door':
      return { w: 2.4, h: 2.5, d: 0.2, yOffset: 1.25 };
    case 'shutter':
      return { w: 1.6, h: 1.1, d: 0.18, yOffset: 1.6 };
    case 'stairs':
    case 'stairs_frame':
      return { w: 4.0, h: WALL_HEIGHT, d: 4.0, yOffset: WALL_HEIGHT * 0.5 };
    case 'tool_cupboard':
      return { w: 0.9, h: 1.8, d: 0.7, yOffset: 0.9 };
    case 'sleeping_bag':
      return { w: 1.1, h: 0.25, d: 2.1, yOffset: 0.125 };
    case 'wood_chest':
      return { w: 1.3, h: 0.85, d: 0.8, yOffset: 0.425 };
    case 'workbench_1':
    case 'workbench_2':
    case 'research_table':
      return { w: 1.8, h: 1.2, d: 0.95, yOffset: 0.6 };
    case 'furnace':
      return { w: 1.1, h: 1.5, d: 1.1, yOffset: 0.75 };
    case 'refinery':
      return { w: 2.2, h: 2.2, d: 1.6, yOffset: 1.1 };
    default:
      return { w: 1.2, h: 1.2, d: 1.2, yOffset: 0.6 };
  }
}

export interface ServerEngineConfig {
  id: string;
  name: string;
  wipeId: string;
  gatherScale: number;
  craftScale: number;
}

export interface ClusterHooks {
  isCreatorByToken: (token: string) => boolean;
  grantCreatorAcrossCluster: (
    query: string,
    enabled: boolean,
    grantedBy: string,
  ) => { ok: boolean; matchedName?: string; token?: string; error?: string };
}

export class GameEngine {
  private db: WorldDb;
  private serverCfg: ServerEngineConfig;
  private clusterHooks: ClusterHooks;
  private playersById = new Map<string, InternalPlayer>();
  private playersByToken = new Map<string, InternalPlayer>();
  private structures = new Map<string, InternalStructure>();
  private containers = new Map<string, InternalContainer>();
  private nodes = new Map<string, InternalNode>();
  private npcs = new Map<string, InternalNpc>();
  private interactables = new Map<string, WorldInteractableState>();
  private stations = new Map<string, ProcessingStationState>();
  private vehicles = new Map<string, InternalVehicle>();
  private clans = new Map<string, ClanInfo>();
  private events: WorldEventInfo[] = [];
  private chatHistory: ChatMessage[] = [];
  private timeOfDay = 0.35; // morning sun
  private weather: WeatherState = {
    type: 'clear',
    intensity: 0.25,
    windStrength: 0.28,
    windAngle: 0.65,
    fogDensity: 1.0,
  };
  private nextWeatherChangeAt = Date.now() + 95_000;
  private nextEventAt = Date.now() + 45_000;
  private eventRotationIdx = 0;
  private spawnCounter = 0;
  private startedAt = Date.now();
  private worldConfig = {
    daySpeed: 1.0,
    radScale: 1.0,
    pvpEnabled: true,
    lootRespawnMult: 1.0,
  };
  private oilRigState: OilRigEventState = {
    alarmActive: false,
    alarmEndsAt: 0,
    puzzlePowered: false,
    stealthBroken: false,
    heliPhase: 'idle',
    heliX: OIL_RIG_POS.x + 540,
    heliY: 68,
    heliZ: OIL_RIG_POS.z - 260,
    heliYaw: 0,
    heliEtaSec: 0,
    heavyDeployed: false,
  };
  private oilRigHeliPhaseStartedAt = 0;
  private staticWorldGrid = new SpatialHashGrid<AnyWorldCollider>(20);
  private structureColliderGrid = new SpatialHashGrid<ObbCollider>(16);
  private structureColliderIds = new Map<string, string[]>();
  private floorTilesGrid = new SpatialHashGrid<InternalStructure>(16);
  private nodeGrid = new SpatialHashGrid<InternalNode>(16);
  private interactableDoors: WorldInteractableState[] = [];

  constructor(worldDb: WorldDb, serverCfg: ServerEngineConfig, clusterHooks: ClusterHooks) {
    this.db = worldDb;
    this.serverCfg = serverCfg;
    this.clusterHooks = clusterHooks;
    this.initStaticWorldGrid();
    this.loadFromDb();
    this.generateResourceNodes();
    this.generatePoiContainers();
    this.generateWorldInteractables();
    this.spawnVehicles();
    this.spawnNpcs();
    this.initOilRigEvent();
    this.startLoop();
  }

  private initStaticWorldGrid() {
    this.staticWorldGrid.clear();
    const cols = buildStaticWorldColliders();
    for (const c of cols) {
      const b = getColliderBoundsXZ(c);
      this.staticWorldGrid.insert(c, b.minX, b.maxX, b.minZ, b.maxZ);
    }
  }

  private syncStructureColliders(s: InternalStructure) {
    this.removeStructureColliders(s.id);
    const boxes = getStructureColliderBoxes(s);
    const ids: string[] = [];
    for (const box of boxes) {
      const b = getColliderBoundsXZ(box);
      this.structureColliderGrid.insert(box, b.minX, b.maxX, b.minZ, b.maxZ);
      ids.push(box.id);
    }
    this.structureColliderIds.set(s.id, ids);
    if (s.type === 'foundation' || s.type === 'triangle_foundation' || s.type === 'ceiling' || s.type === 'triangle_ceiling') {
      this.floorTilesGrid.insert(s, s.x - 2.4, s.x + 2.4, s.z - 2.4, s.z + 2.4);
    }
  }

  private removeStructureColliders(structureId: string) {
    const prevIds = this.structureColliderIds.get(structureId);
    if (prevIds) {
      for (const id of prevIds) this.structureColliderGrid.remove(id);
      this.structureColliderIds.delete(structureId);
    }
    this.floorTilesGrid.remove(structureId);
  }

  private loadFromDb() {
    const timeRow = this.db.stmts.GetWorldMeta.get('timeOfDay') as { value: string } | undefined;
    if (timeRow) {
      const parsed = Number(timeRow.value);
      if (!Number.isNaN(parsed)) this.timeOfDay = parsed;
    }
    const cfgRow = this.db.stmts.GetWorldMeta.get('worldConfig') as { value: string } | undefined;
    if (cfgRow) {
      try {
        const parsed = JSON.parse(cfgRow.value);
        if (typeof parsed.daySpeed === 'number') this.worldConfig.daySpeed = Math.max(0.1, Math.min(20, parsed.daySpeed));
        if (typeof parsed.radScale === 'number') this.worldConfig.radScale = Math.max(0, Math.min(10, parsed.radScale));
        if (typeof parsed.pvpEnabled === 'boolean') this.worldConfig.pvpEnabled = parsed.pvpEnabled;
        if (typeof parsed.lootRespawnMult === 'number') {
          this.worldConfig.lootRespawnMult = Math.max(0.1, Math.min(10, parsed.lootRespawnMult));
        }
      } catch {
        // ignore invalid config JSON
      }
    }

    const clanRows = this.db.stmts.GetAllClans.all() as any[];
    for (const row of clanRows) {
      const memberIds: string[] = JSON.parse(row.members_json || '[]');
      this.clans.set(row.id, {
        id: row.id,
        name: row.name,
        tag: row.tag,
        leaderId: row.leader_id,
        members: memberIds.map((id) => ({ id, name: id, online: false })),
      });
    }

    const structRows = this.db.stmts.GetAllStructures.all() as any[];
    for (const r of structRows) {
      const loaded: InternalStructure = {
        id: r.id,
        type: r.type as StructureType,
        tier: r.tier as BuildingTier,
        x: r.x,
        y: r.y,
        z: r.z,
        rotY: r.rot_y,
        hp: r.hp,
        maxHp: r.max_hp,
        ownerId: r.owner_id,
        ownerName: r.owner_name,
        clanId: r.clan_id,
        hasCodeLock: Boolean(r.has_code_lock),
        codeHash: r.code_hash || null,
        isLocked: Boolean(r.is_locked),
        isOpen: Boolean(r.is_open),
        authorizedIds: JSON.parse(r.authorized_ids_json || '[]'),
        skinId: r.skin_id || null,
        createdAt: r.created_at,
      };
      this.structures.set(r.id, loaded);
      this.syncStructureColliders(loaded);
    }

    const containerRows = this.db.stmts.GetAllContainers.all() as any[];
    for (const r of containerRows) {
      this.containers.set(r.id, {
        id: r.id,
        type: r.type as ContainerType,
        x: r.x,
        y: r.y,
        z: r.z,
        rotY: r.rot_y,
        items: JSON.parse(r.items_json || '[]'),
        structureId: r.structure_id || undefined,
        respawnAt: r.respawn_at || 0,
      });
    }

    const stationRows = this.db.stmts.GetAllStations.all() as any[];
    for (const r of stationRows) {
      this.stations.set(r.id, {
        id: r.id,
        kind: r.kind as StationKind,
        label: r.label,
        x: r.x,
        y: r.y,
        z: r.z,
        rotY: r.rot_y,
        structureId: r.structure_id || undefined,
        fuel: r.fuel_json ? JSON.parse(r.fuel_json) : null,
        inputs: JSON.parse(r.inputs_json || '[]'),
        outputs: JSON.parse(r.outputs_json || '[]'),
        isRunning: Boolean(r.is_running),
        progress: r.progress || 0,
      });
    }

    // Backfill station state for any pre-existing furnace/refinery structures
    for (const s of this.structures.values()) {
      if (s.type === 'furnace' || s.type === 'refinery') {
        const exists = Array.from(this.stations.values()).some((st) => st.structureId === s.id);
        if (!exists) {
          this.createStationForStructure(s);
        }
      }
    }

    const vehicleRows = this.db.stmts.GetAllVehicles.all() as any[];
    for (const r of vehicleRows) {
      const vType: VehicleType = r.type === 'boat' ? 'boat' : 'car';
      const cfg = VEHICLE_CONFIG[vType];
      this.vehicles.set(r.id, {
        id: r.id,
        type: vType,
        name: r.name || cfg.name,
        x: r.x,
        y: r.y,
        z: r.z,
        rotY: r.rot_y || 0,
        speed: 0,
        hp: Math.max(1, r.hp ?? cfg.maxHp),
        maxHp: r.max_hp || cfg.maxHp,
        fuel: Math.max(0, Math.min(cfg.maxFuel, r.fuel ?? 35)),
        maxFuel: r.max_fuel || cfg.maxFuel,
        driverId: null,
        driverName: null,
        homeX: r.x,
        homeY: r.y,
        homeZ: r.z,
        homeRotY: r.rot_y || 0,
        respawnAt: 0,
        dirtySave: false,
        lastMoveAt: 0,
      });
    }
  }

  private spawnVehicles() {
    const carSpots: { id: string; x: number; z: number; rotY: number }[] = [
      { id: 'veh_car_outpost', x: -55, z: 145, rotY: 0.65 },
      { id: 'veh_car_spawn1', x: -135, z: 420, rotY: 0.2 },
      { id: 'veh_car_super', x: -165, z: 265, rotY: -0.7 },
      { id: 'veh_car_junk', x: 112, z: 470, rotY: 1.1 },
      { id: 'veh_car_mining', x: 158, z: 120, rotY: -0.4 },
      { id: 'veh_car_airfield', x: 642, z: -65, rotY: 1.55 },
      { id: 'veh_car_train', x: 225, z: -218, rotY: 0.9 },
      { id: 'veh_car_power', x: -182, z: -475, rotY: -1.1 },
    ];
    for (const spot of carSpots) {
      if (this.vehicles.has(spot.id)) continue;
      const y = Math.max(WATER_LEVEL + 0.35, getTerrainHeight(spot.x, spot.z));
      const cfg = VEHICLE_CONFIG.car;
      const v: InternalVehicle = {
        id: spot.id,
        type: 'car',
        name: cfg.name,
        x: spot.x,
        y,
        z: spot.z,
        rotY: spot.rotY,
        speed: 0,
        hp: cfg.maxHp,
        maxHp: cfg.maxHp,
        fuel: 45,
        maxFuel: cfg.maxFuel,
        driverId: null,
        driverName: null,
        homeX: spot.x,
        homeY: y,
        homeZ: spot.z,
        homeRotY: spot.rotY,
        respawnAt: 0,
        dirtySave: false,
        lastMoveAt: 0,
      };
      this.vehicles.set(v.id, v);
      this.saveVehicle(v);
    }

    const boatSpots: { id: string; x: number; z: number; rotY: number }[] = [
      { id: 'veh_boat_south', x: -180, z: 680, rotY: 0.4 },
      { id: 'veh_boat_harbor', x: -325, z: 835, rotY: -0.8 },
      { id: 'veh_boat_fisher', x: 505, z: 855, rotY: 2.1 },
      { id: 'veh_boat_river_s', x: getRiverCenterX(240), z: 240, rotY: 0.1 },
      { id: 'veh_boat_river_c', x: getRiverCenterX(-40), z: -40, rotY: -0.2 },
      { id: 'veh_boat_lake', x: -115, z: 530, rotY: 1.2 },
      { id: 'veh_boat_east', x: 890, z: 220, rotY: -1.5 },
      { id: 'veh_boat_ne_coast', x: 925, z: -345, rotY: -2.4 },
      { id: 'veh_boat_oil_rig', x: OIL_RIG_POS.x - 36, z: OIL_RIG_POS.z + 4, rotY: 1.57 },
    ];
    for (const spot of boatSpots) {
      if (this.vehicles.has(spot.id)) continue;
      const w = getWaterSurfaceAt(spot.x, spot.z);
      const y = w.hasWater ? w.waterY : WATER_LEVEL;
      const cfg = VEHICLE_CONFIG.boat;
      const v: InternalVehicle = {
        id: spot.id,
        type: 'boat',
        name: cfg.name,
        x: spot.x,
        y,
        z: spot.z,
        rotY: spot.rotY,
        speed: 0,
        hp: cfg.maxHp,
        maxHp: cfg.maxHp,
        fuel: 50,
        maxFuel: cfg.maxFuel,
        driverId: null,
        driverName: null,
        homeX: spot.x,
        homeY: y,
        homeZ: spot.z,
        homeRotY: spot.rotY,
        respawnAt: 0,
        dirtySave: false,
        lastMoveAt: 0,
      };
      this.vehicles.set(v.id, v);
      this.saveVehicle(v);
    }
  }

  private generateResourceNodes() {
    const rand = seededRand(20260412);
    let idx = 0;

    const trySpawn = (type: ResourceNodeType, x: number, z: number, hp: number, scale: number, ignorePoi = false) => {
      const y = getTerrainHeight(x, z);
      const water = getWaterSurfaceAt(x, z);
      if (water.hasWater || y < WATER_LEVEL + 0.55) return false;
      if (getRoadFactor(x, z) > 0.18 || getTerrainSlope(x, z) > 0.46) return false;
      if (!ignorePoi) {
        for (const poi of POIS) {
          if (Math.hypot(x - poi.x, z - poi.z) < poi.radius + 6) return false;
        }
        for (const mp of WORLD_MICRO_POIS) {
          if (Math.hypot(x - mp.x, z - mp.z) < mp.radius + 5) return false;
        }
      }
      const id = `node_${idx++}`;
      this.nodes.set(id, {
        id,
        type,
        variant: Math.floor(rand() * 3),
        x,
        y,
        z,
        scale,
        rotY: rand() * Math.PI * 2,
        hp,
        maxHp: hp,
        alive: true,
        respawnAt: 0,
      });
      return true;
    };

    // Trees distributed by natural forest density (dense groves, open meadows, snow pines, swamp)
    let count = 0;
    let attempts = 0;
    while (count < 540 && attempts < 7500) {
      attempts++;
      const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 55);
      const z = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 55);
      const biome = getBiome(x, z);
      const density = getForestDensityAt(x, z);
      const allow =
        (biome === 'forest' && rand() < 0.22 + density * 0.78) ||
        (biome === 'plains' && rand() < 0.14) ||
        (biome === 'swamp' && rand() < 0.34) ||
        (biome === 'snow' && rand() < 0.42) ||
        (biome === 'mountain' && rand() < 0.26);
      if (allow) {
        if (trySpawn('tree', x, z, 100, 0.85 + rand() * 0.48)) count++;
      }
    }

    // Stone, Metal, Sulfur, and rare HQM nodes
    const spawnOre = (type: ResourceNodeType, target: number, hp: number, biomeFilter?: (b: string) => boolean) => {
      let n = 0;
      let tries = 0;
      while (n < target && tries < 6000) {
        tries++;
        const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 60);
        const z = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 60);
        const biome = getBiome(x, z);
        if (biome !== 'ocean' && (!biomeFilter || biomeFilter(biome))) {
          if (trySpawn(type, x, z, hp, 0.85 + rand() * 0.35)) n++;
        }
      }
    };
    spawnOre('stone_node', 155, 120);
    spawnOre('metal_node', 135, 140);
    spawnOre('sulfur_node', 115, 130);
    spawnOre('hqm_node', 72, 190, (b) => b === 'mountain' || b === 'snow' || rand() < 0.2);

    // Rich ore veins near Mining Outpost & Giant Excavator Pit
    for (const pId of ['poi_mining_outpost', 'poi_excavator']) {
      const poi = POIS.find((p) => p.id === pId);
      if (!poi) continue;
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const dist = poi.radius + 10 + rand() * 14;
        const nType: ResourceNodeType = i % 4 === 0 ? 'hqm_node' : i % 2 === 0 ? 'metal_node' : 'sulfur_node';
        trySpawn(nType, poi.x + Math.cos(ang) * dist, poi.z + Math.sin(ang) * dist, nType === 'hqm_node' ? 200 : 145, 1.05, true);
      }
    }

    // Hemp plants across forests, plains, swamps, beaches & desert edges
    let hemp = 0;
    let hTries = 0;
    while (hemp < 155 && hTries < 3600) {
      hTries++;
      const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 55);
      const z = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 55);
      const biome = getBiome(x, z);
      if (biome === 'forest' || biome === 'plains' || biome === 'swamp' || biome === 'beach' || biome === 'desert') {
        if (trySpawn('hemp', x, z, 10, 0.9 + rand() * 0.3)) hemp++;
      }
    }

    for (const node of this.nodes.values()) {
      const r = node.type === 'tree' ? 1.2 * node.scale : 1.5 * node.scale;
      this.nodeGrid.insert(node, node.x - r, node.x + r, node.z - r, node.z + r);
    }
  }

  private rollLootForContainer(type: ContainerType): (ItemStack | null)[] {
    const slots: (ItemStack | null)[] = Array(12).fill(null);
    const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const r = Math.random();

    if (type === 'barrel') {
      slots[0] = { itemId: 'scrap', qty: 4 + Math.floor(Math.random() * 8) };
      slots[1] = pick([
        { itemId: 'low_grade_fuel', qty: 10 + Math.floor(Math.random() * 14) },
        { itemId: 'metal_frag', qty: 18 + Math.floor(Math.random() * 24) },
        { itemId: 'cloth', qty: 14 + Math.floor(Math.random() * 18) },
        { itemId: 'wire', qty: 2 + Math.floor(Math.random() * 4) },
        { itemId: 'metal_pipe', qty: 1 + Math.floor(Math.random() * 2) },
        { itemId: 'gears', qty: 1 + Math.floor(Math.random() * 2) },
      ]);
      if (r < 0.26) slots[2] = { itemId: 'antirad_pills', qty: 1 };
      if (r > 0.78) slots[3] = { itemId: 'blueprint_fragment', qty: 1 };
    } else if (type === 'crate_wood') {
      slots[0] = { itemId: 'scrap', qty: 10 + Math.floor(Math.random() * 16) };
      slots[1] = pick([
        { itemId: 'metal_hatchet', qty: 1 },
        { itemId: 'metal_pickaxe', qty: 1 },
        { itemId: 'crossbow', qty: 1, ammo: 1 },
        { itemId: 'waterpipe_shotgun', qty: 1, ammo: 1 },
        { itemId: 'bone_knife', qty: 1 },
        { itemId: 'burlap_clothes', qty: 1 },
      ]);
      slots[2] = { itemId: 'bandage', qty: 2 + Math.floor(Math.random() * 3) };
      if (r < 0.5) slots[3] = { itemId: 'shotgun_shell', qty: 6 + Math.floor(Math.random() * 8) };
      if (r < 0.35) slots[4] = { itemId: 'sewing_kit', qty: 1 + Math.floor(Math.random() * 2) };
      if (r > 0.85) slots[5] = { itemId: 'keycard_green', qty: 1 };
    } else if (type === 'crate_component') {
      slots[0] = { itemId: 'scrap', qty: 14 + Math.floor(Math.random() * 16) };
      slots[1] = pick([
        { itemId: 'gears', qty: 2 + Math.floor(Math.random() * 3) },
        { itemId: 'metal_spring', qty: 1 + Math.floor(Math.random() * 2) },
        { itemId: 'sheet_metal', qty: 1 + Math.floor(Math.random() * 2) },
        { itemId: 'circuit_board', qty: 1 + Math.floor(Math.random() * 2) },
      ]);
      slots[2] = pick([
        { itemId: 'metal_pipe', qty: 2 + Math.floor(Math.random() * 3) },
        { itemId: 'wire', qty: 4 + Math.floor(Math.random() * 5) },
        { itemId: 'sewing_kit', qty: 2 + Math.floor(Math.random() * 2) },
        { itemId: 'battery_small', qty: 1 },
      ]);
      if (r < 0.25) slots[3] = { itemId: 'keycard_green', qty: 1 };
    } else if (type === 'crate_medical') {
      slots[0] = { itemId: 'medical_syringe', qty: 1 + Math.floor(Math.random() * 2) };
      slots[1] = { itemId: 'bandage', qty: 3 + Math.floor(Math.random() * 3) };
      slots[2] = { itemId: 'antirad_pills', qty: 1 + Math.floor(Math.random() * 2) };
      if (r < 0.45) slots[3] = { itemId: 'medkit', qty: 1 };
    } else if (type === 'crate_military') {
      slots[0] = { itemId: 'scrap', qty: 22 + Math.floor(Math.random() * 26) };
      slots[1] = { itemId: 'high_quality_metal', qty: 6 + Math.floor(Math.random() * 10) };
      slots[2] = pick([
        { itemId: 'm92_pistol', qty: 1, ammo: 15 },
        { itemId: 'smg', qty: 1, ammo: 24 },
        { itemId: 'mp5', qty: 1, ammo: 30 },
        { itemId: 'semi_auto_rifle', qty: 1, ammo: 16 },
        { itemId: 'pump_shotgun', qty: 1, ammo: 6 },
        { itemId: 'hazmat_suit', qty: 1 },
        { itemId: 'roadsign_armor', qty: 1 },
      ]);
      slots[3] = pick([
        { itemId: 'pistol_ammo', qty: 24 },
        { itemId: 'rifle_ammo', qty: 24 },
        { itemId: 'shotgun_shell', qty: 12 },
      ]);
      slots[4] = { itemId: 'medical_syringe', qty: 2 };
      if (r < 0.24) slots[5] = { itemId: 'keycard_blue', qty: 1 };
      else if (r < 0.42) slots[5] = { itemId: 'satchel_charge', qty: 1 };
    } else if (type === 'crate_elite') {
      slots[0] = { itemId: 'scrap', qty: 55 + Math.floor(Math.random() * 40) };
      slots[1] = { itemId: 'high_quality_metal', qty: 18 + Math.floor(Math.random() * 18) };
      slots[2] = pick([
        { itemId: 'lr300', qty: 1, ammo: 30 },
        { itemId: 'assault_rifle', qty: 1, ammo: 30 },
        { itemId: 'bolt_sniper', qty: 1, ammo: 4 },
        { itemId: 'mp5', qty: 1, ammo: 30 },
      ]);
      slots[3] = pick([
        { itemId: 'metal_chestplate', qty: 1 },
        { itemId: 'heavy_armor', qty: 1 },
        { itemId: 'hazmat_suit', qty: 1 },
      ]);
      slots[4] = pick([
        { itemId: 'c4_charge', qty: 1 },
        { itemId: 'rocket', qty: 1 },
        { itemId: 'targeting_computer', qty: 1 },
        { itemId: 'battery_large', qty: 1 },
      ]);
      slots[5] = { itemId: 'rifle_ammo', qty: 36 };
      slots[6] = { itemId: 'tech_trash', qty: 3 + Math.floor(Math.random() * 3) };
    } else if (type === 'crate_secret') {
      slots[0] = { itemId: 'scrap', qty: 30 + Math.floor(Math.random() * 25) };
      slots[1] = { itemId: r < 0.45 ? 'keycard_red' : 'keycard_blue', qty: 1 };
      slots[2] = { itemId: 'blueprint_fragment', qty: 1 + Math.floor(Math.random() * 2) };
      slots[3] = pick([
        { itemId: 'salvaged_icepick', qty: 1 },
        { itemId: 'salvaged_axe', qty: 1 },
        { itemId: 'jackhammer', qty: 1 },
        { itemId: 'hazmat_suit', qty: 1 },
        { itemId: 'cctv_camera', qty: 1 },
      ]);
      slots[4] = { itemId: 'tech_trash', qty: 2 };
    } else if (type === 'airdrop') {
      slots[0] = { itemId: 'scrap', qty: 75 };
      slots[1] = { itemId: 'high_quality_metal', qty: 30 };
      slots[2] = pick([
        { itemId: 'lr300', qty: 1, ammo: 30 },
        { itemId: 'assault_rifle', qty: 1, ammo: 30 },
        { itemId: 'bolt_sniper', qty: 1, ammo: 4 },
        { itemId: 'rocket_launcher', qty: 1, ammo: 1 },
      ]);
      slots[3] = { itemId: 'heavy_armor', qty: 1 };
      slots[4] = pick([
        { itemId: 'c4_charge', qty: 2 },
        { itemId: 'rocket', qty: 2 },
      ]);
      slots[5] = { itemId: 'rifle_ammo', qty: 40 };
      slots[6] = { itemId: 'medkit', qty: 2 };
    }
    return slots;
  }

  private generatePoiContainers() {
    const existingIds = new Set(this.containers.keys());
    const rand = seededRand(998877);

    const addPoiContainer = (id: string, type: ContainerType, x: number, y: number, z: number, rotY: number) => {
      if (existingIds.has(id)) return;
      const container: InternalContainer = {
        id,
        type,
        x,
        y,
        z,
        rotY,
        items: this.rollLootForContainer(type),
        respawnAt: 0,
      };
      this.containers.set(id, container);
      this.db.stmts.UpsertContainer.run(
        container.id,
        container.type,
        container.x,
        container.y,
        container.z,
        container.rotY,
        JSON.stringify(container.items),
        null,
        0,
      );
    };

    // 1. Missile Silo Special Vault (4 Elite Crates inside Red Keycard Vault Room at y = -14!)
    const sx = MISSILE_SILO_POS.x;
    const sz = MISSILE_SILO_POS.z;
    const vaultY = MISSILE_SILO_POS.vaultHeight;
    const vaultCoords: [number, number][] = [
      [sx + 9.2, sz - 2.6],
      [sx + 11.8, sz - 2.6],
      [sx + 9.2, sz + 2.6],
      [sx + 11.8, sz + 2.6],
    ];
    vaultCoords.forEach(([vx, vz], idx) => {
      addPoiContainer(`poi_v2_silo_elite_${idx}`, 'crate_elite', vx, vaultY, vz, -Math.PI * 0.5);
    });

    // Missile Silo Mid Gallery & Surface Pad crates
    addPoiContainer(`poi_v2_silo_mid_0`, 'crate_military', sx - 8.5, MISSILE_SILO_POS.midHeight, sz - 8.5, 0.3);
    addPoiContainer(`poi_v2_silo_mid_1`, 'crate_medical', sx + 8.5, MISSILE_SILO_POS.midHeight, sz - 8.5, 1.2);
    addPoiContainer(`poi_v2_silo_mid_2`, 'crate_component', sx - 8.5, MISSILE_SILO_POS.midHeight, sz + 8.5, 2.1);
    addPoiContainer(`poi_v2_silo_top_0`, 'crate_military', sx + 18, MISSILE_SILO_POS.padHeight, sz - 18, 0.8);
    addPoiContainer(`poi_v2_silo_top_1`, 'barrel', sx - 18, MISSILE_SILO_POS.padHeight, sz + 18, 0.4);

    // 2. Oil Rig Offshore Multi-Level Loot & Heavy Hackable Crate
    const ox = OIL_RIG_POS.x;
    const oz = OIL_RIG_POS.z;
    addPoiContainer('poi_v2_oilrig_dock_0', 'barrel', ox - 24, OIL_RIG_POS.dockY, oz - 5, 0.3);
    addPoiContainer('poi_v2_oilrig_dock_1', 'crate_wood', ox - 22, OIL_RIG_POS.dockY, oz + 7, 1.2);
    addPoiContainer('poi_v2_oilrig_d1_storage_0', 'crate_component', ox - 14, OIL_RIG_POS.deck1Y, oz + 10, 0.4);
    addPoiContainer('poi_v2_oilrig_d1_storage_1', 'crate_wood', ox - 10, OIL_RIG_POS.deck1Y, oz + 12, 1.8);
    addPoiContainer('poi_v2_oilrig_d1_elec_0', 'crate_secret', ox + 13, OIL_RIG_POS.deck1Y, oz + 11, -0.6);
    addPoiContainer('poi_v2_oilrig_d2_lab_0', 'crate_medical', ox - 12, OIL_RIG_POS.deck2Y, oz - 7, 0.9);
    addPoiContainer('poi_v2_oilrig_d2_lab_1', 'crate_military', ox - 14, OIL_RIG_POS.deck2Y, oz - 4, 2.1);
    addPoiContainer('poi_v2_oilrig_d2_sec_0', 'crate_military', ox + 12, OIL_RIG_POS.deck2Y, oz - 7, -1.2);
    addPoiContainer('poi_v2_oilrig_d2_sec_1', 'crate_secret', ox + 14, OIL_RIG_POS.deck2Y, oz - 4, 0.5);
    addPoiContainer('poi_v2_oilrig_d3_ctrl_0', 'crate_military', ox - 11, OIL_RIG_POS.deck3Y, oz - 9, 1.1);
    addPoiContainer('poi_v2_oilrig_d3_vault_0', 'crate_elite', ox + 10, OIL_RIG_POS.deck3Y, oz + 7, -1.57);
    addPoiContainer('poi_v2_oilrig_d3_vault_1', 'crate_elite', ox + 12.5, OIL_RIG_POS.deck3Y, oz + 9.5, -1.57);
    addPoiContainer('poi_v2_oilrig_d3_vault_2', 'crate_military', ox + 10, OIL_RIG_POS.deck3Y, oz + 11, 0.4);

    if (!existingIds.has('oil_rig_heavy_crate')) {
      const heavyCrate: InternalContainer = {
        id: 'oil_rig_heavy_crate',
        type: 'crate_elite',
        x: ox + 1,
        y: OIL_RIG_POS.deck3Y,
        z: oz - 14,
        rotY: 0,
        items: this.rollLootForContainer('crate_elite'),
        respawnAt: 0,
        lockedUntil: Date.now() + 86_400_000,
      };
      this.containers.set(heavyCrate.id, heavyCrate);
      this.db.stmts.UpsertContainer.run(
        heavyCrate.id,
        heavyCrate.type,
        heavyCrate.x,
        heavyCrate.y,
        heavyCrate.z,
        heavyCrate.rotY,
        JSON.stringify(heavyCrate.items),
        null,
        0,
      );
    }

    // 3. All other POIs across 2600m world
    for (const poi of POIS) {
      if (poi.safeZone || poi.type === 'missile_silo' || poi.type === 'oil_rig') continue;
      const count =
        poi.type === 'launch_site' || poi.type === 'airfield' || poi.type === 'military_base'
          ? 10
          : poi.cardTier === 'blue' || poi.cardTier === 'red'
            ? 8
            : 6;

      for (let i = 0; i < count; i++) {
        const id = `poi_v2_cont_${poi.id}_${i}`;
        if (existingIds.has(id)) continue;
        const ang = (i / count) * Math.PI * 2 + rand() * 0.45;
        const dist = 7 + rand() * (poi.radius * 0.65);
        const x = poi.x + Math.cos(ang) * dist;
        const z = poi.z + Math.sin(ang) * dist;
        const y = poi.padHeight ?? getTerrainHeight(x, z);

        let cType: ContainerType = 'barrel';
        if (poi.cardTier === 'red') {
          cType = i === 0 ? 'crate_elite' : i === 1 ? 'crate_secret' : i % 3 === 0 ? 'crate_medical' : 'crate_military';
        } else if (poi.cardTier === 'blue') {
          cType = i === 0 ? 'crate_secret' : i % 3 === 0 ? 'crate_military' : i % 3 === 1 ? 'crate_component' : 'crate_medical';
        } else if (poi.cardTier === 'green') {
          cType = i === 0 ? 'crate_secret' : i % 3 === 0 ? 'crate_component' : i % 2 === 0 ? 'crate_wood' : 'barrel';
        } else {
          cType = i % 3 === 0 ? 'crate_component' : i % 2 === 0 ? 'crate_wood' : 'barrel';
        }

        addPoiContainer(id, cType, x, y, z, rand() * Math.PI * 2);
      }
    }

    // 3. Micro-POI Containers (roadblocks, camps, ruins, shacks, caves)
    for (const mp of WORLD_MICRO_POIS) {
      if (mp.kind === 'ruined_bridge') continue;
      const count = mp.kind === 'checkpoint' || mp.kind === 'cave' ? 2 : 1;
      for (let i = 0; i < count; i++) {
        const id = `mpoi_cont_${mp.id}_${i}`;
        if (existingIds.has(id)) continue;
        const ang = mp.rotY + i * 2.1 + 0.6;
        const dist = mp.kind === 'shack' ? 1.8 : 2.6 + i * 1.4;
        const x = mp.x + Math.cos(ang) * dist;
        const z = mp.z + Math.sin(ang) * dist;
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 0.4) continue;
        const cType: ContainerType =
          mp.kind === 'checkpoint'
            ? i === 0
              ? 'crate_component'
              : 'barrel'
            : mp.kind === 'cave' || mp.kind === 'shack'
              ? 'crate_wood'
              : 'barrel';
        addPoiContainer(id, cType, x, y, z, rand() * Math.PI * 2);
      }
    }
  }

  private generateWorldInteractables() {
    this.interactableDoors = [];
    const addIt = (it: WorldInteractableState) => {
      this.interactables.set(it.id, it);
      if (it.kind === 'keycard_door' || it.kind === 'oneway_door') {
        this.interactableDoors.push(it);
      }
    };

    // 1. Missile Silo Elevator, Red Keycard Vault Door, and One-Way Exit Door + Switch
    const sx = MISSILE_SILO_POS.x;
    const sz = MISSILE_SILO_POS.z;
    addIt({
      id: 'silo_elevator',
      kind: 'elevator',
      poiId: 'poi_missile_silo',
      x: sx,
      y: MISSILE_SILO_POS.padHeight,
      z: sz,
      rotY: 0,
      label: 'Лифт Ракетной Шахты (Этажи 16м / 2м / -14м)',
      currentY: MISSILE_SILO_POS.padHeight,
      targetFloor: 0,
      floorHeights: [MISSILE_SILO_POS.padHeight, MISSILE_SILO_POS.midHeight, MISSILE_SILO_POS.vaultHeight],
    });

    addIt({
      id: 'silo_red_door',
      kind: 'keycard_door',
      poiId: 'poi_missile_silo',
      x: sx + 6.4,
      y: MISSILE_SILO_POS.vaultHeight,
      z: sz,
      rotY: 0,
      label: 'Шлюз Хранилища [Красная карта]',
      cardTier: 'red',
      isOpen: false,
      unlockUntil: 0,
    });

    addIt({
      id: 'silo_exit_door',
      kind: 'oneway_door',
      poiId: 'poi_missile_silo',
      x: sx - 23.5,
      y: MISSILE_SILO_POS.padHeight,
      z: sz,
      rotY: 0,
      label: 'Аварийный выход шахты (Только изнутри)',
      isOpen: false,
      unlockUntil: 0,
      linkedDoorId: 'silo_exit_switch',
    });

    addIt({
      id: 'silo_exit_switch',
      kind: 'oneway_switch',
      poiId: 'poi_missile_silo',
      x: sx - 21.0,
      y: MISSILE_SILO_POS.padHeight,
      z: sz - 2.2,
      rotY: 0,
      label: 'Рычаг аварийного выхода',
      isOpen: false,
      linkedDoorId: 'silo_exit_door',
      insideCheck: {
        x: sx - 19.2,
        yMin: MISSILE_SILO_POS.padHeight - 2.5,
        yMax: MISSILE_SILO_POS.padHeight + 4.5,
        z: sz,
        radius: 3.4,
      },
    });

    // 2. Oil Rig Offshore Interactables (Fuse Switch, Green/Blue/Red Card Doors, Recycler)
    const ox = OIL_RIG_POS.x;
    const oz = OIL_RIG_POS.z;
    addIt({
      id: 'oil_rig_fuse_switch',
      kind: 'oil_rig_switch',
      poiId: 'poi_oil_rig',
      x: ox + 10,
      y: OIL_RIG_POS.deck1Y,
      z: oz + 12,
      rotY: 0,
      label: 'Щиток питания Oil Rig (Включить питание карт-доступа)',
      isOpen: false,
    });
    addIt({
      id: 'door_oil_rig_green',
      kind: 'keycard_door',
      poiId: 'poi_oil_rig',
      x: ox - 7.5,
      y: OIL_RIG_POS.deck2Y,
      z: oz - 6,
      rotY: 0,
      label: 'Лаборатория Oil Rig [Зелёная карта]',
      cardTier: 'green',
      isOpen: false,
      unlockUntil: 0,
    });
    addIt({
      id: 'door_oil_rig_blue',
      kind: 'keycard_door',
      poiId: 'poi_oil_rig',
      x: ox + 7.5,
      y: OIL_RIG_POS.deck2Y,
      z: oz - 6,
      rotY: 0,
      label: 'Серверная Oil Rig [Синяя карта]',
      cardTier: 'blue',
      isOpen: false,
      unlockUntil: 0,
    });
    addIt({
      id: 'door_oil_rig_red',
      kind: 'keycard_door',
      poiId: 'poi_oil_rig',
      x: ox + 5.5,
      y: OIL_RIG_POS.deck3Y,
      z: oz + 8,
      rotY: 0,
      label: 'Сейф-Хранилище Oil Rig [Красная карта]',
      cardTier: 'red',
      isOpen: false,
      unlockUntil: 0,
    });
    const oilRecId = 'rec_it_poi_oil_rig';
    const oilStId = 'st_recycler_poi_oil_rig';
    addIt({
      id: oilRecId,
      kind: 'recycler',
      poiId: 'poi_oil_rig',
      x: ox - 15,
      y: OIL_RIG_POS.deck2Y,
      z: oz + 12,
      rotY: 0,
      label: 'Переработчик (Oil Rig)',
    });
    if (!this.stations.has(oilStId)) {
      const oilSt: ProcessingStationState = {
        id: oilStId,
        kind: 'recycler',
        label: 'Переработчик (Oil Rig)',
        x: ox - 15,
        y: OIL_RIG_POS.deck2Y,
        z: oz + 12,
        rotY: 0,
        fuel: null,
        inputs: Array(4).fill(null),
        outputs: Array(4).fill(null),
        isRunning: false,
        progress: 0,
      };
      this.stations.set(oilStId, oilSt);
      this.db.stmts.UpsertStation.run(
        oilSt.id,
        oilSt.kind,
        oilSt.label,
        oilSt.x,
        oilSt.y,
        oilSt.z,
        oilSt.rotY,
        null,
        null,
        JSON.stringify(oilSt.inputs),
        JSON.stringify(oilSt.outputs),
        0,
        0,
      );
    }

    // 3. Keycard Vault Doors on Tiered Monuments
    for (const poi of POIS) {
      if (!poi.cardTier || poi.type === 'missile_silo' || poi.type === 'oil_rig') continue;
      const py = poi.padHeight ?? getTerrainHeight(poi.x, poi.z);
      addIt({
        id: `door_${poi.id}`,
        kind: 'keycard_door',
        poiId: poi.id,
        x: poi.x + 5.2,
        y: py + 0.25,
        z: poi.z,
        rotY: 0,
        label: `Дверь (${poi.cardTier === 'red' ? 'Красная' : poi.cardTier === 'blue' ? 'Синяя' : 'Зелёная'} карта)`,
        cardTier: poi.cardTier,
        isOpen: false,
        unlockUntil: 0,
      });
    }

    // 4. Monument Recyclers (synced with server-ticked ProcessingStationState)
    const recyclerPoiIds = [
      'poi_outpost',
      'poi_bandit_camp',
      'poi_supermarket',
      'poi_mining_outpost',
      'poi_junkyard',
      'poi_harbor',
      'poi_water_treatment',
      'poi_train_yard',
      'poi_airfield',
    ];
    for (const pId of recyclerPoiIds) {
      const poi = POIS.find((p) => p.id === pId);
      if (!poi) continue;
      const py = poi.padHeight ?? getTerrainHeight(poi.x, poi.z);
      const rx = poi.x - 10;
      const rz = poi.z + 8;
      const itId = `rec_it_${poi.id}`;
      addIt({
        id: itId,
        kind: 'recycler',
        poiId: poi.id,
        x: rx,
        y: py + 0.25,
        z: rz,
        rotY: 0,
        label: `Переработчик (${poi.name})`,
      });

      const stId = `st_recycler_${poi.id}`;
      if (!this.stations.has(stId)) {
        const st: ProcessingStationState = {
          id: stId,
          kind: 'recycler',
          label: `Переработчик (${poi.name})`,
          x: rx,
          y: py + 0.25,
          z: rz,
          rotY: 0,
          fuel: null,
          inputs: Array(4).fill(null),
          outputs: Array(4).fill(null),
          isRunning: false,
          progress: 0,
        };
        this.stations.set(stId, st);
        this.db.stmts.UpsertStation.run(
          st.id,
          st.kind,
          st.label,
          st.x,
          st.y,
          st.z,
          st.rotY,
          null,
          null,
          JSON.stringify(st.inputs),
          JSON.stringify(st.outputs),
          0,
          0,
        );
      }
    }
  }

  private spawnNpcs() {
    const addNpc = (id: string, type: NpcType, name: string, x: number, z: number, hp: number, fixedY?: number, patrolRadius = 12) => {
      const y = fixedY !== undefined ? fixedY : getTerrainHeight(x, z);
      this.npcs.set(id, {
        id,
        type,
        name,
        x,
        y,
        z,
        yaw: Math.random() * Math.PI * 2,
        hp,
        maxHp: hp,
        state: 'patrol',
        alive: true,
        homeX: x,
        homeZ: z,
        fixedY,
        patrolRadius,
        patrolAngle: Math.random() * Math.PI * 2,
        respawnAt: 0,
        lastAttackAt: 0,
        targetPlayerId: null,
      });
    };

    // Outpost Traders & Guards
    addNpc('npc_trader_1', 'trader', 'Торговец Артур', -26, 108, 9999);
    addNpc('npc_trader_2', 'trader', 'Оружейник Макс', -14, 114, 9999);
    addNpc('npc_guard_1', 'guard', 'Охранник Аванпоста', -4, 98, 160);
    addNpc('npc_guard_2', 'guard', 'Охранник Аванпоста', -36, 122, 160);

    // Bandit Camp & Fishing Village Safe Traders
    addNpc('npc_trader_bandit', 'trader', 'Скупщик Бандитов', -540, 190, 9999);
    addNpc('npc_trader_fisher', 'trader', 'Рыбак Семён', 540, 810, 9999);

    // Tiered Monument Guards & Scientists
    addNpc('npc_sup_1', 'patrol', 'Мародёр Супермаркета', -195, 244, 115);
    addNpc('npc_sat_1', 'scientist', 'Учёный Спутников', 330, 336, 125);
    addNpc('npc_sew_1', 'scientist', 'Учёный Канализации', -362, -125, 125);
    addNpc('npc_wt_1', 'scientist', 'Оператор Водоочистки', -580, -390, 130);
    addNpc('npc_pp_1', 'scientist', 'Инженер Электростанции', -220, -500, 135);
    addNpc('npc_ty_1', 'patrol', 'Патрульный Депо', 260, -240, 140);
    addNpc('npc_air_1', 'patrol', 'Пехотинец Аэродрома', 692, -80, 150);
    addNpc('npc_air_2', 'scientist', 'Учёный Аэродрома', 715, -92, 135);
    addNpc('npc_exc_1', 'patrol', 'Наёмник Карьера', 760, 430, 155);
    addNpc('npc_arc_1', 'scientist', 'Арктический Биолог', -560, -840, 140);
    addNpc('npc_bun_1', 'patrol', 'Страж Бункера К-9', -110, -890, 165);
    addNpc('npc_ls_1', 'scientist', 'Учёный Космодрома', 840, -520, 155);
    addNpc('npc_ls_2', 'patrol', 'Спецназ Космодрома', 822, -510, 170);

    // Military Radar Base + Boss
    addNpc('npc_mil_sci1', 'scientist', 'Учёный "Радара"', 155, -675, 135);
    addNpc('npc_mil_patrol', 'patrol', 'Спецназовец "Радара"', 175, -688, 155);
    addNpc('npc_boss_1', 'boss', 'Босс Джаггернаут', 165, -680, 440);

    // Missile Silo Underground Defenders (surface, mid deck y=2, vault deck y=-14)
    const sx = MISSILE_SILO_POS.x;
    const sz = MISSILE_SILO_POS.z;
    addNpc('npc_silo_top', 'patrol', 'Охрана Шахты', sx + 14, sz + 14, 160, MISSILE_SILO_POS.padHeight + 0.25, 6);
    addNpc('npc_silo_mid1', 'scientist', 'Учёный Шахты', sx - 8, sz - 8, 150, MISSILE_SILO_POS.midHeight, 3);
    addNpc('npc_silo_mid2', 'patrol', 'Штурмовик Шахты', sx + 8, sz + 8, 175, MISSILE_SILO_POS.midHeight, 3);
    addNpc('npc_silo_vault', 'scientist', 'Элитный Учёный Шахты', sx, sz - 8, 190, MISSILE_SILO_POS.vaultHeight, 4);

    // Oil Rig Offshore Patrol Scientists across multiple steel decks
    const ox = OIL_RIG_POS.x;
    const oz = OIL_RIG_POS.z;
    addNpc('npc_oil_dock', 'scientist', 'Охрана причала Oil Rig', ox - 20, oz, 145, OIL_RIG_POS.dockY, 4.5);
    addNpc('npc_oil_d1_a', 'scientist', 'Учёный Палубы 1 (Oil Rig)', ox - 5, oz + 8, 155, OIL_RIG_POS.deck1Y, 7.5);
    addNpc('npc_oil_d1_b', 'scientist', 'Техник Палубы 1 (Oil Rig)', ox + 8, oz - 6, 155, OIL_RIG_POS.deck1Y, 7.5);
    addNpc('npc_oil_d2_a', 'scientist', 'Учёный Лаборатории (Oil Rig)', ox - 2, oz - 4, 165, OIL_RIG_POS.deck2Y, 8);
    addNpc('npc_oil_d2_b', 'scientist', 'Штурмовик Палубы 2 (Oil Rig)', ox + 8, oz + 8, 175, OIL_RIG_POS.deck2Y, 8);
    addNpc('npc_oil_d3_a', 'scientist', 'Офицер Охраны (Oil Rig)', ox, oz - 6, 185, OIL_RIG_POS.deck3Y, 8);
    addNpc('npc_oil_d3_b', 'heavy_scientist', 'Тяжёлый Учёный (Oil Rig)', ox + 6, oz + 2, 260, OIL_RIG_POS.deck3Y, 6);

    // Wildlife across 2600m island (biome-matched habitats)
    const rand = seededRand(554433);
    const animalConfigs: { type: NpcType; name: string; count: number; hp: number; biomes: string[] }[] = [
      { type: 'deer', name: 'Олень', count: 18, hp: 65, biomes: ['plains', 'forest'] },
      { type: 'boar', name: 'Кабан', count: 15, hp: 90, biomes: ['forest', 'swamp', 'plains'] },
      { type: 'wolf', name: 'Волк', count: 14, hp: 105, biomes: ['forest', 'snow', 'mountain'] },
      { type: 'bear', name: 'Медведь', count: 9, hp: 220, biomes: ['mountain', 'snow', 'forest'] },
    ];
    let aIdx = 0;
    for (const cfg of animalConfigs) {
      let spawned = 0;
      let tries = 0;
      while (spawned < cfg.count && tries < 2200) {
        tries++;
        const x = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 80);
        const z = (rand() * 2 - 1) * (WORLD_HALF_SIZE - 80);
        const water = getWaterSurfaceAt(x, z);
        if (water.hasWater) continue;
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 1.1 || getRoadFactor(x, z) > 0.22 || getTerrainSlope(x, z) > 0.44) continue;
        if (!cfg.biomes.includes(getBiome(x, z))) continue;
        if (POIS.some((p) => Math.hypot(x - p.x, z - p.z) < p.radius + 25)) continue;
        addNpc(`npc_wild_${aIdx++}`, cfg.type, cfg.name, x, z, cfg.hp);
        spawned++;
      }
    }
  }

  private startLoop() {
    let lastTick = Date.now();
    setInterval(() => {
      const now = Date.now();
      const dt = Math.min(0.2, (now - lastTick) / 1000);
      lastTick = now;
      this.stepSimulation(dt, now);
    }, 66);

    setInterval(() => {
      this.flushDirtyPlayers();
      this.flushDirtyStructures();
      this.flushDirtyVehicles();
      this.db.stmts.SetWorldMeta.run('timeOfDay', String(this.timeOfDay));
    }, 5000);
  }

  private stepSimulation(dt: number, now: number) {
    // 1. Advance day/night cycle & synchronized weather phases
    this.timeOfDay = (this.timeOfDay + (dt / 720) * this.worldConfig.daySpeed) % 1;

    if (now >= this.nextWeatherChangeAt) {
      this.nextWeatherChangeAt = now + 90_000 + Math.random() * 65_000;
      const phases: { type: WeatherType; intensity: number; windStrength: number; fogDensity: number }[] = [
        { type: 'clear', intensity: 0, windStrength: 0.22, fogDensity: 1.0 },
        { type: 'cloudy', intensity: 0.45, windStrength: 0.36, fogDensity: 1.15 },
        { type: 'windy', intensity: 0.65, windStrength: 0.85, fogDensity: 1.05 },
        { type: 'rain', intensity: 0.68, windStrength: 0.48, fogDensity: 1.45 },
        { type: 'heavy_rain', intensity: 0.92, windStrength: 0.68, fogDensity: 1.75 },
        { type: 'fog', intensity: 0.78, windStrength: 0.18, fogDensity: 2.35 },
        { type: 'storm', intensity: 1.0, windStrength: 0.92, fogDensity: 1.85 },
        { type: 'snow', intensity: 0.82, windStrength: 0.55, fogDensity: 1.65 },
      ];
      const next =
        Math.random() < 0.48
          ? phases[Math.random() < 0.55 ? 0 : 1]
          : phases[2 + Math.floor(Math.random() * (phases.length - 2))];
      this.weather = {
        type: next.type,
        intensity: next.intensity,
        windStrength: next.windStrength,
        windAngle: (this.weather.windAngle + (Math.random() - 0.5) * 1.4) % (Math.PI * 2),
        fogDensity: next.fogDensity,
      };
    }

    // 2. Respawn depleted resource nodes
    for (const node of this.nodes.values()) {
      if (!node.alive && node.respawnAt > 0 && now >= node.respawnAt) {
        node.alive = true;
        node.hp = node.maxHp;
        node.respawnAt = 0;
        node.weakspotActive = false;
        node.weakspotAngle = undefined;
        node.weakspotHeight = undefined;
        this.broadcast({ type: 'node_update', node: this.publicNode(node) });
      }
    }

    // 3. Respawn POI containers & clean old dropped loot bags
    for (const c of Array.from(this.containers.values())) {
      if (
        (c.type === 'barrel' ||
          c.type === 'crate_wood' ||
          c.type === 'crate_military' ||
          c.type === 'crate_elite' ||
          c.type === 'crate_medical' ||
          c.type === 'crate_component' ||
          c.type === 'crate_secret') &&
        c.respawnAt > 0 &&
        now >= c.respawnAt
      ) {
        c.items = this.rollLootForContainer(c.type);
        c.respawnAt = 0;
        if (c.id === 'oil_rig_heavy_crate') {
          c.lockedUntil = now + 86_400_000;
        }
        this.db.stmts.UpsertContainer.run(c.id, c.type, c.x, c.y, c.z, c.rotY, JSON.stringify(c.items), c.structureId || null, 0);
        this.broadcast({ type: 'container_update', container: this.publicContainer(c) });
      } else if (c.type === 'loot_bag' && c.respawnAt > 0 && now >= c.respawnAt) {
        this.containers.delete(c.id);
        this.broadcast({ type: 'container_remove', id: c.id });
      }
    }

    // 4. World Interactables (Elevators & Keycard/One-Way Doors)
    for (const it of this.interactables.values()) {
      if (it.kind === 'elevator' && it.floorHeights && typeof it.targetFloor === 'number') {
        const targetY = it.floorHeights[it.targetFloor] ?? it.y;
        const curY = it.currentY ?? it.y;
        const diff = targetY - curY;
        if (Math.abs(diff) > 0.04) {
          const step = Math.sign(diff) * Math.min(Math.abs(diff), 5.5 * dt);
          it.currentY = curY + step;
          it.y = it.currentY;
        } else {
          it.currentY = targetY;
          it.y = targetY;
        }
      } else if ((it.kind === 'keycard_door' || it.kind === 'oneway_door') && it.isOpen && it.unlockUntil && now >= it.unlockUntil) {
        it.isOpen = false;
        it.unlockUntil = 0;
        if (it.linkedDoorId) {
          const sw = this.interactables.get(it.linkedDoorId);
          if (sw) sw.isOpen = false;
        }
        this.broadcast({ type: 'interactable_update', interactable: it });
      }
    }

    // 5. Processing Stations (Furnace, Refinery, Recycler)
    this.stepStations(dt);

    // 6. Dynamic World Events (Airdrop, Hackable Crate, Patrol Convoy, Boss Surge, Oil Rig)
    this.stepOilRig(now);
    this.stepWorldEvents(now);

    // 7. Vehicles respawn & driver safety
    this.stepVehicles(dt, now);

    // 8. Update NPCs (vision cone, hearing, cover, terrain avoidance)
    this.stepNpcs(dt, now);

    // 9. Update Player Crafting Queue, Survival Vitals & Playtime
    for (const p of this.playersById.values()) {
      if (!p.ws || p.ws.readyState !== 1) continue;

      if (p.alive) {
        p.playTimeAccum += dt;
        if (p.playTimeAccum >= 1) {
          const wholeSec = Math.floor(p.playTimeAccum);
          p.playTimeAccum -= wholeSec;
          this.trackStat(p, 'playTimeSec', wholeSec);
        }

        // Process server-side crafting queue
        if (p.craftingQueue.length > 0) {
          const head = p.craftingQueue[0];
          if (now >= head.endsAt) {
            p.craftingQueue.shift();
            this.giveItem(p, head.outputItemId, head.outputQty);
            this.trackStat(p, 'itemsCrafted', head.outputQty);
            this.awardXp(p, 15);
            if (p.ws) this.send(p.ws, { type: 'sfx', kind: 'craft_done' });
            this.sendToast(p, `Готово: ${ITEMS[head.outputItemId]?.name || head.outputItemId} x${head.outputQty}`, 'success');
            if (p.craftingQueue.length > 0) {
              const next = p.craftingQueue[0];
              const dur = next.endsAt - next.startedAt;
              next.startedAt = now;
              next.endsAt = now + dur;
            }
          }
        }

        p.inSafeZone = isInSafeZone(p.x, p.z);
        const ambientTemp = getAmbientTemp(p.x, p.z, this.timeOfDay);
        const { radProtect, coldProtect } = this.getPlayerDefenseTotals(p);
        p.temp = ambientTemp < 10 ? ambientTemp + (10 - ambientTemp) * coldProtect * 0.75 : ambientTemp;
        const rawRadPerSec = getZoneRadiation(p.x, p.z) * this.worldConfig.radScale;
        const radPerSec = rawRadPerSec * Math.max(0, 1 - radProtect);

        p.hunger = Math.max(0, p.hunger - dt * 0.14);
        p.thirst = Math.max(0, p.thirst - dt * 0.2);

        if (radPerSec > 0.01) {
          p.rad = Math.min(100, p.rad + radPerSec * dt);
        } else {
          p.rad = Math.max(0, p.rad - dt * 0.85);
        }

        const waterAtPlayer = getWaterSurfaceAt(p.x, p.z);
        const headSubmerged = waterAtPlayer.hasWater && !waterAtPlayer.frozen && p.y < waterAtPlayer.waterY - 1.55;
        if (headSubmerged) {
          p.oxygen = Math.max(0, p.oxygen - dt * 6.5);
        } else {
          p.oxygen = Math.min(100, p.oxygen + dt * 22);
        }

        let hpDelta = 0;
        if (p.hunger > 45 && p.thirst > 45 && p.rad < 10 && p.temp > 0 && p.oxygen > 20 && p.hp < p.maxHp) {
          hpDelta += 0.8 * dt;
        }
        if (p.hunger <= 0) hpDelta -= 1.2 * dt;
        if (p.thirst <= 0) hpDelta -= 1.5 * dt;
        if (p.temp <= -5) hpDelta -= 0.7 * dt * Math.max(0.15, 1 - coldProtect);
        if (p.rad >= 25) hpDelta -= (p.rad / 25) * 1.4 * dt;
        if (p.oxygen <= 0) hpDelta -= 12 * dt;

        if (hpDelta !== 0) {
          p.hp = Math.max(0, Math.min(p.maxHp, p.hp + hpDelta));
          if (p.hp <= 0) {
            if (p.oxygen <= 0) {
              this.killPlayer(p, { causeKind: 'drown', cause: 'Утопление' });
            } else if (p.rad >= 25) {
              this.killPlayer(p, { causeKind: 'radiation', cause: 'Лучевая болезнь' });
            } else if (p.temp <= -5) {
              this.killPlayer(p, { causeKind: 'cold', cause: 'Переохлаждение' });
            } else if (p.thirst <= 0) {
              this.killPlayer(p, { causeKind: 'thirst', cause: 'Обезвоживание' });
            } else {
              this.killPlayer(p, { causeKind: 'hunger', cause: 'Голод' });
            }
          }
        }

        p.workbenchLevel = this.getPlayerWorkbenchLevel(p);
        p.buildingAuthorized = this.canBuildAt(p, p.x, p.z);
        p.dirtySave = true;
      }
    }

    // 10. Broadcast snapshot to online clients
    this.broadcastSnapshots();
  }

  private stepWorldEvents(now: number) {
    // Check hackable locked crate completion (including Oil Rig heavy crate)
    for (const ev of this.events) {
      if ((ev.type === 'locked_crate' || ev.type === 'oil_rig') && ev.containerId && ev.hackEndsAt && now >= ev.hackEndsAt) {
        const c = this.containers.get(ev.containerId);
        if (c && c.lockedUntil && c.lockedUntil > 0) {
          c.lockedUntil = 0;
          c.respawnAt = now + Math.round(480_000 * this.worldConfig.lootRespawnMult);
          this.broadcast({ type: 'container_update', container: this.publicContainer(c) });
          this.broadcastToast(`Взломанный спецконтейнер открыт в квадрате ${getMapGridCoord(ev.x, ev.z)}!`, 'success');
        }
        ev.hackEndsAt = undefined;
      }
    }

    // Cleanup expired events & temporary event NPCs (never delete persistent ev_oil_rig)
    const activeIds = new Set<string>();
    const kept: WorldEventInfo[] = [];
    for (const ev of this.events) {
      if (ev.type === 'oil_rig' || now < ev.expiresAt) {
        kept.push(ev);
        activeIds.add(ev.id);
      } else {
        for (const [npcId, npc] of this.npcs.entries()) {
          if (npc.eventId === ev.id) {
            this.npcs.delete(npcId);
          }
        }
        if (ev.containerId && ev.type === 'locked_crate') {
          const c = this.containers.get(ev.containerId);
          if (c) {
            this.containers.delete(ev.containerId);
            this.broadcast({ type: 'container_remove', id: ev.containerId });
          }
        }
      }
    }
    this.events = kept;

    if (now >= this.nextEventAt) {
      this.nextEventAt = now + 110_000;
      const onlineCount = Array.from(this.playersById.values()).filter((p) => p.ws && p.ws.readyState === 1).length;
      if (onlineCount > 0 && this.events.length < 3) {
        const kindIdx = this.eventRotationIdx++ % 4;
        if (kindIdx === 0) this.triggerAirdrop(now);
        else if (kindIdx === 1) this.triggerLockedCrateEvent(now);
        else if (kindIdx === 2) this.triggerPatrolConvoyEvent(now);
        else this.triggerBossSurgeEvent(now);
      }
    }
  }

  private triggerAirdrop(now: number) {
    let ax = (Math.random() * 2 - 1) * 260;
    let az = (Math.random() * 2 - 1) * 260;
    let ay = getTerrainHeight(ax, az);
    if (ay < WATER_LEVEL + 1.5) {
      ax = 15;
      az = -25;
      ay = getTerrainHeight(ax, az);
    }
    const id = uid('airdrop');
    const c: InternalContainer = {
      id,
      type: 'airdrop',
      x: ax,
      y: ay,
      z: az,
      rotY: 0,
      items: this.rollLootForContainer('airdrop'),
      respawnAt: 0,
    };
    this.containers.set(id, c);
    this.broadcast({ type: 'container_add', container: this.publicContainer(c) });

    const ev: WorldEventInfo = {
      id: uid('ev'),
      type: 'airdrop',
      title: 'Сброс военного груза (Аирдроп)',
      x: ax,
      y: ay,
      z: az,
      active: true,
      expiresAt: now + 240_000,
      containerId: id,
    };
    this.events.push(ev);
    this.broadcastToast(`Аирдроп сброшен в квадрате ${getMapGridCoord(ax, az)}! Отметка на карте [M].`, 'info');
  }

  private triggerLockedCrateEvent(now: number) {
    const candidates = POIS.filter((p) => !p.safeZone && (p.cardTier === 'blue' || p.cardTier === 'red' || p.type === 'airfield'));
    const poi = candidates[Math.floor(Math.random() * candidates.length)] || POIS[6];
    const cx = poi.x + (Math.random() - 0.5) * 14;
    const cz = poi.z + (Math.random() - 0.5) * 14;
    const cy = poi.padHeight ?? getTerrainHeight(cx, cz);
    const evId = uid('ev');
    const cId = uid('hackcrate');
    const lockedUntil = now + 300_000;

    const crate: InternalContainer = {
      id: cId,
      type: 'crate_elite',
      x: cx,
      y: cy,
      z: cz,
      rotY: Math.random() * Math.PI * 2,
      items: this.rollLootForContainer('crate_elite'),
      respawnAt: 0,
      lockedUntil,
    };
    this.containers.set(cId, crate);
    this.broadcast({ type: 'container_add', container: this.publicContainer(crate) });

    for (let i = 0; i < 2; i++) {
      const ang = i * Math.PI;
      const nx = cx + Math.cos(ang) * 5;
      const nz = cz + Math.sin(ang) * 5;
      this.npcs.set(uid('evguard'), {
        id: uid('evguard'),
        type: 'scientist',
        name: 'Охрана спецгруза',
        x: nx,
        y: getTerrainHeight(nx, nz),
        z: nz,
        yaw: ang,
        hp: 145,
        maxHp: 145,
        state: 'patrol',
        alive: true,
        homeX: cx,
        homeZ: cz,
        patrolRadius: 10,
        patrolAngle: ang,
        respawnAt: 0,
        lastAttackAt: 0,
        targetPlayerId: null,
        eventId: evId,
      });
    }

    this.events.push({
      id: evId,
      type: 'locked_crate',
      title: `Спецконтейнер с кодом (${poi.name})`,
      x: cx,
      y: cy,
      z: cz,
      active: true,
      expiresAt: now + 300_000,
      containerId: cId,
    });
    this.broadcastToast(`На монументе "${poi.name}" (${getMapGridCoord(cx, cz)}) появился защищённый элитный ящик! Нажмите [E] для взлома.`, 'warn');
  }

  private triggerPatrolConvoyEvent(now: number) {
    const seg = ROAD_SEGMENTS[Math.floor(Math.random() * ROAD_SEGMENTS.length)];
    const mx = (seg[0] + seg[2]) * 0.5;
    const mz = (seg[1] + seg[3]) * 0.5;
    const my = getTerrainHeight(mx, mz);
    const evId = uid('ev');

    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const nx = mx + Math.cos(ang) * 4;
      const nz = mz + Math.sin(ang) * 4;
      const npcId = `convoy_${evId}_${i}`;
      this.npcs.set(npcId, {
        id: npcId,
        type: i === 0 ? 'scientist' : 'patrol',
        name: i === 0 ? 'Командир патруля' : 'Боец конвоя',
        x: nx,
        y: getTerrainHeight(nx, nz),
        z: nz,
        yaw: ang,
        hp: i === 0 ? 170 : 140,
        maxHp: i === 0 ? 170 : 140,
        state: 'patrol',
        alive: true,
        homeX: mx,
        homeZ: mz,
        patrolRadius: 24,
        patrolAngle: ang,
        respawnAt: 0,
        lastAttackAt: 0,
        targetPlayerId: null,
        eventId: evId,
      });
    }

    this.events.push({
      id: evId,
      type: 'patrol_convoy',
      title: `Вооружённый патруль (${getMapGridCoord(mx, mz)})`,
      x: mx,
      y: my,
      z: mz,
      active: true,
      expiresAt: now + 240_000,
    });
    this.broadcastToast(`Вооружённый патруль замечен на дороге в квадрате ${getMapGridCoord(mx, mz)}!`, 'warn');
  }

  private triggerBossSurgeEvent(now: number) {
    const boss = this.npcs.get('npc_boss_1');
    if (boss && !boss.alive) {
      boss.alive = true;
      boss.hp = boss.maxHp;
      boss.x = boss.homeX;
      boss.z = boss.homeZ;
      boss.y = getTerrainHeight(boss.x, boss.z);
    }
    const poi = POIS.find((p) => p.id === 'poi_military_base');
    if (!poi) return;
    this.events.push({
      id: uid('ev'),
      type: 'boss',
      title: 'Тревога на Военной Базе "Радар"',
      x: poi.x,
      y: poi.padHeight ?? getTerrainHeight(poi.x, poi.z),
      z: poi.z,
      active: true,
      expiresAt: now + 220_000,
    });
    this.broadcastToast(`На Военной Базе "Радар" (${getMapGridCoord(poi.x, poi.z)}) усилена охрана и возродился Босс Джаггернаут!`, 'danger');
  }

  private isPointOnBridgeDeck(x: number, z: number): boolean {
    return (
      (Math.abs(z - BRIDGE_CENTER.z) < BRIDGE_CENTER.width * 0.7 &&
        Math.abs(x - BRIDGE_CENTER.x) < BRIDGE_CENTER.length * 0.55) ||
      (Math.abs(z - BRIDGE_NORTH.z) < BRIDGE_NORTH.width * 0.7 &&
        Math.abs(x - BRIDGE_NORTH.x) < BRIDGE_NORTH.length * 0.55)
    );
  }

  private getVehicleFloorHeight(x: number, y: number, z: number): number {
    let floorY = getTerrainHeight(x, z);
    if (this.isPointOnBridgeDeck(x, z)) {
      floorY = Math.max(floorY, WATER_LEVEL + 2.45);
    }
    const tiles = this.floorTilesGrid.queryRadius(x, z, 3.2);
    for (const tile of tiles) {
      const top = getStructureTileFloorHeight(tile, x, y, z);
      if (top !== null && top - y <= 1.25 && top > floorY) {
        floorY = top;
      }
    }
    return floorY;
  }

  private collidesAtPos(x: number, footY: number, z: number, radius: number, height: number, ignoreVehicleId?: string | null): boolean {
    const bodyMinY = footY + 0.3;
    const bodyMaxY = footY + height;
    const structBoxes = this.structureColliderGrid.queryRadius(x, z, radius + 3.2);
    for (const c of structBoxes) {
      if (c.id.endsWith(':base') || c.id.endsWith(':tri_base') || c.id.endsWith(':ceil') || c.id.endsWith(':tri_ceil')) {
        if (footY >= c.yMax - 0.25) continue;
      }
      if (circleOverlapsCollider(x, bodyMinY, bodyMaxY, z, radius, c)) return true;
    }
    const worldCols = this.staticWorldGrid.queryRadius(x, z, radius + 4.0);
    for (const c of worldCols) {
      if (circleOverlapsCollider(x, bodyMinY, bodyMaxY, z, radius, c)) return true;
    }
    for (const it of this.interactableDoors) {
      if (it.isOpen) continue;
      if (Math.hypot(x - it.x, z - it.z) > 4.0) continue;
      if (
        bodyMaxY > it.y &&
        bodyMinY < it.y + 3.0 &&
        circleOverlapsCollider(x, bodyMinY, bodyMaxY, z, radius, {
          kind: 'obb',
          id: it.id,
          x: it.x,
          yMin: it.y,
          yMax: it.y + 3.0,
          z: it.z,
          rotY: it.rotY,
          hx: 0.25,
          hz: 1.38,
          blocksMovement: true,
          blocksSight: true,
          material: 'metal',
        })
      ) {
        return true;
      }
    }
    const nearNodes = this.nodeGrid.queryRadius(x, z, radius + 2.0);
    for (const n of nearNodes) {
      if (!n.alive || n.type === 'hemp') continue;
      const nr = n.type === 'tree' ? 0.38 * n.scale : 1.25 * n.scale;
      if (footY < n.y + 3.0 && Math.hypot(x - n.x, z - n.z) < nr + radius) return true;
    }
    for (const other of this.vehicles.values()) {
      if (other.hp <= 0 || other.id === ignoreVehicleId) continue;
      if (bodyMaxY > other.y && bodyMinY < other.y + 1.75) {
        if (
          circleOverlapsCollider(x, bodyMinY, bodyMaxY, z, radius, {
            kind: 'obb',
            id: other.id,
            x: other.x,
            yMin: other.y,
            yMax: other.y + 1.75,
            z: other.z,
            rotY: other.rotY,
            hx: 1.15,
            hz: 2.0,
            blocksMovement: true,
            blocksSight: true,
            material: 'metal',
          })
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private stepVehicles(dt: number, now: number) {
    for (const v of this.vehicles.values()) {
      if (v.hp <= 0) {
        if (v.respawnAt === 0) {
          v.respawnAt = now + 90_000;
          if (v.driverId) {
            const drv = this.playersById.get(v.driverId);
            if (drv) {
              drv.ridingVehicleId = null;
              this.damagePlayer(drv, 35, {
                causeKind: 'explosion',
                cause: `Взрыв (${v.name})`,
                weaponName: v.name,
                sourceX: v.x,
                sourceY: v.y,
                sourceZ: v.z,
              });
            }
            v.driverId = null;
            v.driverName = null;
          }
        } else if (now >= v.respawnAt) {
          const cfg = VEHICLE_CONFIG[v.type];
          v.hp = cfg.maxHp;
          v.fuel = 45;
          v.x = v.homeX;
          v.y = v.homeY;
          v.z = v.homeZ;
          v.rotY = v.homeRotY;
          v.speed = 0;
          v.respawnAt = 0;
          v.dirtySave = true;
        }
        continue;
      }

      if (v.driverId) {
        const driver = this.playersById.get(v.driverId);
        if (!driver || !driver.alive || !driver.ws || driver.ws.readyState !== 1 || driver.ridingVehicleId !== v.id) {
          v.driverId = null;
          v.driverName = null;
        } else {
          // Decay speed smoothly if client stops sending drive packets while still seated
          if (now - v.lastMoveAt > 350) {
            v.speed *= Math.max(0, 1 - dt * 4);
          }
          continue;
        }
      }

      // Unmanned vehicle: coast smoothly forward/backward by inertia with rolling/water drag
      if (Math.abs(v.speed) > 0.08) {
        const drag = (v.type === 'boat' ? 1.85 : 4.2) * dt + Math.abs(v.speed) * v.speed * (v.type === 'boat' ? 0.04 : 0.025) * dt;
        if (v.speed > 0) {
          v.speed = Math.max(0, v.speed - Math.abs(drag));
        } else {
          v.speed = Math.min(0, v.speed + Math.abs(drag));
        }
        const fwdX = -Math.sin(v.rotY);
        const fwdZ = -Math.cos(v.rotY);
        const nx = Math.max(-WORLD_HALF_SIZE + 14, Math.min(WORLD_HALF_SIZE - 14, v.x + fwdX * v.speed * dt));
        const nz = Math.max(-WORLD_HALF_SIZE + 14, Math.min(WORLD_HALF_SIZE - 14, v.z + fwdZ * v.speed * dt));

        if (v.type === 'boat') {
          const w = getWaterSurfaceAt(nx, nz);
          if (!w.hasWater || w.frozen || getTerrainHeight(nx, nz) > w.waterY - 0.15) {
            v.speed = 0;
          } else {
            v.x = nx;
            v.z = nz;
            v.y = w.waterY;
            v.dirtySave = true;
          }
        } else {
          const w = getWaterSurfaceAt(nx, nz);
          const onBridge = this.isPointOnBridgeDeck(nx, nz);
          if (w.hasWater && !w.frozen && w.depth > 0.85 && !onBridge) {
            v.speed = 0;
          } else {
            const ny = Math.max(WATER_LEVEL + 0.05, this.getVehicleFloorHeight(nx, v.y + 0.6, nz));
            if (this.collidesAtPos(nx, ny, nz, 1.25, 1.55, v.id)) {
              v.speed = 0;
            } else {
              v.x = nx;
              v.z = nz;
              v.y = ny;
              v.dirtySave = true;
            }
          }
        }
      } else if (v.speed !== 0) {
        v.speed = 0;
      }
    }
  }

  private notifyNearbyNpcsOfSound(x: number, z: number, radius: number, now: number) {
    for (const npc of this.npcs.values()) {
      if (!npc.alive || npc.type === 'trader') continue;
      const d = Math.hypot(npc.x - x, npc.z - z);
      if (d <= radius) {
        if (npc.type === 'deer') {
          npc.fleeUntil = now + 5500;
          npc.yaw = Math.atan2(npc.x - x, npc.z - z);
        } else {
          npc.alertedUntil = now + 10_000;
          npc.alertX = x;
          npc.alertZ = z;
        }
      }
    }
  }

  private getNpcGroundY(npc: InternalNpc, nx: number, nz: number): number {
    if (npc.fixedY !== undefined) return npc.fixedY;
    let floorY = Math.max(WATER_LEVEL + 0.1, getTerrainHeight(nx, nz));
    const tiles = this.floorTilesGrid.queryRadius(nx, nz, 3.0);
    for (const tile of tiles) {
      if (tile.type !== 'foundation' && tile.type !== 'triangle_foundation') continue;
      const top = getStructureTileFloorHeight(tile, nx, npc.y, nz);
      if (top !== null && top - npc.y <= 0.95 && top > floorY) {
        floorY = top;
      }
    }
    return floorY;
  }

  private canNpcStepTo(npc: InternalNpc, nx: number, nz: number): boolean {
    if (Math.abs(nx) > WORLD_HALF_SIZE - 22 || Math.abs(nz) > WORLD_HALF_SIZE - 22) return false;
    const radius = npc.type === 'boss' || npc.type === 'bear' ? 0.62 : 0.42;
    const npcH = npc.type === 'boss' ? 2.2 : npc.type === 'deer' || npc.type === 'wolf' || npc.type === 'boar' ? 1.15 : 1.75;
    let footY: number;

    if (npc.fixedY !== undefined) {
      footY = npc.fixedY;
      // Ensure fixedY monument NPCs stay supported on a real monument deck/floor slab when moving
      const nearDecks = this.staticWorldGrid.queryRadius(nx, nz, 2.5);
      let onDeck = Math.hypot(nx - npc.homeX, nz - npc.homeZ) <= 2.5;
      if (!onDeck) {
        for (const c of nearDecks) {
          if (c.kind === 'aabb' && nx >= c.minX + 0.25 && nx <= c.maxX - 0.25 && nz >= c.minZ + 0.25 && nz <= c.maxZ - 0.25) {
            if (Math.abs(c.maxY - footY) <= 0.75) {
              onDeck = true;
              break;
            }
          }
        }
      }
      if (!onDeck) return false;
    } else {
      const w = getWaterSurfaceAt(nx, nz);
      if (w.hasWater && !w.frozen && w.depth > 0.45) return false;
      footY = this.getNpcGroundY(npc, nx, nz);
      if (footY === getTerrainHeight(nx, nz) && getTerrainSlope(nx, nz) > 0.56) return false;
      if (footY - npc.y > 0.95) return false;
    }

    const bodyMinY = footY + 0.35;
    const bodyMaxY = footY + npcH;

    // 1. Structures (walls, doorway jambs, closed doors, pillars, chests, deployables)
    const structBoxes = this.structureColliderGrid.queryRadius(nx, nz, 3.6);
    for (const c of structBoxes) {
      // Allow stepping cleanly onto floor/foundation tiles when footY sits on top
      if (c.id.endsWith(':base') || c.id.endsWith(':tri_base') || c.id.endsWith(':ceil') || c.id.endsWith(':tri_ceil')) {
        if (footY >= c.yMax - 0.2) continue;
      }
      if (circleOverlapsCollider(nx, bodyMinY, bodyMaxY, nz, radius, c)) return false;
    }

    // 2. Monument walls, containers, tanks, rocks/boulders, grove trees, micro-POIs, cars
    const worldCols = this.staticWorldGrid.queryRadius(nx, nz, 4.5);
    for (const c of worldCols) {
      if (circleOverlapsCollider(nx, bodyMinY, bodyMaxY, nz, radius, c)) return false;
    }

    // 3. Closed monument keycard & oneway doors
    for (const it of this.interactableDoors) {
      if (it.isOpen) continue;
      if (Math.hypot(nx - it.x, nz - it.z) > 4.0) continue;
      if (bodyMaxY > it.y && bodyMinY < it.y + 3.0) {
        if (
          circleOverlapsCollider(nx, bodyMinY, bodyMaxY, nz, radius, {
            kind: 'obb',
            id: it.id,
            x: it.x,
            yMin: it.y,
            yMax: it.y + 3.0,
            z: it.z,
            rotY: it.rotY,
            hx: 0.25,
            hz: 1.38,
            blocksMovement: true,
            blocksSight: true,
            material: 'metal',
          })
        ) {
          return false;
        }
      }
    }

    // 4. Live harvestable trees & ore boulders
    const nodes = this.nodeGrid.queryRadius(nx, nz, 3.5);
    for (const n of nodes) {
      if (!n.alive || n.type === 'hemp') continue;
      const nr = n.type === 'tree' ? 0.42 * n.scale : 1.3 * n.scale;
      if (footY < n.y + 3.2 && Math.hypot(nx - n.x, nz - n.z) < nr + radius) return false;
    }

    return true;
  }

  private hasLineOfSight(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number): boolean {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dz = z2 - z1;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 0.12) return true;
    const hit = this.raycastWorld(x1, y1, z1, dx / dist, dy / dist, dz / dist, Math.max(0.05, dist - 0.08), '__los__', {
      sightOnly: true,
    });
    return hit === null;
  }

  private stepNpcs(dt: number, now: number) {
    const onlinePlayers = Array.from(this.playersById.values()).filter((p) => p.ws && p.ws.readyState === 1 && p.alive);

    for (const npc of this.npcs.values()) {
      if (!npc.alive) {
        if (npc.respawnAt > 0 && now >= npc.respawnAt) {
          npc.alive = true;
          npc.hp = npc.maxHp;
          npc.x = npc.homeX;
          npc.z = npc.homeZ;
          npc.y = npc.fixedY !== undefined ? npc.fixedY : getTerrainHeight(npc.x, npc.z);
          npc.state = 'patrol';
          npc.targetPlayerId = null;
          npc.alertedUntil = 0;
        }
        continue;
      }

      if (npc.type === 'trader') {
        continue;
      }

      const baseAggro =
        npc.type === 'boss'
          ? 46
          : npc.type === 'heavy_scientist'
            ? 42
            : npc.type === 'scientist' || npc.type === 'patrol'
              ? 35
              : npc.type === 'wolf' || npc.type === 'bear'
                ? 26
                : 18;
      const attackRange =
        npc.type === 'scientist' || npc.type === 'heavy_scientist' || npc.type === 'patrol' || npc.type === 'guard' || npc.type === 'boss'
          ? 28
          : 2.3;
      const moveSpeed =
        npc.type === 'wolf'
          ? 6.8
          : npc.type === 'deer'
            ? 7.4
            : npc.type === 'bear'
              ? 5.6
              : npc.type === 'boss' || npc.type === 'heavy_scientist'
                ? 3.8
                : 4.2;
      const maxRoam = npc.fixedY !== undefined ? (npc.patrolRadius ?? 5) : npc.eventId ? 95 : 70;
      const isHumanArmed =
        npc.type === 'scientist' || npc.type === 'heavy_scientist' || npc.type === 'patrol' || npc.type === 'guard' || npc.type === 'boss';
      const eyeH = npc.type === 'boss' ? 1.85 : isHumanArmed ? 1.52 : 0.85;

      // Sight cone + stealth + STRICT Line of Sight detection (walls/doors/rocks block visibility!)
      let nearest: InternalPlayer | null = null;
      let nearestDist = 9999;
      const fwdX = Math.sin(npc.yaw);
      const fwdZ = Math.cos(npc.yaw);

      for (const p of onlinePlayers) {
        if (p.inSafeZone) continue;
        if (npc.fixedY !== undefined && Math.abs(p.y - npc.y) > 5.5) continue;
        const dx = p.x - npc.x;
        const dz = p.z - npc.z;
        const d = Math.hypot(dx, dz);
        if (d > baseAggro * 1.35) continue;

        const alreadyTargeted = npc.targetPlayerId === p.id || Boolean(npc.alertedUntil && now < npc.alertedUntil);
        const dirDot = d > 0.1 ? (dx / d) * fwdX + (dz / d) * fwdZ : 1;
        const inVisionCone = dirDot > 0.12 || d < 8.5;
        const stealthMult = p.crouching ? 0.56 : 1.0;
        const effectiveRadius = baseAggro * stealthMult * (alreadyTargeted ? 1.2 : inVisionCone ? 1.0 : 0.4);

        if (d <= effectiveRadius && d < nearestDist) {
          const targetEyeY = p.y + (p.crouching ? 0.95 : 1.38);
          if (!this.hasLineOfSight(npc.x, npc.y + eyeH, npc.z, p.x, targetEyeY, p.z)) {
            continue;
          }
          nearestDist = d;
          nearest = p;
        }
      }

      const isAlerted = Boolean(npc.alertedUntil && now < npc.alertedUntil);
      npc.alerted = isAlerted || Boolean(nearest);

      const tryMoveNpc = (stepX: number, stepZ: number): boolean => {
        const stepLen = Math.hypot(stepX, stepZ);
        if (stepLen < 1e-5) return false;
        const baseYaw = Math.atan2(stepX, stepZ);
        if (this.canNpcStepTo(npc, npc.x + stepX, npc.z + stepZ)) {
          npc.x += stepX;
          npc.z += stepZ;
          return true;
        }
        // Steering probes around walls, rocks, trees, and doorways using sticky avoidSign
        const sign = npc.avoidSign ?? (Math.sin(npc.patrolAngle * 3.1) >= 0 ? 1 : -1);
        const offsets = [0.45 * sign, -0.45 * sign, 0.85 * sign, -0.85 * sign, 1.3 * sign, -1.3 * sign, 1.85 * sign, -1.85 * sign];
        for (const off of offsets) {
          const ang = baseYaw + off;
          const ax = npc.x + Math.sin(ang) * stepLen;
          const az = npc.z + Math.cos(ang) * stepLen;
          if (this.canNpcStepTo(npc, ax, az)) {
            npc.x = ax;
            npc.z = az;
            npc.avoidSign = off >= 0 ? 1 : -1;
            return true;
          }
        }
        npc.avoidSign = -sign;
        return false;
      };

      const isSpookedDeer = npc.type === 'deer' && Boolean(npc.fleeUntil && now < npc.fleeUntil);
      const isBoarHurt = npc.type === 'boar' && npc.hp < npc.maxHp * 0.25;

      if (isSpookedDeer || isBoarHurt || (npc.type === 'deer' && nearest && nearestDist < baseAggro)) {
        npc.state = 'flee';
        const awayYaw = nearest ? Math.atan2(npc.x - nearest.x, npc.z - nearest.z) : npc.yaw;
        npc.yaw = awayYaw;
        tryMoveNpc(Math.sin(awayYaw) * moveSpeed * dt, Math.cos(awayYaw) * moveSpeed * dt);
      } else if (nearest && Math.hypot(npc.x - npc.homeX, npc.z - npc.homeZ) < maxRoam) {
        npc.targetPlayerId = nearest.id;
        npc.alertedUntil = now + 8000;
        npc.alertX = nearest.x;
        npc.alertZ = nearest.z;
        const toPlayerYaw = Math.atan2(nearest.x - npc.x, nearest.z - npc.z);
        npc.yaw = toPlayerYaw;

        const targetBodyY = nearest.y + (nearest.crouching ? 0.9 : 1.25);
        const muzzleY = npc.y + eyeH;
        const clearAttackLos = this.hasLineOfSight(npc.x, muzzleY, npc.z, nearest.x, targetBodyY, nearest.z);

        // Tactical cover retreat when wounded (< 36% HP) for armed human NPCs
        if (isHumanArmed && npc.type !== 'boss' && npc.hp < npc.maxHp * 0.36 && nearestDist < 18 && npc.fixedY === undefined) {
          npc.state = 'cover';
          const awayYaw = toPlayerYaw + Math.PI + Math.sin(now * 0.002 + npc.patrolAngle) * 0.45;
          tryMoveNpc(Math.sin(awayYaw) * moveSpeed * 0.9 * dt, Math.cos(awayYaw) * moveSpeed * 0.9 * dt);
        } else if ((!clearAttackLos || nearestDist > attackRange * 0.82) && npc.fixedY === undefined) {
          npc.state = 'chase';
          tryMoveNpc(Math.sin(toPlayerYaw) * moveSpeed * dt, Math.cos(toPlayerYaw) * moveSpeed * dt);
        } else if (!clearAttackLos) {
          // FixedY NPC blocked by doorway/wall: strafe gently to try acquiring clean shot without shooting through wall
          npc.state = 'chase';
          const strafe = Math.sin(now * 0.0025 + npc.patrolAngle) * moveSpeed * 0.65 * dt;
          tryMoveNpc(Math.cos(toPlayerYaw) * strafe, -Math.sin(toPlayerYaw) * strafe);
        } else {
          npc.state = 'attack';
          if (attackRange > 5) {
            const strafe = Math.sin(now * 0.0024 + npc.patrolAngle) * 1.65 * dt;
            tryMoveNpc(Math.cos(toPlayerYaw) * strafe, -Math.sin(toPlayerYaw) * strafe);
          }
          const cooldown =
            npc.type === 'boss'
              ? 620
              : npc.type === 'heavy_scientist'
                ? 720
                : npc.type === 'patrol' || npc.type === 'scientist'
                  ? 920
                  : 1200;
          if (now - npc.lastAttackAt >= cooldown) {
            npc.lastAttackAt = now;
            // Final server-authoritative raycast check from NPC muzzle to player torso
            const sdx = nearest.x - npc.x;
            const sdy = targetBodyY - muzzleY;
            const sdz = nearest.z - npc.z;
            const sLen = Math.hypot(sdx, sdy, sdz) || 1;
            const worldBlock = this.raycastWorld(
              npc.x,
              muzzleY,
              npc.z,
              sdx / sLen,
              sdy / sLen,
              sdz / sLen,
              Math.min(attackRange + 0.5, sLen - 0.05),
              '__npc_shot__',
              { sightOnly: true },
            );

            if (worldBlock) {
              if (attackRange > 5) {
                this.broadcast({
                  type: 'combat_fx',
                  kind: 'shot',
                  x: npc.x,
                  y: muzzleY,
                  z: npc.z,
                  toX: worldBlock.x,
                  toY: worldBlock.y,
                  toZ: worldBlock.z,
                  itemId:
                    npc.type === 'boss' || npc.type === 'heavy_scientist'
                      ? 'lr300'
                      : npc.type === 'scientist'
                        ? 'mp5'
                        : 'revolver',
                  sourceId: npc.id,
                });
              }
            } else {
              if (attackRange > 5) {
                this.broadcast({
                  type: 'combat_fx',
                  kind: 'shot',
                  x: npc.x,
                  y: muzzleY,
                  z: npc.z,
                  toX: nearest.x,
                  toY: targetBodyY,
                  toZ: nearest.z,
                  itemId:
                    npc.type === 'boss' || npc.type === 'heavy_scientist'
                      ? 'lr300'
                      : npc.type === 'scientist'
                        ? 'mp5'
                        : 'revolver',
                  sourceId: npc.id,
                });
              }
              const crouchPenalty = nearest.crouching ? 0.85 : 1.0;
              const hitChance = (attackRange <= 3 ? 0.9 : Math.max(0.28, 0.72 - nearestDist / 52)) * crouchPenalty;
              if (Math.random() < hitChance) {
                const rawDmg =
                  npc.type === 'boss'
                    ? 18
                    : npc.type === 'heavy_scientist'
                      ? 16
                      : npc.type === 'bear'
                        ? 22
                        : npc.type === 'wolf'
                          ? 14
                          : npc.type === 'scientist' || npc.type === 'patrol'
                            ? 12
                            : 10;
                const npcWeaponId =
                  npc.type === 'boss' || npc.type === 'heavy_scientist'
                    ? 'lr300'
                    : npc.type === 'scientist'
                      ? 'mp5'
                      : npc.type === 'guard' || npc.type === 'patrol'
                        ? 'revolver'
                        : null;
                const npcWeaponName = npcWeaponId
                  ? ITEMS[npcWeaponId]?.name || npcWeaponId
                  : npc.type === 'bear'
                    ? 'Когти медведя'
                    : npc.type === 'wolf'
                      ? 'Укус волка'
                      : 'Удар';
                this.damagePlayer(nearest, rawDmg, {
                  causeKind: 'npc',
                  cause: npcWeaponId ? 'Выстрел NPC' : 'Нападение хищника',
                  killerId: npc.id,
                  killerName: npc.name,
                  killerKind: 'npc',
                  weaponItemId: npcWeaponId,
                  weaponName: npcWeaponName,
                  sourceX: npc.x,
                  sourceY: npc.y,
                  sourceZ: npc.z,
                });
              }
            }
          }
        }
      } else if (isAlerted && npc.alertX !== undefined && npc.alertZ !== undefined && npc.fixedY === undefined) {
        // Investigate last known gunshot / sight position around obstacles (never shoot through walls)
        npc.state = 'patrol';
        const dx = npc.alertX - npc.x;
        const dz = npc.alertZ - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 3.0 && Math.hypot(npc.x - npc.homeX, npc.z - npc.homeZ) < maxRoam) {
          npc.yaw = Math.atan2(dx, dz);
          const moved = tryMoveNpc((dx / dist) * (moveSpeed * 0.75) * dt, (dz / dist) * (moveSpeed * 0.75) * dt);
          if (!moved) npc.alertedUntil = 0;
        } else {
          npc.alertedUntil = 0;
        }
      } else {
        npc.targetPlayerId = null;
        npc.state = 'patrol';
        npc.patrolAngle += dt * 0.38;
        const pRad = npc.patrolRadius ?? 12;
        const targetX = npc.homeX + Math.cos(npc.patrolAngle) * pRad;
        const targetZ = npc.homeZ + Math.sin(npc.patrolAngle) * pRad;
        const dx = targetX - npc.x;
        const dz = targetZ - npc.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.6) {
          npc.yaw = Math.atan2(dx, dz);
          tryMoveNpc((dx / dist) * (moveSpeed * 0.45) * dt, (dz / dist) * (moveSpeed * 0.45) * dt);
        }
      }

      npc.x = Math.max(-WORLD_HALF_SIZE + 20, Math.min(WORLD_HALF_SIZE - 20, npc.x));
      npc.z = Math.max(-WORLD_HALF_SIZE + 20, Math.min(WORLD_HALF_SIZE - 20, npc.z));
      npc.y = npc.fixedY !== undefined ? npc.fixedY : this.getNpcGroundY(npc, npc.x, npc.z);
    }
  }

  public handleConnection(ws: WebSocket, onAuthSuccess?: (token: string) => void) {
    let authedPlayer: InternalPlayer | null = null;

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof (msg as any).type !== 'string') return;

      if (msg.type === 'auth') {
        authedPlayer = this.handleAuth(ws, msg.token, msg.name, msg.characterId, msg.hairStyle);
        onAuthSuccess?.(authedPlayer.token);
        return;
      }

      if (!authedPlayer) return;
      this.handleClientMessage(authedPlayer, msg);
    });

    ws.on('close', () => {
      if (authedPlayer) {
        if (authedPlayer.ws === ws) {
          authedPlayer.ws = null;
          this.ejectFromVehicle(authedPlayer);
          this.savePlayer(authedPlayer);
          this.broadcastChat({
            id: uid('sys'),
            channel: 'system',
            senderId: 'system',
            senderName: 'Сервер',
            text: `${authedPlayer.name} отключился от сервера.`,
            timestamp: Date.now(),
          });
        }
      }
    });
  }

  private handleAuth(
    ws: WebSocket,
    reqToken: string | undefined,
    rawName: string,
    _reqCharacterId?: CharacterModelId,
    _reqHairStyle?: HairStyleId,
  ): InternalPlayer {
    const cleanName = (typeof rawName === 'string' ? rawName : 'Выживший').trim().slice(0, 18) || 'Выживший';
    let player: InternalPlayer | undefined;

    if (typeof reqToken === 'string' && reqToken.length >= 16 && reqToken.length <= 128) {
      player = this.playersByToken.get(reqToken);
      if (!player) {
        const row = this.db.stmts.GetPlayerByToken.get(reqToken) as any;
        if (row) {
          player = this.hydratePlayerRow(row);
        }
      }
    }

    if (!player) {
      const id = uid('plr');
      const token =
        typeof reqToken === 'string' && reqToken.length >= 16 && reqToken.length <= 128
          ? reqToken
          : crypto.randomBytes(24).toString('hex');
      const spawn = getSpawnPoint(this.spawnCounter++);
      const starter = createStarterInventory();
      const appearance = generateRandomAppearance();
      const now = Date.now();
      player = {
        id,
        token,
        name: cleanName,
        characterId: appearance.characterId,
        hairStyle: appearance.hairStyle,
        appearanceWipeId: this.serverCfg.wipeId,
        bornAt: now,
        oxygen: 100,
        fallPeakY: spawn.y,
        lastMoveY: spawn.y,
        x: spawn.x,
        y: spawn.y,
        z: spawn.z,
        yaw: 0,
        pitch: 0,
        hp: 100,
        maxHp: 100,
        hunger: 100,
        thirst: 100,
        temp: 20,
        rad: 0,
        alive: true,
        killedBy: null,
        kills: 0,
        deaths: 0,
        clanId: null,
        clanTag: null,
        friends: [],
        inventory: starter.inventory,
        hotbar: starter.hotbar,
        armorSlot: null,
        equipment: {},
        equippedSkins: {},
        selectedHotbar: 0,
        unlockedRecipes: starter.unlockedRecipes,
        sleepingBags: [],
        workbenchLevel: 0,
        inSafeZone: false,
        buildingAuthorized: true,
        xp: 0,
        level: 1,
        xpNext: xpForNextLevel(1),
        stats: createEmptyStats(),
        achievements: [],
        craftingQueue: [],
        ridingVehicleId: null,
        ws,
        headYawOffset: 0,
        crouching: false,
        swimming: false,
        lastShotAt: 0,
        reloadingUntil: 0,
        lastActionTime: 0,
        lastActionType: 'none',
        lastHitTime: 0,
        pendingInvites: [],
        dirtySave: true,
        rateLimits: new Map(),
        playTimeAccum: 0,
        isAdmin: false,
        adminFailCount: 0,
        adminLockedUntil: 0,
      };
      this.savePlayer(player);
    } else {
      if (cleanName && cleanName !== 'Выживший') {
        player.name = cleanName;
      }
      if (player.appearanceWipeId !== this.serverCfg.wipeId) {
        const nextApp = generateRandomAppearance();
        player.characterId = nextApp.characterId;
        player.hairStyle = nextApp.hairStyle;
        player.appearanceWipeId = this.serverCfg.wipeId;
        player.dirtySave = true;
      }
      if (!player.bornAt || player.bornAt <= 0) {
        player.bornAt = Date.now();
        player.dirtySave = true;
      }
      player.ws = ws;
      player.ridingVehicleId = null;
      player.fallPeakY = player.y;
      player.lastMoveY = player.y;
      player.sleepingBags = this.getPlayerBags(player.id);
      if (player.clanId) {
        player.clanTag = this.clans.get(player.clanId)?.tag || null;
      }
      if (player.dirtySave) {
        this.savePlayer(player);
      }
    }

    this.playersById.set(player.id, player);
    this.playersByToken.set(player.token, player);

    this.send(ws, {
      type: 'welcome',
      token: player.token,
      self: this.publicSelf(player),
      timeOfDay: this.timeOfDay,
      weather: this.weather,
      nodes: Array.from(this.nodes.values()).map((n) => this.publicNode(n)),
      structures: Array.from(this.structures.values()).map((s) => this.publicStructure(s)),
      containers: Array.from(this.containers.values()).map((c) => this.publicContainer(c)),
      interactables: Array.from(this.interactables.values()),
      stations: Array.from(this.stations.values()),
      vehicles: Array.from(this.vehicles.values()).map((v) => this.publicVehicle(v)),
      events: this.events,
      chatHistory: this.chatHistory.slice(-30),
    });

    this.broadcastChat({
      id: uid('sys'),
      channel: 'system',
      senderId: 'system',
      senderName: 'Сервер',
      text: `${player.name} вошёл в мир (${this.serverCfg.name}).`,
      timestamp: Date.now(),
    });

    return player;
  }

  private hydratePlayerRow(row: any): InternalPlayer {
    const clanTag = row.clan_id ? this.clans.get(row.clan_id)?.tag || null : null;
    let lastDeath: DeathMarkerInfo | null = null;
    if (row.last_death_json) {
      try {
        lastDeath = JSON.parse(row.last_death_json);
      } catch {
        lastDeath = null;
      }
    }
    let stats: PlayerStats = createEmptyStats();
    try {
      const parsed = JSON.parse(row.stats_json || '{}');
      stats = { ...createEmptyStats(), ...parsed };
    } catch {
      stats = createEmptyStats();
    }
    let achievements: string[] = [];
    try {
      const parsed = JSON.parse(row.achievements_json || '[]');
      if (Array.isArray(parsed)) achievements = parsed;
    } catch {
      achievements = [];
    }
    const level = Math.max(1, Number(row.level) || 1);
    const xp = Math.max(0, Number(row.xp) || 0);

    const rowArmor: ItemStack | null = row.armor_json ? JSON.parse(row.armor_json) : null;
    let equipment: EquipmentMap = {};
    if (row.equipment_json) {
      try {
        const parsed = JSON.parse(row.equipment_json);
        if (parsed && typeof parsed === 'object') equipment = parsed;
      } catch {
        equipment = {};
      }
    }
    if (!equipment.chest && rowArmor) equipment.chest = rowArmor;

    let equippedSkins: Record<string, string> = {};
    if (row.equipped_skins_json) {
      try {
        const parsed = JSON.parse(row.equipped_skins_json);
        if (parsed && typeof parsed === 'object') equippedSkins = parsed;
      } catch {
        equippedSkins = {};
      }
    }

    const hydratedChar = isCharacterModelId(row.character_id) ? row.character_id : DEFAULT_CHARACTER_ID;
    const hydratedHair = isHairStyleId(row.hair_style) ? row.hair_style : DEFAULT_HAIR_STYLE;
    const appearanceWipeId = typeof row.appearance_wipe_id === 'string' ? row.appearance_wipe_id : '';
    const bornAt = Number(row.born_at) > 0 ? Number(row.born_at) : Date.now();

    return {
      id: row.id,
      token: row.token,
      name: row.name,
      characterId: hydratedChar,
      hairStyle: hydratedHair,
      appearanceWipeId,
      bornAt,
      oxygen: 100,
      fallPeakY: row.y,
      lastMoveY: row.y,
      x: row.x,
      y: row.y,
      z: row.z,
      yaw: row.yaw,
      pitch: row.pitch,
      hp: row.hp,
      maxHp: 100,
      hunger: row.hunger,
      thirst: row.thirst,
      temp: row.temp,
      rad: row.rad,
      alive: Boolean(row.alive),
      killedBy: row.killed_by || null,
      lastDeath,
      kills: row.kills,
      deaths: row.deaths,
      clanId: row.clan_id || null,
      clanTag,
      friends: JSON.parse(row.friends_json || '[]'),
      inventory: JSON.parse(row.inventory_json || '[]'),
      hotbar: JSON.parse(row.hotbar_json || '[]'),
      armorSlot: equipment.chest ?? rowArmor,
      equipment,
      equippedSkins,
      selectedHotbar: row.selected_hotbar || 0,
      unlockedRecipes: JSON.parse(row.unlocked_recipes_json || '[]'),
      sleepingBags: this.getPlayerBags(row.id),
      workbenchLevel: 0,
      inSafeZone: false,
      buildingAuthorized: true,
      xp,
      level,
      xpNext: xpForNextLevel(level),
      stats,
      achievements,
      craftingQueue: [],
      ridingVehicleId: null,
      ws: null,
      headYawOffset: 0,
      crouching: false,
      swimming: false,
      lastShotAt: 0,
      reloadingUntil: 0,
      lastActionTime: 0,
      lastActionType: 'none',
      lastHitTime: 0,
      pendingInvites: [],
      dirtySave: false,
      rateLimits: new Map(),
      playTimeAccum: 0,
      isAdmin: false,
      adminFailCount: 0,
      adminLockedUntil: 0,
    };
  }

  private getPlayerBags(ownerId: string): SleepingBagInfo[] {
    const rows = this.db.stmts.GetBagsByOwner.all(ownerId) as any[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      x: r.x,
      y: r.y,
      z: r.z,
      grid: getMapGridCoord(r.x, r.z),
      kind: 'bag' as const,
      cooldownUntil: r.cooldown_until || 0,
    }));
  }

  private savePlayer(p: InternalPlayer) {
    p.armorSlot = p.equipment.chest ?? null;
    this.db.stmts.UpsertPlayer.run(
      p.id,
      p.token,
      p.name,
      p.characterId,
      p.hairStyle || DEFAULT_HAIR_STYLE,
      p.appearanceWipeId || this.serverCfg.wipeId,
      p.bornAt || Date.now(),
      p.x,
      p.y,
      p.z,
      p.yaw,
      p.pitch,
      p.hp,
      p.hunger,
      p.thirst,
      p.temp,
      p.rad,
      p.alive ? 1 : 0,
      p.killedBy,
      p.kills,
      p.deaths,
      p.clanId,
      JSON.stringify(p.friends),
      JSON.stringify(p.inventory),
      JSON.stringify(p.hotbar),
      p.armorSlot ? JSON.stringify(p.armorSlot) : null,
      JSON.stringify(p.equipment || {}),
      JSON.stringify(p.equippedSkins || {}),
      p.selectedHotbar,
      JSON.stringify(p.unlockedRecipes),
      p.lastDeath ? JSON.stringify(p.lastDeath) : null,
      p.xp,
      p.level,
      JSON.stringify(p.stats),
      JSON.stringify(p.achievements),
      Date.now(),
    );
    p.dirtySave = false;
  }

  private getPlayerDefenseTotals(p: InternalPlayer): { armorProtect: number; radProtect: number; coldProtect: number } {
    let armorProtect = 0;
    let radProtect = 0;
    let coldProtect = 0;
    const seen = new Set<string>();
    for (const { key } of EQUIP_SLOTS) {
      const stack = p.equipment?.[key];
      if (!stack) continue;
      const def = ITEMS[stack.itemId];
      if (!def) continue;
      seen.add(key);
      armorProtect += def.armorBonus || 0;
      radProtect += def.radProtect || 0;
      coldProtect += def.coldProtect || 0;
    }
    if (!seen.has('chest') && p.armorSlot) {
      const def = ITEMS[p.armorSlot.itemId];
      if (def) {
        armorProtect += def.armorBonus || 0;
        radProtect += def.radProtect || 0;
        coldProtect += def.coldProtect || 0;
      }
    }
    return {
      armorProtect: Math.min(0.78, armorProtect),
      radProtect: Math.min(0.95, radProtect),
      coldProtect: Math.min(0.9, coldProtect),
    };
  }

  private saveStructureToDb(s: InternalStructure) {
    this.db.stmts.UpsertStructure.run(
      s.id,
      s.type,
      s.tier,
      s.x,
      s.y,
      s.z,
      s.rotY,
      s.hp,
      s.maxHp,
      s.ownerId,
      s.ownerName,
      s.clanId,
      s.hasCodeLock ? 1 : 0,
      s.codeHash,
      s.isLocked ? 1 : 0,
      s.isOpen ? 1 : 0,
      JSON.stringify(s.authorizedIds),
      s.skinId || null,
      s.createdAt,
    );
    s.dirtyDb = false;
  }

  private saveVehicle(v: InternalVehicle) {
    this.db.stmts.UpsertVehicle.run(v.id, v.type, v.name, v.x, v.y, v.z, v.rotY, v.hp, v.maxHp, v.fuel, v.maxFuel);
    v.dirtySave = false;
  }

  private flushDirtyPlayers() {
    for (const p of this.playersById.values()) {
      if (p.dirtySave) this.savePlayer(p);
    }
  }

  private flushDirtyStructures() {
    for (const s of this.structures.values()) {
      if (s.dirtyDb) this.saveStructureToDb(s);
    }
  }

  private flushDirtyVehicles() {
    for (const v of this.vehicles.values()) {
      if (v.dirtySave) this.saveVehicle(v);
    }
  }

  private checkRateLimit(p: InternalPlayer, key: string, minMs: number): boolean {
    const now = Date.now();
    const prev = p.rateLimits.get(key) || 0;
    if (now - prev < minMs) return false;
    p.rateLimits.set(key, now);
    return true;
  }

  private handleClientMessage(p: InternalPlayer, msg: ClientMessage) {
    switch (msg.type) {
      case 'select_character': {
        // Appearance is randomly assigned by server once per wipe and cannot be manually altered
        break;
      }

      case 'move': {
        if (!p.alive) return;
        if (!isFiniteNum(msg.x) || !isFiniteNum(msg.y) || !isFiniteNum(msg.z) || !isFiniteNum(msg.yaw) || !isFiniteNum(msg.pitch)) {
          return;
        }
        if (p.ridingVehicleId) return; // Vehicle position controls rider position
        const prevY = p.y;
        const dx = msg.x - p.x;
        const dz = msg.z - p.z;
        if (Math.hypot(dx, dz) < 16) {
          p.x = Math.max(-WORLD_HALF_SIZE, Math.min(WORLD_HALF_SIZE, msg.x));
          p.z = Math.max(-WORLD_HALF_SIZE, Math.min(WORLD_HALF_SIZE, msg.z));
          p.y = Math.max(-22, Math.min(120, msg.y));
        }
        p.yaw = msg.yaw;
        p.pitch = Math.max(-1.55, Math.min(1.55, msg.pitch));
        p.crouching = Boolean(msg.crouching);
        p.swimming = Boolean(msg.swimming);
        if (isFiniteNum(msg.headYawOffset)) {
          p.headYawOffset = Math.max(-Math.PI, Math.min(Math.PI, msg.headYawOffset));
        } else {
          p.headYawOffset = 0;
        }

        // Server-side fall height & impact damage tracking
        const water = getWaterSurfaceAt(p.x, p.z);
        const floorY = this.getVehicleFloorHeight(p.x, p.y + 0.5, p.z);
        const inDeepWater = water.hasWater && !water.frozen && water.waterY - floorY > 1.0 && p.y <= water.waterY + 0.2;
        if (p.swimming || inDeepWater) {
          p.fallPeakY = p.y;
        } else {
          if (p.y > p.fallPeakY) p.fallPeakY = p.y;
          const landed = p.y <= floorY + 0.4 && prevY > p.y;
          if (landed) {
            const drop = p.fallPeakY - p.y;
            p.fallPeakY = p.y;
            if (drop > 8.2) {
              const fallDmg = Math.min(120, (drop - 7.5) * 10.5);
              this.damagePlayer(p, fallDmg, {
                causeKind: 'fall',
                cause: 'Падение с высоты',
              });
            }
          } else if (p.y <= floorY + 0.25) {
            p.fallPeakY = p.y;
          }
        }
        p.lastMoveY = p.y;
        p.dirtySave = true;
        break;
      }

      case 'select_hotbar': {
        if (isValidInt(msg.slot, 0, 5)) {
          p.selectedHotbar = msg.slot;
        }
        break;
      }

      case 'use_item': {
        if (!p.alive) return;
        if (!isFiniteNum(msg.dirX) || !isFiniteNum(msg.dirY) || !isFiniteNum(msg.dirZ) || !isFiniteNum(msg.originX) || !isFiniteNum(msg.originY) || !isFiniteNum(msg.originZ)) {
          return;
        }
        if (Math.hypot(msg.originX - p.x, msg.originZ - p.z) > 4.5) return;
        this.handleUseItem(p, msg);
        break;
      }

      case 'use_inv_item': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'use_inv', 120)) return;
        const maxSlot = msg.kind === 'inv' ? 23 : msg.kind === 'hotbar' ? 5 : EQUIP_SLOTS.length - 1;
        if ((msg.kind !== 'inv' && msg.kind !== 'hotbar' && msg.kind !== 'equip') || !isValidInt(msg.slot, 0, maxSlot)) return;
        this.handleUseInvItem(p, msg.kind, msg.slot);
        break;
      }

      case 'reload': {
        if (!p.alive) return;
        this.handleReload(p);
        break;
      }

      case 'interact': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'interact', 140)) return;
        this.handleInteract(p, msg);
        break;
      }

      case 'station_action': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'station', 80)) return;
        this.handleStationAction(p, msg);
        break;
      }

      case 'place_structure': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'build', 160)) return;
        if (!isFiniteNum(msg.x) || !isFiniteNum(msg.y) || !isFiniteNum(msg.z) || !isFiniteNum(msg.rotY)) return;
        this.handlePlaceStructure(p, msg);
        break;
      }

      case 'upgrade_structure': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'upgrade', 120)) return;
        if (typeof msg.structureId !== 'string') return;
        this.handleUpgradeStructure(p, msg.structureId, msg.targetTier);
        break;
      }

      case 'repair_structure': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'repair', 150)) return;
        if (typeof msg.structureId !== 'string') return;
        this.handleRepairStructure(p, msg.structureId);
        break;
      }

      case 'set_code_lock': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'lock', 250)) return;
        if (typeof msg.structureId !== 'string' || typeof msg.code !== 'string') return;
        this.handleSetCodeLock(p, msg.structureId, msg.code);
        break;
      }

      case 'inv_move': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'inv_move', 45)) return;
        this.handleInvMove(p, msg);
        break;
      }

      case 'inv_drop': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'inv_drop', 120)) return;
        const maxDrop = msg.kind === 'inv' ? 23 : msg.kind === 'hotbar' ? 5 : msg.kind === 'equip' ? EQUIP_SLOTS.length - 1 : 0;
        if ((msg.kind !== 'inv' && msg.kind !== 'hotbar' && msg.kind !== 'armor' && msg.kind !== 'equip') || !isValidInt(msg.slot, 0, maxDrop)) {
          return;
        }
        this.handleInvDrop(p, msg.kind, msg.slot);
        break;
      }

      case 'craft': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'craft', 150)) return;
        if (typeof msg.recipeId !== 'string') return;
        this.handleCraft(p, msg.recipeId);
        break;
      }

      case 'cancel_craft': {
        if (!p.alive) return;
        if (typeof msg.queueId !== 'string') return;
        this.handleCancelCraft(p, msg.queueId);
        break;
      }

      case 'research': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'research', 250)) return;
        if (typeof msg.recipeId !== 'string') return;
        this.handleResearch(p, msg.recipeId);
        break;
      }

      case 'trade': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'trade', 180)) return;
        if (typeof msg.offerId !== 'string') return;
        this.handleTrade(p, msg.offerId);
        break;
      }

      case 'respawn': {
        if (!this.checkRateLimit(p, 'respawn', 450)) return;
        this.handleRespawn(p, msg.bagId ?? undefined);
        break;
      }

      case 'rename_bag': {
        if (!this.checkRateLimit(p, 'rename_bag', 300)) return;
        if (typeof msg.bagId !== 'string' || typeof msg.name !== 'string') return;
        const bag = p.sleepingBags.find((b) => b.id === msg.bagId);
        if (!bag) return;
        const nextName = msg.name.trim().slice(0, 28);
        if (!nextName) return;
        this.db.stmts.UpsertBag.run(bag.id, p.id, nextName, bag.x, bag.y, bag.z, bag.cooldownUntil || 0);
        p.sleepingBags = this.getPlayerBags(p.id);
        this.sendToast(p, `Спальник переименован: ${nextName}`, 'info');
        break;
      }

      case 'suicide': {
        if (!p.alive || !this.checkRateLimit(p, 'suicide', 1000)) return;
        this.killPlayer(p, { causeKind: 'suicide', cause: 'Самоубийство' });
        break;
      }

      case 'chat': {
        if (!this.checkRateLimit(p, 'chat', 400)) return;
        if (typeof msg.text !== 'string') return;
        this.handleChat(p, msg.channel, msg.text);
        break;
      }

      case 'clan_action': {
        if (!this.checkRateLimit(p, 'clan', 200)) return;
        this.handleClanAction(p, msg);
        break;
      }

      case 'friend_toggle': {
        if (typeof msg.targetPlayerId !== 'string' || msg.targetPlayerId === p.id) return;
        const idx = p.friends.indexOf(msg.targetPlayerId);
        if (idx >= 0) p.friends.splice(idx, 1);
        else p.friends.push(msg.targetPlayerId);
        p.dirtySave = true;
        this.sendSocialData(p);
        break;
      }

      case 'vehicle_action': {
        if (!p.alive) return;
        if (!this.checkRateLimit(p, 'veh_act', 150)) return;
        if (typeof msg.vehicleId !== 'string') return;
        const exitPose =
          msg.action === 'exit' &&
          isFiniteNum(msg.x) &&
          isFiniteNum(msg.y) &&
          isFiniteNum(msg.z) &&
          isFiniteNum(msg.rotY) &&
          isFiniteNum(msg.speed)
            ? { x: msg.x, y: msg.y, z: msg.z, rotY: msg.rotY, speed: msg.speed }
            : undefined;
        this.handleVehicleAction(p, msg.action, msg.vehicleId, exitPose);
        break;
      }

      case 'vehicle_drive': {
        if (!p.alive) return;
        if (
          typeof msg.vehicleId !== 'string' ||
          !isFiniteNum(msg.x) ||
          !isFiniteNum(msg.y) ||
          !isFiniteNum(msg.z) ||
          !isFiniteNum(msg.rotY) ||
          !isFiniteNum(msg.speed)
        ) {
          return;
        }
        this.handleVehicleDrive(p, msg);
        break;
      }

      case 'unlock_crate': {
        if (!p.alive) return;
        if (typeof msg.containerId !== 'string') return;
        this.handleUnlockCrate(p, msg.containerId);
        break;
      }

      case 'request_social': {
        this.sendSocialData(p);
        break;
      }

      case 'ping_check': {
        if (isFiniteNum(msg.ts) && p.ws) {
          this.send(p.ws, { type: 'pong_check', ts: msg.ts });
        }
        break;
      }

      case 'console_cmd': {
        if (!this.checkRateLimit(p, 'console_cmd', 120)) return;
        if (typeof msg.raw !== 'string') return;
        this.handleConsoleCommand(p, msg.raw);
        break;
      }

      case 'workshop_list': {
        if (p.ws) {
          this.send(p.ws, {
            type: 'workshop_data',
            skins: listWorkshopSkins(p.token),
            canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
          });
        }
        break;
      }

      case 'workshop_create': {
        if (!this.checkRateLimit(p, 'workshop_write', 300)) return;
        const res = createWorkshopSkin({
          token: p.token,
          authorName: p.name,
          title: msg.title,
          description: msg.description,
          category: msg.category,
          targetItemId: msg.targetItemId,
          finish: msg.finish,
          publish: Boolean(msg.publish),
        });
        if (!res.ok) {
          this.sendToast(p, res.error || 'Не удалось создать скин.', 'danger');
        } else {
          this.sendToast(p, `Скин "${res.skin?.title}" создан!`, 'success');
        }
        if (p.ws) {
          this.send(p.ws, {
            type: 'workshop_data',
            skins: listWorkshopSkins(p.token),
            canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
          });
        }
        break;
      }

      case 'workshop_update': {
        if (!this.checkRateLimit(p, 'workshop_write', 250)) return;
        const res = updateWorkshopSkin({
          token: p.token,
          skinId: msg.skinId,
          title: msg.title,
          description: msg.description,
          category: msg.category,
          targetItemId: msg.targetItemId,
          finish: msg.finish,
        });
        if (!res.ok) this.sendToast(p, res.error || 'Ошибка обновления скина.', 'danger');
        else this.sendToast(p, 'Изменения скина сохранены.', 'success');
        if (p.ws) {
          this.send(p.ws, {
            type: 'workshop_data',
            skins: listWorkshopSkins(p.token),
            canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
          });
        }
        break;
      }

      case 'workshop_publish': {
        if (!this.checkRateLimit(p, 'workshop_write', 250)) return;
        const res = publishWorkshopSkin({ token: p.token, skinId: msg.skinId, published: Boolean(msg.published) });
        if (!res.ok) this.sendToast(p, res.error || 'Ошибка публикации.', 'danger');
        else this.sendToast(p, msg.published ? 'Скин опубликован в мастерской!' : 'Скин скрыт из общего каталога.', 'info');
        if (p.ws) {
          this.send(p.ws, {
            type: 'workshop_data',
            skins: listWorkshopSkins(p.token),
            canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
          });
        }
        break;
      }

      case 'workshop_delete': {
        if (!this.checkRateLimit(p, 'workshop_write', 250)) return;
        const res = deleteWorkshopSkin({ token: p.token, skinId: msg.skinId });
        if (!res.ok) this.sendToast(p, res.error || 'Ошибка удаления.', 'danger');
        else this.sendToast(p, 'Скин удалён из мастерской.', 'info');
        if (p.ws) {
          this.send(p.ws, {
            type: 'workshop_data',
            skins: listWorkshopSkins(p.token),
            canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
          });
        }
        break;
      }

      case 'workshop_vote': {
        if (!this.checkRateLimit(p, 'workshop_react', 150)) return;
        const vote = msg.vote === 1 ? 1 : msg.vote === -1 ? -1 : 0;
        voteWorkshopSkin(p.token, msg.skinId, vote);
        if (p.ws) {
          this.send(p.ws, {
            type: 'workshop_data',
            skins: listWorkshopSkins(p.token),
            canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
          });
        }
        break;
      }

      case 'workshop_favorite': {
        if (!this.checkRateLimit(p, 'workshop_react', 150)) return;
        favoriteWorkshopSkin(p.token, msg.skinId, Boolean(msg.favorite));
        if (p.ws) {
          this.send(p.ws, {
            type: 'workshop_data',
            skins: listWorkshopSkins(p.token),
            canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
          });
        }
        break;
      }

      case 'workshop_collect': {
        if (!this.checkRateLimit(p, 'workshop_react', 150)) return;
        const res = collectWorkshopSkin(p.token, msg.skinId, Boolean(msg.collect));
        if (!res.ok) this.sendToast(p, res.error || 'Не удалось добавить скин.', 'warn');
        else this.sendToast(p, msg.collect ? 'Скин добавлен в ваш инвентарь скинов!' : 'Скин убран из инвентаря.', 'success');
        if (p.ws) {
          this.send(p.ws, {
            type: 'workshop_data',
            skins: listWorkshopSkins(p.token),
            canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
          });
        }
        break;
      }

      case 'skin_equip': {
        if (typeof msg.targetId !== 'string') return;
        const targetId = msg.targetId.trim().slice(0, 48);
        if (!targetId) return;
        if (!p.equippedSkins) p.equippedSkins = {};
        if (!msg.skinId) {
          delete p.equippedSkins[targetId];
          p.dirtySave = true;
          this.sendToast(p, 'Установлен стандартный вид.', 'info');
          return;
        }
        const skin = getWorkshopSkinById(msg.skinId, p.token);
        if (!skin || skin.targetItemId !== targetId) {
          this.sendToast(p, 'Скин не подходит для этого предмета.', 'warn');
          return;
        }
        if (!isSkinOwnedOrPublic(msg.skinId, p.token)) {
          if (!skin.published) {
            this.sendToast(p, 'Этот скин не доступен.', 'danger');
            return;
          }
          collectWorkshopSkin(p.token, msg.skinId, true);
        }
        p.equippedSkins[targetId] = skin.id;
        p.dirtySave = true;
        this.sendToast(p, `Экипирован скин "${skin.title}".`, 'success');
        break;
      }

      case 'apply_structure_skin': {
        if (!p.alive || typeof msg.structureId !== 'string') return;
        const s = this.structures.get(msg.structureId);
        if (!s || Math.hypot(p.x - s.x, p.z - s.z) > 10) return;
        if (!this.isPlayerAuthorized(p, s)) {
          this.sendToast(p, 'Вы не авторизованы для изменения скина этой постройки.', 'danger');
          return;
        }
        if (!msg.skinId) {
          s.skinId = null;
        } else {
          const skin = getWorkshopSkinById(msg.skinId, p.token);
          if (!skin || skin.targetItemId !== s.type) {
            this.sendToast(p, 'Выбранный скин не подходит для этого объекта.', 'warn');
            return;
          }
          if (!isSkinOwnedOrPublic(msg.skinId, p.token)) {
            if (!skin.published) return;
            collectWorkshopSkin(p.token, msg.skinId, true);
          }
          s.skinId = skin.id;
        }
        this.saveStructureToDb(s);
        this.broadcast({ type: 'structure_update', structure: this.publicStructure(s) });
        this.sendToast(p, s.skinId ? 'Скин постройки применён!' : 'Скин постройки сброшен.', 'success');
        break;
      }
    }
  }

  private getHeldStack(p: InternalPlayer): ItemStack | null {
    return p.hotbar[p.selectedHotbar] || null;
  }

  private countItem(p: InternalPlayer, itemId: string): number {
    let total = 0;
    for (const s of p.hotbar) if (s && s.itemId === itemId) total += s.qty;
    for (const s of p.inventory) if (s && s.itemId === itemId) total += s.qty;
    return total;
  }

  private consumeItem(p: InternalPlayer, itemId: string, qty: number): boolean {
    if (this.countItem(p, itemId) < qty) return false;
    let remaining = qty;
    const takeFrom = (arr: (ItemStack | null)[]) => {
      for (let i = 0; i < arr.length && remaining > 0; i++) {
        const s = arr[i];
        if (s && s.itemId === itemId) {
          const take = Math.min(s.qty, remaining);
          s.qty -= take;
          remaining -= take;
          if (s.qty <= 0) arr[i] = null;
        }
      }
    };
    takeFrom(p.inventory);
    takeFrom(p.hotbar);
    p.dirtySave = true;
    return true;
  }

  private giveItem(p: InternalPlayer, itemId: string, qty: number, ammo?: number): boolean {
    const def = ITEMS[itemId];
    if (!def) return false;
    let remaining = qty;

    const fillStacks = (arr: (ItemStack | null)[]) => {
      if (def.maxStack > 1) {
        for (let i = 0; i < arr.length && remaining > 0; i++) {
          const s = arr[i];
          if (s && s.itemId === itemId && s.qty < def.maxStack) {
            const add = Math.min(def.maxStack - s.qty, remaining);
            s.qty += add;
            remaining -= add;
          }
        }
      }
      for (let i = 0; i < arr.length && remaining > 0; i++) {
        if (!arr[i]) {
          const add = Math.min(def.maxStack, remaining);
          arr[i] = { itemId, qty: add, ammo: ammo ?? def.magSize };
          remaining -= add;
        }
      }
    };

    fillStacks(p.hotbar);
    fillStacks(p.inventory);
    p.dirtySave = true;
    return remaining === 0;
  }

  private handleReload(p: InternalPlayer) {
    const stack = this.getHeldStack(p);
    if (!stack) return;
    const def = ITEMS[stack.itemId];
    if (!def || !def.isRanged || !def.ammoId || !def.magSize) return;
    const currentAmmo = stack.ammo ?? 0;
    const needed = def.magSize - currentAmmo;
    if (needed <= 0) return;

    const available = this.countItem(p, def.ammoId);
    if (available <= 0) {
      this.sendToast(p, `Нет боеприпасов (${ITEMS[def.ammoId]?.name || def.ammoId})`, 'warn');
      return;
    }

    const load = Math.min(needed, available);
    this.consumeItem(p, def.ammoId, load);
    stack.ammo = currentAmmo + load;
    p.reloadingUntil = Date.now() + (def.reloadTime || 1.5) * 1000;
    p.dirtySave = true;
  }

  private handleUseItem(p: InternalPlayer, msg: Extract<ClientMessage, { type: 'use_item' }>) {
    const now = Date.now();
    const stack = this.getHeldStack(p);
    if (!stack) return;
    const def = ITEMS[stack.itemId];
    if (!def) return;

    if (now < p.reloadingUntil) return;
    const fireRateMs = (def.fireRate || 0.6) * 1000;
    if (now - p.lastShotAt < fireRateMs * 0.85) return;

    // Medical, Consumables, Blueprint Fragment
    if (def.category === 'medical' || def.category === 'consumable' || def.id === 'blueprint_fragment') {
      if (def.id === 'blueprint_fragment') {
        this.giveItem(p, 'scrap', def.scrapValue || 30);
        stack.qty -= 1;
        if (stack.qty <= 0) p.hotbar[p.selectedHotbar] = null;
        p.lastShotAt = now;
        this.sendToast(p, `Фрагмент расшифрован: +${def.scrapValue || 30} Скрапа!`, 'success');
        return;
      }
      if (def.healAmount) p.hp = Math.min(p.maxHp, p.hp + def.healAmount);
      if (def.hungerRestore) p.hunger = Math.max(0, Math.min(100, p.hunger + def.hungerRestore));
      if (def.thirstRestore) p.thirst = Math.max(0, Math.min(100, p.thirst + def.thirstRestore));
      if (def.radReduce) p.rad = Math.max(0, p.rad - def.radReduce);
      stack.qty -= 1;
      if (stack.qty <= 0) p.hotbar[p.selectedHotbar] = null;
      p.lastShotAt = now;
      this.sendToast(p, `Использовано: ${def.name}`, 'success');
      return;
    }

    // Thrown / Placed Explosives (Satchel / C4)
    if (def.id === 'satchel_charge' || def.id === 'c4_charge') {
      if (p.inSafeZone) {
        this.sendToast(p, 'В безопасной зоне Аванпоста взрывчатка запрещена!', 'warn');
        return;
      }
      const dirLen = Math.hypot(msg.dirX, msg.dirY, msg.dirZ) || 1;
      const dx = msg.dirX / dirLen;
      const dy = msg.dirY / dirLen;
      const dz = msg.dirZ / dirLen;
      const hit = this.raycastWorld(msg.originX, msg.originY, msg.originZ, dx, dy, dz, def.range || 6.5, p.id);
      const ex = hit ? hit.x : msg.originX + dx * 4.5;
      const ey = hit ? hit.y : Math.max(getTerrainHeight(msg.originX + dx * 4.5, msg.originZ + dz * 4.5), msg.originY + dy * 4.5);
      const ez = hit ? hit.z : msg.originZ + dz * 4.5;

      stack.qty -= 1;
      if (stack.qty <= 0) p.hotbar[p.selectedHotbar] = null;
      p.lastShotAt = now;
      this.sendToast(p, `${def.name} установлен! Детонация через 3 секунды...`, 'warn');
      setTimeout(() => {
        this.notifyNearbyNpcsOfSound(ex, ez, 95, Date.now());
        this.triggerExplosion(ex, ey, ez, def.splashRadius || 5, def.structureDamage || 250, def.damage || 120, p, def.id);
      }, 3000);
      return;
    }

    // Melee / Harvest tools
    if (def.isMelee) {
      p.lastShotAt = now;
      p.lastActionTime = now;
      p.lastActionType = 'swing';
      const dirLen = Math.hypot(msg.dirX, msg.dirY, msg.dirZ) || 1;
      const dx = msg.dirX / dirLen;
      const dy = msg.dirY / dirLen;
      const dz = msg.dirZ / dirLen;
      const range = def.range || 2.8;

      const hit = this.raycastWorld(msg.originX, msg.originY, msg.originZ, dx, dy, dz, range, p.id);
      if (!hit) return;

      if (hit.kind === 'node') {
        const node = this.nodes.get(hit.id);
        if (node && node.alive) this.harvestNode(p, node, def, { x: hit.x, y: hit.y, z: hit.z });
      } else if (hit.kind === 'npc') {
        const npc = this.npcs.get(hit.id);
        if (npc && npc.alive) {
          this.damageNpc(npc, def.damage || 15, p, hit.headshot);
          const isAnimal = npc.type === 'deer' || npc.type === 'boar' || npc.type === 'wolf' || npc.type === 'bear';
          this.broadcast({
            type: 'combat_fx',
            kind: 'hit',
            x: hit.x,
            y: hit.y,
            z: hit.z,
            hitPlayerId: p.id,
            headshot: hit.headshot,
            damage: def.damage,
            material: isAnimal ? 'flesh' : undefined,
          });
        }
      } else if (hit.kind === 'player') {
        if (p.inSafeZone || !this.worldConfig.pvpEnabled) {
          this.sendToast(p, p.inSafeZone ? 'PvP отключено в безопасной зоне Аванпоста.' : 'PvP временно отключено администратором.', 'warn');
          return;
        }
        const target = this.playersById.get(hit.id);
        if (target && target.alive && !target.inSafeZone) {
          const dmg = (def.damage || 15) * (hit.headshot ? 1.7 : 1.0);
          this.damagePlayer(target, dmg, {
            causeKind: 'player',
            cause: 'Ближний бой',
            killerId: p.id,
            killerName: p.name,
            killerKind: 'player',
            weaponItemId: def.id,
            weaponName: def.name,
            sourceX: p.x,
            sourceY: p.y,
            sourceZ: p.z,
            attackerPlayer: p,
          });
          this.broadcast({ type: 'combat_fx', kind: 'hit', x: hit.x, y: hit.y, z: hit.z, hitPlayerId: p.id, headshot: hit.headshot, damage: Math.round(dmg) });
        }
      } else if (hit.kind === 'structure') {
        const s = this.structures.get(hit.id);
        if (s && s.tier === 'twig') {
          this.damageStructure(s, 25, p);
        }
      }
      return;
    }

    // Ranged weapons
    if (def.isRanged) {
      if (p.inSafeZone) {
        this.sendToast(p, 'Оружие заблокировано в безопасной зоне Аванпоста.', 'warn');
        return;
      }
      const ammo = stack.ammo ?? 0;
      if (ammo <= 0) {
        this.sendToast(p, 'Магазин пуст! Нажмите [R] для перезарядки.', 'warn');
        return;
      }
      stack.ammo = ammo - 1;
      p.lastShotAt = now;
      p.lastActionTime = now;
      p.lastActionType = 'shoot';

      const isQuiet = def.id === 'hunting_bow' || def.id === 'crossbow';
      // Alert nearby NPCs & spook deer on gunfire
      this.notifyNearbyNpcsOfSound(p.x, p.z, isQuiet ? 20 : 68, now);

      // Oil Rig stealth vs loud gunfire escalation
      if (!isQuiet && Math.hypot(p.x - OIL_RIG_POS.x, p.z - OIL_RIG_POS.z) <= OIL_RIG_POS.radius + 10) {
        this.oilRigState.stealthBroken = true;
        if (p.y >= OIL_RIG_POS.deck2Y - 1.0 && !this.oilRigState.alarmActive) {
          this.triggerOilRigAlarm(p.name, now);
        }
      }

      const dirLen = Math.hypot(msg.dirX, msg.dirY, msg.dirZ) || 1;
      const baseDx = msg.dirX / dirLen;
      const baseDy = msg.dirY / dirLen;
      const baseDz = msg.dirZ / dirLen;
      const pellets = def.pelletCount || 1;
      const spread = def.spread || 0.01;

      for (let i = 0; i < pellets; i++) {
        const dx = baseDx + (Math.random() - 0.5) * spread * 2;
        const dy = baseDy + (Math.random() - 0.5) * spread * 2;
        const dz = baseDz + (Math.random() - 0.5) * spread * 2;
        const l = Math.hypot(dx, dy, dz) || 1;
        const nx = dx / l;
        const ny = dy / l;
        const nz = dz / l;

        const hit = this.raycastWorld(msg.originX, msg.originY, msg.originZ, nx, ny, nz, def.range || 150, p.id);
        const endX = hit ? hit.x : msg.originX + nx * 90;
        const endY = hit ? hit.y : msg.originY + ny * 90;
        const endZ = hit ? hit.z : msg.originZ + nz * 90;

        if (i === 0) {
          this.broadcast({
            type: 'combat_fx',
            kind: 'shot',
            x: msg.originX,
            y: msg.originY - 0.1,
            z: msg.originZ,
            toX: endX,
            toY: endY,
            toZ: endZ,
            itemId: def.id,
            sourceId: p.id,
          });
        }

        if (def.isExplosive) {
          this.triggerExplosion(endX, endY, endZ, def.splashRadius || 5.5, def.structureDamage || 320, def.damage || 160, p, def.id);
          continue;
        }

        if (!hit) continue;
        if (hit.kind === 'player') {
          if (!this.worldConfig.pvpEnabled) continue;
          const target = this.playersById.get(hit.id);
          if (target && target.alive && !target.inSafeZone) {
            const mult = hit.headshot ? 2.0 : 1.0;
            const dmg = (def.damage || 30) * mult;
            this.damagePlayer(target, dmg, {
              causeKind: 'player',
              cause: 'Огнестрельное ранение',
              killerId: p.id,
              killerName: p.name,
              killerKind: 'player',
              weaponItemId: def.id,
              weaponName: def.name,
              sourceX: p.x,
              sourceY: p.y,
              sourceZ: p.z,
              attackerPlayer: p,
            });
            this.broadcast({ type: 'combat_fx', kind: 'hit', x: hit.x, y: hit.y, z: hit.z, hitPlayerId: p.id, headshot: hit.headshot, damage: Math.round(dmg), material: 'flesh' });
          }
        } else if (hit.kind === 'npc') {
          const npc = this.npcs.get(hit.id);
          if (npc && npc.alive) {
            const mult = hit.headshot ? 1.8 : 1.0;
            const dmg = (def.damage || 30) * mult;
            this.damageNpc(npc, dmg, p, hit.headshot);
            const isAnimal = npc.type === 'deer' || npc.type === 'boar' || npc.type === 'wolf' || npc.type === 'bear';
            this.broadcast({ type: 'combat_fx', kind: 'hit', x: hit.x, y: hit.y, z: hit.z, hitPlayerId: p.id, headshot: hit.headshot, damage: Math.round(dmg), material: isAnimal ? 'flesh' : undefined });
          }
        } else if (hit.kind === 'structure') {
          const s = this.structures.get(hit.id);
          if (s) {
            // Small chip damage on twig/wood structures from bullets
            const sDmg = s.tier === 'twig' ? 12 : s.tier === 'wood' ? 3 : 0.5;
            this.damageStructure(s, sDmg, p);
            if (i === 0) {
              const mat = s.tier === 'metal' || s.tier === 'armored' ? 'metal' : s.tier === 'stone' ? 'stone' : 'wood';
              this.broadcast({ type: 'combat_fx', kind: 'impact', x: hit.x, y: hit.y, z: hit.z, material: mat });
            }
          }
        } else if ((hit.kind === 'terrain' || hit.kind === 'world') && i === 0) {
          this.broadcast({ type: 'combat_fx', kind: 'impact', x: hit.x, y: hit.y, z: hit.z, material: hit.material || 'terrain' });
        } else if (hit.kind === 'node' && i === 0) {
          const node = this.nodes.get(hit.id);
          if (node) {
            const mat = node.type === 'tree' ? 'wood' : node.type === 'metal_node' ? 'metal' : 'stone';
            this.broadcast({ type: 'combat_fx', kind: 'impact', x: hit.x, y: hit.y, z: hit.z, material: mat });
          }
        }
      }
    }
  }

  private raycastWorld(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    ignorePlayerId: string,
    options?: { sightOnly?: boolean },
  ): {
    kind: 'player' | 'npc' | 'node' | 'structure' | 'terrain' | 'world';
    id: string;
    x: number;
    y: number;
    z: number;
    dist: number;
    headshot: boolean;
    material?: ColliderMaterial;
  } | null {
    const sightOnly = Boolean(options?.sightOnly);
    let best: {
      kind: 'player' | 'npc' | 'node' | 'structure' | 'terrain' | 'world';
      id: string;
      x: number;
      y: number;
      z: number;
      dist: number;
      headshot: boolean;
      material?: ColliderMaterial;
    } | null = null;
    let bestDist = maxDist;

    // 1. Fine-step terrain check + binary refinement (blocks bullets & LoS through hills/ridges)
    let prevD = 0;
    for (let d = 0.75; d <= maxDist; d += 0.75) {
      const px = ox + dx * d;
      const py = oy + dy * d;
      const pz = oz + dz * d;
      const th = getTerrainHeight(px, pz);
      if (py <= th) {
        let lo = prevD;
        let hi = d;
        for (let b = 0; b < 4; b++) {
          const mid = (lo + hi) * 0.5;
          const mth = getTerrainHeight(ox + dx * mid, oz + dz * mid);
          if (oy + dy * mid <= mth) hi = mid;
          else lo = mid;
        }
        const hx = ox + dx * hi;
        const hz = oz + dz * hi;
        bestDist = hi;
        best = { kind: 'terrain', id: 'terrain', x: hx, y: getTerrainHeight(hx, hz), z: hz, dist: hi, headshot: false, material: 'terrain' };
        break;
      }
      prevD = d;
    }

    // 2. Structures via spatial DDA (walls, doorway jambs, closed doors/shutters, roofs, ceilings, foundations)
    const structCands = this.structureColliderGrid.queryRay(ox, oz, dx, dz, bestDist, 2.5);
    for (const c of structCands) {
      if (sightOnly && !c.blocksSight) continue;
      const t = intersectRayObb(ox, oy, oz, dx, dy, dz, c, bestDist);
      if (t !== null && t < bestDist) {
        bestDist = t;
        const colonIdx = c.id.indexOf(':');
        const structId = colonIdx > 0 ? c.id.slice(0, colonIdx) : c.id;
        best = {
          kind: 'structure',
          id: structId,
          x: ox + dx * t,
          y: oy + dy * t,
          z: oz + dz * t,
          dist: t,
          headshot: false,
          material: c.material,
        };
      }
    }

    // 3. Static Monument / Bridge / Micro-POI / Boulder / Grove Tree Colliders via spatial DDA
    const staticCands = this.staticWorldGrid.queryRay(ox, oz, dx, dz, bestDist, 3.0);
    for (const c of staticCands) {
      if (sightOnly && !c.blocksSight) continue;
      const t = intersectRayCollider(ox, oy, oz, dx, dy, dz, c, bestDist);
      if (t !== null && t < bestDist) {
        bestDist = t;
        best = {
          kind: 'world',
          id: c.id,
          x: ox + dx * t,
          y: oy + dy * t,
          z: oz + dz * t,
          dist: t,
          headshot: false,
          material: c.material,
        };
      }
    }

    // 4. Closed monument keycard & oneway blast doors
    for (const it of this.interactableDoors) {
      if (it.isOpen) continue;
      const t = intersectRayObb(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        { x: it.x, yMin: it.y, yMax: it.y + 3.0, z: it.z, rotY: it.rotY, hx: 0.25, hz: 1.38 },
        bestDist,
      );
      if (t !== null && t < bestDist) {
        bestDist = t;
        best = {
          kind: 'world',
          id: it.id,
          x: ox + dx * t,
          y: oy + dy * t,
          z: oz + dz * t,
          dist: t,
          headshot: false,
          material: 'metal',
        };
      }
    }

    // 5. Resource Nodes (trees & ore boulders block shots & LoS at ALL ranges!)
    const nodeCands = this.nodeGrid.queryRay(ox, oz, dx, dz, bestDist, 2.5);
    for (const n of nodeCands) {
      if (!n.alive || n.type === 'hemp') continue;
      if (n.type === 'tree') {
        const hitT =
          intersectRayCyl(ox, oy, oz, dx, dy, dz, n.x, n.y - 0.2, n.y + 7.2 * n.scale, n.z, 0.42 * n.scale, bestDist) ??
          (!sightOnly && maxDist <= 6
            ? intersectRayCyl(ox, oy, oz, dx, dy, dz, n.x, n.y - 0.2, n.y + 7.2 * n.scale, n.z, 0.72 * n.scale, bestDist)
            : null);
        if (hitT !== null && hitT < bestDist) {
          bestDist = hitT;
          best = {
            kind: 'node',
            id: n.id,
            x: ox + dx * hitT,
            y: oy + dy * hitT,
            z: oz + dz * hitT,
            dist: hitT,
            headshot: false,
            material: 'wood',
          };
        }
        continue;
      }
      const hitT = intersectRayCyl(
        ox,
        oy,
        oz,
        dx,
        dy,
        dz,
        n.x,
        n.y - 0.35,
        n.y + 1.95 * n.scale,
        n.z,
        1.25 * n.scale,
        bestDist,
      );
      if (hitT !== null && hitT < bestDist) {
        bestDist = hitT;
        best = {
          kind: 'node',
          id: n.id,
          x: ox + dx * hitT,
          y: oy + dy * hitT,
          z: oz + dz * hitT,
          dist: hitT,
          headshot: false,
          material: n.type === 'metal_node' || n.type === 'hqm_node' ? 'metal' : 'stone',
        };
      }
    }

    if (sightOnly) return best;

    // 6. Remote Players
    for (const target of this.playersById.values()) {
      if (target.id === ignorePlayerId || !target.alive || !target.ws || target.ws.readyState !== 1) continue;
      const pH = target.crouching ? 1.32 : 1.85;
      const hitT = this.raySphereCylinder(ox, oy, oz, dx, dy, dz, target.x, target.y, target.z, 0.52, pH);
      if (hitT && hitT.dist < bestDist) {
        bestDist = hitT.dist;
        best = {
          kind: 'player',
          id: target.id,
          x: hitT.x,
          y: hitT.y,
          z: hitT.z,
          dist: hitT.dist,
          headshot: hitT.y > target.y + pH * 0.76,
        };
      }
    }

    // 7. NPCs
    for (const npc of this.npcs.values()) {
      if (!npc.alive) continue;
      const r = npc.type === 'boss' || npc.type === 'bear' ? 0.95 : 0.65;
      const h = npc.type === 'boss' ? 2.3 : npc.type === 'deer' || npc.type === 'wolf' || npc.type === 'boar' ? 1.25 : 1.85;
      const hitT = this.raySphereCylinder(ox, oy, oz, dx, dy, dz, npc.x, npc.y, npc.z, r, h);
      if (hitT && hitT.dist < bestDist) {
        bestDist = hitT.dist;
        best = { kind: 'npc', id: npc.id, x: hitT.x, y: hitT.y, z: hitT.z, dist: hitT.dist, headshot: hitT.y > npc.y + h * 0.78 };
      }
    }

    return best;
  }

  private raySphereCylinder(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    tx: number,
    ty: number,
    tz: number,
    radius: number,
    height: number,
  ): { dist: number; x: number; y: number; z: number } | null {
    const rx = ox - tx;
    const rz = oz - tz;
    const a = dx * dx + dz * dz;
    if (a < 1e-6) return null;
    const b = 2 * (rx * dx + rz * dz);
    const c = rx * rx + rz * rz - radius * radius;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t <= 0) return null;
    const hy = oy + dy * t;
    if (hy < ty - 0.1 || hy > ty + height) return null;
    return { dist: t, x: ox + dx * t, y: hy, z: oz + dz * t };
  }

  private harvestNode(
    p: InternalPlayer,
    node: InternalNode,
    tool: typeof ITEMS[string],
    hitPos?: { x: number; y: number; z: number },
  ) {
    const power = tool.harvestPower || { wood: 10, stone: 10, ore: 10, flesh: 10 };
    let dmg = 20;
    let weakspotHit = false;
    let bonusQty = 0;
    let nodeDirty = false;

    let gatheredQty = 0;
    const gatherScale = Math.max(0.5, this.serverCfg.gatherScale || 1);
    const scaleQty = (n: number) => Math.max(1, Math.round(n * gatherScale));

    if (node.type === 'tree') {
      dmg = power.wood;
      const baseQty = scaleQty(Math.max(4, Math.round(power.wood * 0.55)));

      if (node.weakspotActive && hitPos) {
        const worldAng = node.rotY + (node.weakspotAngle ?? 0);
        const lh = node.weakspotHeight ?? 1.45;
        const surfR = 0.36 * (1 - 0.12 * lh) * node.scale;
        const wx = node.x + Math.sin(worldAng) * surfR;
        const wy = node.y + lh * node.scale;
        const wz = node.z + Math.cos(worldAng) * surfR;
        const hitDist = Math.hypot(hitPos.x - wx, hitPos.y - wy, hitPos.z - wz);
        if (hitDist <= 0.65 * node.scale) {
          weakspotHit = true;
          bonusQty = Math.max(3, Math.round(baseQty * 0.7));
          dmg = Math.round(dmg * 1.45);
          const dirSign = Math.random() < 0.5 ? -1 : 1;
          node.weakspotAngle = (node.weakspotAngle ?? 0) + dirSign * (0.55 + Math.random() * 0.65);
          node.weakspotHeight = 0.95 + Math.random() * 0.95;
          nodeDirty = true;
        }
      } else if (!node.weakspotActive) {
        const toPlayerAng = Math.atan2(p.x - node.x, p.z - node.z);
        node.weakspotActive = true;
        node.weakspotAngle = toPlayerAng - node.rotY + (Math.random() - 0.5) * 0.25;
        node.weakspotHeight = 1.2 + Math.random() * 0.45;
        nodeDirty = true;
      }

      gatheredQty = baseQty + bonusQty;
      this.giveItem(p, 'wood', gatheredQty);
    } else if (node.type === 'stone_node') {
      dmg = power.stone;
      gatheredQty = scaleQty(Math.max(4, Math.round(power.stone * 0.55)));
      this.giveItem(p, 'stone', gatheredQty);
    } else if (node.type === 'metal_node') {
      dmg = power.ore;
      const oreQ = scaleQty(Math.max(3, Math.round(power.ore * 0.48)));
      const stoneQ = scaleQty(4);
      gatheredQty = oreQ + stoneQ;
      this.giveItem(p, 'metal_ore', oreQ);
      this.giveItem(p, 'stone', stoneQ);
    } else if (node.type === 'hqm_node') {
      dmg = power.ore;
      const hqmQ = scaleQty(Math.max(2, Math.round(power.ore * 0.25)));
      const metQ = scaleQty(Math.max(2, Math.round(power.ore * 0.2)));
      const stoneQ = scaleQty(3);
      gatheredQty = hqmQ + metQ + stoneQ;
      this.giveItem(p, 'hqm_ore', hqmQ);
      this.giveItem(p, 'metal_ore', metQ);
      this.giveItem(p, 'stone', stoneQ);
    } else if (node.type === 'sulfur_node') {
      dmg = power.ore;
      const sulQ = scaleQty(Math.max(3, Math.round(power.ore * 0.45)));
      const stoneQ = scaleQty(4);
      gatheredQty = sulQ + stoneQ;
      this.giveItem(p, 'sulfur_ore', sulQ);
      this.giveItem(p, 'stone', stoneQ);
    } else if (node.type === 'hemp') {
      dmg = 20;
      gatheredQty = scaleQty(12);
      this.giveItem(p, 'cloth', gatheredQty);
    }

    node.hp -= dmg;
    const mat: 'wood' | 'stone' | 'ore' | 'sulfur' | 'hqm' | 'cloth' =
      node.type === 'tree'
        ? 'wood'
        : node.type === 'metal_node'
          ? 'ore'
          : node.type === 'hqm_node'
            ? 'hqm'
            : node.type === 'sulfur_node'
              ? 'sulfur'
              : node.type === 'hemp'
                ? 'cloth'
                : 'stone';

    const destroyed = node.hp <= 0;
    this.broadcast({
      type: 'combat_fx',
      kind: 'harvest',
      x: hitPos ? hitPos.x : node.x,
      y: hitPos ? hitPos.y : node.y + 1.2,
      z: hitPos ? hitPos.z : node.z,
      material: mat,
      destroyed,
      sourceId: p.id,
      weakspotHit,
      bonusQty,
    });

    if (destroyed) {
      node.hp = 0;
      node.alive = false;
      node.weakspotActive = false;
      node.respawnAt = Date.now() + Math.round(90_000 * this.worldConfig.lootRespawnMult);
      if (node.type === 'tree') {
        const q = scaleQty(35);
        this.giveItem(p, 'wood', q);
        gatheredQty += q;
      } else if (node.type === 'stone_node') {
        const q = scaleQty(30);
        this.giveItem(p, 'stone', q);
        gatheredQty += q;
      } else if (node.type === 'metal_node') {
        const mQ = scaleQty(25);
        const hQ = scaleQty(2);
        this.giveItem(p, 'metal_ore', mQ);
        this.giveItem(p, 'high_quality_metal', hQ);
        gatheredQty += mQ + hQ;
      } else if (node.type === 'hqm_node') {
        const oQ = scaleQty(16);
        const hQ = scaleQty(2);
        this.giveItem(p, 'hqm_ore', oQ);
        this.giveItem(p, 'high_quality_metal', hQ);
        gatheredQty += oQ + hQ;
      } else if (node.type === 'sulfur_node') {
        const sQ = scaleQty(24);
        this.giveItem(p, 'sulfur_ore', sQ);
        gatheredQty += sQ;
      }
      this.broadcast({ type: 'node_update', node: this.publicNode(node) });
    } else if (nodeDirty || node.type !== 'tree') {
      this.broadcast({ type: 'node_update', node: this.publicNode(node) });
    }

    if (gatheredQty > 0) {
      this.trackStat(p, 'resourcesHarvested', gatheredQty);
      this.awardXp(p, destroyed ? 14 : 4);
    }
  }

  private damagePlayer(target: InternalPlayer, rawDamage: number, metaOrName: DamageMeta | string, attackerPlayer?: InternalPlayer) {
    if (!target.alive) return;
    const meta: DamageMeta =
      typeof metaOrName === 'string'
        ? {
            causeKind: attackerPlayer ? 'player' : 'unknown',
            cause: metaOrName,
            killerName: attackerPlayer?.name || null,
            killerId: attackerPlayer?.id || null,
            killerKind: attackerPlayer ? 'player' : null,
            attackerPlayer,
          }
        : metaOrName;

    const { armorProtect } = this.getPlayerDefenseTotals(target);
    const ignoreArmor = meta.causeKind === 'drown' || meta.causeKind === 'radiation' || meta.causeKind === 'cold' || meta.causeKind === 'hunger' || meta.causeKind === 'thirst';
    const finalDmg = ignoreArmor ? Math.max(1, rawDamage) : Math.max(1, rawDamage * (1 - armorProtect));
    target.hp = Math.max(0, target.hp - finalDmg);
    target.lastHitTime = Date.now();
    target.dirtySave = true;

    if (target.hp <= 0) {
      if (meta.attackerPlayer && meta.attackerPlayer.id !== target.id) {
        meta.attackerPlayer.kills += 1;
        this.trackStat(meta.attackerPlayer, 'pvpKills', 1);
        this.awardXp(meta.attackerPlayer, 75);
        meta.attackerPlayer.dirtySave = true;
      }
      this.killPlayer(target, meta);
    }
  }

  private killPlayer(p: InternalPlayer, metaOrReason: DamageMeta | string) {
    if (!p.alive) return;
    const meta: DamageMeta =
      typeof metaOrReason === 'string'
        ? { causeKind: 'unknown', cause: metaOrReason }
        : metaOrReason;

    this.ejectFromVehicle(p);
    const now = Date.now();
    p.alive = false;
    p.hp = 0;
    p.deaths += 1;

    const grid = getMapGridCoord(p.x, p.z);
    const distMeters =
      meta.sourceX !== undefined && meta.sourceZ !== undefined
        ? Math.round(Math.hypot(p.x - meta.sourceX, (p.y - (meta.sourceY ?? p.y)), p.z - meta.sourceZ))
        : null;
    const bornAt = p.bornAt || now;
    const survivedSec = Math.max(0, Math.round((now - bornAt) / 1000));

    const summaryLabel = meta.killerName
      ? `${meta.killerName}${meta.weaponName ? ` (${meta.weaponName})` : ''}`
      : meta.cause;
    p.killedBy = summaryLabel;
    p.lastDeath = {
      x: p.x,
      y: p.y,
      z: p.z,
      grid,
      cause: meta.cause,
      causeKind: meta.causeKind,
      killerName: meta.killerName ?? null,
      killerId: meta.killerId ?? null,
      killerKind: meta.killerKind ?? null,
      weaponItemId: meta.weaponItemId ?? null,
      weaponName: meta.weaponName ?? null,
      distanceMeters: distMeters,
      bornAt,
      survivedSec,
      at: now,
    };

    const dropped: (ItemStack | null)[] = [];
    for (let i = 0; i < p.inventory.length; i++) {
      if (p.inventory[i]) {
        dropped.push(p.inventory[i]);
        p.inventory[i] = null;
      }
    }
    for (let i = 0; i < p.hotbar.length; i++) {
      if (p.hotbar[i]) {
        dropped.push(p.hotbar[i]);
        p.hotbar[i] = null;
      }
    }
    for (const { key } of EQUIP_SLOTS) {
      const eq = p.equipment[key];
      if (eq) {
        dropped.push(eq);
        p.equipment[key] = null;
      }
    }
    p.armorSlot = null;

    if (dropped.length > 0) {
      while (dropped.length < 18) dropped.push(null);
      const bag: InternalContainer = {
        id: uid('loot'),
        type: 'loot_bag',
        x: p.x,
        y: Math.max(getTerrainHeight(p.x, p.z), p.y),
        z: p.z,
        rotY: 0,
        items: dropped.slice(0, 24),
        respawnAt: now + 300_000,
      };
      this.containers.set(bag.id, bag);
      this.broadcast({ type: 'container_add', container: this.publicContainer(bag) });
    }

    this.savePlayer(p);
    this.sendToast(p, `Вы погибли в квадрате ${grid} (${summaryLabel}).`, 'danger');
    this.broadcastChat({
      id: uid('kill'),
      channel: 'system',
      senderId: 'system',
      senderName: 'Сводка',
      text: `${p.name} погиб в квадрате ${grid} (${summaryLabel}).`,
      timestamp: now,
    });
  }

  private damageNpc(npc: InternalNpc, dmg: number, attacker: InternalPlayer, headshot: boolean) {
    if (npc.type === 'trader') return;
    npc.hp -= dmg;
    npc.targetPlayerId = attacker.id;
    npc.alertedUntil = Date.now() + 10_000;
    npc.alertX = attacker.x;
    npc.alertZ = attacker.z;
    if (npc.hp <= 0) {
      npc.hp = 0;
      npc.alive = false;
      npc.respawnAt = npc.eventId ? 0 : Date.now() + (npc.type === 'boss' ? 180_000 : 95_000);
      this.trackStat(attacker, 'npcsKilled', 1);
      this.awardXp(attacker, npc.type === 'boss' ? 150 : npc.type === 'deer' ? 12 : 28);

      // Loot drops
      if (npc.type === 'deer' || npc.type === 'boar' || npc.type === 'wolf' || npc.type === 'bear') {
        const meatQty = npc.type === 'bear' ? 6 : 3;
        this.giveItem(attacker, 'raw_meat', meatQty);
        this.giveItem(attacker, 'leather', npc.type === 'bear' ? 25 : 12);
        this.giveItem(attacker, 'animal_fat', npc.type === 'bear' ? 18 : 8);
        this.giveItem(attacker, 'bones', npc.type === 'bear' ? 16 : 8);
        this.sendToast(attacker, `Добыча с "${npc.name}": мясо, кожа, жир, кости`, 'success');
      } else {
        const items: (ItemStack | null)[] = Array(12).fill(null);
        items[0] = { itemId: 'scrap', qty: npc.type === 'boss' ? 85 : 22 };
        items[1] = { itemId: 'medical_syringe', qty: npc.type === 'boss' ? 3 : 1 };
        if (npc.type === 'boss' || npc.type === 'heavy_scientist') {
          items[0] = { itemId: 'scrap', qty: npc.type === 'boss' ? 85 : 42 };
          items[1] = { itemId: 'medical_syringe', qty: npc.type === 'boss' ? 3 : 2 };
          items[2] = { itemId: npc.type === 'boss' ? 'lr300' : Math.random() < 0.5 ? 'mp5' : 'lr300', qty: 1, ammo: 30 };
          items[3] = { itemId: npc.type === 'boss' ? 'c4_charge' : 'rifle_ammo', qty: npc.type === 'boss' ? 1 : 28 };
          items[4] = { itemId: npc.type === 'boss' ? 'heavy_armor' : 'metal_chestplate', qty: 1 };
          items[5] = { itemId: 'keycard_red', qty: 1 };
          items[6] = { itemId: 'high_quality_metal', qty: npc.type === 'boss' ? 24 : 10 };
          if (npc.type === 'boss') {
            this.broadcastToast(`${attacker.name} уничтожил Босса Джаггернаута на Военной Базе!`, 'success');
          }
        } else {
          items[2] = { itemId: Math.random() < 0.5 ? 'pistol_ammo' : 'rifle_ammo', qty: 18 };
          if (Math.random() < 0.35) items[3] = { itemId: npc.type === 'scientist' ? (Math.random() < 0.35 ? 'keycard_blue' : 'keycard_green') : 'smg', qty: 1, ammo: 24 };
          if (npc.type === 'scientist' && Math.random() < 0.25) items[4] = { itemId: 'hazmat_suit', qty: 1 };
        }
        const bag: InternalContainer = {
          id: uid('npcloot'),
          type: 'loot_bag',
          x: npc.x,
          y: npc.fixedY !== undefined ? npc.fixedY : getTerrainHeight(npc.x, npc.z),
          z: npc.z,
          rotY: 0,
          items,
          respawnAt: Date.now() + 240_000,
        };
        this.containers.set(bag.id, bag);
        this.broadcast({ type: 'container_add', container: this.publicContainer(bag) });

        // If patrol convoy squad eliminated, drop military supply crate!
        if (npc.eventId) {
          const remaining = Array.from(this.npcs.values()).some((n) => n.eventId === npc.eventId && n.alive);
          const ev = this.events.find((e) => e.id === npc.eventId && e.type === 'patrol_convoy');
          if (!remaining && ev) {
            const crate: InternalContainer = {
              id: uid('convoy_loot'),
              type: 'crate_military',
              x: npc.x + 1.2,
              y: getTerrainHeight(npc.x + 1.2, npc.z + 1.2),
              z: npc.z + 1.2,
              rotY: 0,
              items: this.rollLootForContainer('crate_military'),
              respawnAt: 0,
            };
            this.containers.set(crate.id, crate);
            this.broadcast({ type: 'container_add', container: this.publicContainer(crate) });
            this.broadcastToast(`${attacker.name} разгромил вооружённый патруль! Военный ящик сброшен на месте боя.`, 'success');
          }
        }
      }
      if (headshot) attacker.kills += 0;
    }
  }

  private triggerExplosion(
    x: number,
    y: number,
    z: number,
    radius: number,
    structDmg: number,
    playerDmg: number,
    attacker: InternalPlayer,
    weaponItemId?: string,
  ) {
    this.broadcast({ type: 'combat_fx', kind: 'explosion', x, y, z });

    // Damage structures in radius
    for (const s of Array.from(this.structures.values())) {
      const d = Math.hypot(s.x - x, s.y + 1 - y, s.z - z);
      if (d <= radius) {
        const falloff = Math.max(0.25, 1 - d / radius);
        this.damageStructure(s, structDmg * falloff, attacker);
      }
    }

    // Damage players in radius
    const weaponName = weaponItemId ? ITEMS[weaponItemId]?.name || weaponItemId : 'Взрыв';
    for (const target of this.playersById.values()) {
      if (!target.alive || target.inSafeZone) continue;
      const d = Math.hypot(target.x - x, target.y + 1 - y, target.z - z);
      if (d <= radius) {
        const falloff = Math.max(0.2, 1 - d / radius);
        this.damagePlayer(target, playerDmg * falloff, {
          causeKind: 'explosion',
          cause: 'Взрыв',
          killerId: attacker.id,
          killerName: attacker.name,
          killerKind: 'player',
          weaponItemId: weaponItemId ?? null,
          weaponName,
          sourceX: attacker.x,
          sourceY: attacker.y,
          sourceZ: attacker.z,
          attackerPlayer: attacker,
        });
      }
    }

    // Damage NPCs in radius
    for (const npc of this.npcs.values()) {
      if (!npc.alive || npc.type === 'trader') continue;
      const d = Math.hypot(npc.x - x, npc.y + 1 - y, npc.z - z);
      if (d <= radius) {
        this.damageNpc(npc, playerDmg * Math.max(0.25, 1 - d / radius), attacker, false);
      }
    }

    // Damage vehicles in radius
    for (const v of this.vehicles.values()) {
      if (v.hp <= 0) continue;
      const d = Math.hypot(v.x - x, v.y - y, v.z - z);
      if (d <= radius + 1.5) {
        v.hp = Math.max(0, v.hp - playerDmg * 0.9 * Math.max(0.25, 1 - d / (radius + 1.5)));
        v.dirtySave = true;
      }
    }
  }

  private damageStructure(s: InternalStructure, dmg: number, attacker: InternalPlayer) {
    s.hp = Math.max(0, s.hp - dmg);
    const isRaid = s.ownerId !== attacker.id && (!s.clanId || s.clanId !== attacker.clanId);

    if (isRaid && dmg >= 20) {
      const msgText = `Рейд: ${attacker.name} атакует ваш объект "${BUILDING_CONFIG[s.type]?.name || s.type}"!`;
      this.db.stmts.InsertBaseLog.run(uid('log'), s.ownerId, msgText, Date.now());
      const owner = this.playersById.get(s.ownerId);
      if (owner && owner.ws && owner.ws.readyState === 1) {
        this.sendToast(owner, `ТРЕВОГА РЕЙДА! Вашу базу атакует ${attacker.name}!`, 'danger');
      }
    }

    if (s.hp <= 0) {
      this.structures.delete(s.id);
      this.removeStructureColliders(s.id);
      this.db.stmts.DeleteStructure.run(s.id);
      for (const c of this.containers.values()) {
        if (c.structureId === s.id) {
          this.containers.delete(c.id);
          this.db.stmts.DeleteContainer.run(c.id);
          this.broadcast({ type: 'container_remove', id: c.id });
        }
      }
      for (const st of this.stations.values()) {
        if (st.structureId === s.id) {
          this.stations.delete(st.id);
          this.db.stmts.DeleteStation.run(st.id);
        }
      }
      if (s.type === 'sleeping_bag') {
        this.db.stmts.DeleteBag.run(s.id);
        const owner = this.playersById.get(s.ownerId);
        if (owner) owner.sleepingBags = this.getPlayerBags(owner.id);
      }
      this.broadcast({ type: 'structure_remove', id: s.id });
    } else {
      s.dirtyDb = true;
      if (dmg >= 15) this.saveStructureToDb(s);
      this.broadcast({ type: 'structure_update', structure: this.publicStructure(s) });
    }
  }

  private canBuildAt(p: InternalPlayer, x: number, z: number): boolean {
    if (getRoadFactor(x, z) > 0.45) return false;
    const w = getWaterSurfaceAt(x, z);
    if (w.hasWater && !w.frozen && w.depth > 0.8) return false;
    for (const poi of POIS) {
      const blockedRadius = poi.safeZone ? poi.radius + 10 : poi.radius - 4;
      if (Math.hypot(x - poi.x, z - poi.z) < blockedRadius) return false;
    }
    // Check nearby Tool Cupboards
    for (const s of this.structures.values()) {
      if (s.type === 'tool_cupboard') {
        if (Math.hypot(x - s.x, z - s.z) <= 22) {
          const isAuth =
            s.ownerId === p.id ||
            s.authorizedIds.includes(p.id) ||
            (p.clanId && s.clanId === p.clanId);
          if (!isAuth) return false;
        }
      }
    }
    return true;
  }

  private getPlayerWorkbenchLevel(p: InternalPlayer): 0 | 1 | 2 {
    let best: 0 | 1 | 2 = 0;
    if (isInSafeZone(p.x, p.z)) best = 2; // Outpost has Lv2 workbench
    for (const s of this.structures.values()) {
      if (s.type === 'workbench_2' && Math.hypot(p.x - s.x, p.z - s.z) < 6.5) return 2;
      if (s.type === 'workbench_1' && Math.hypot(p.x - s.x, p.z - s.z) < 6.5) best = Math.max(best, 1) as 0 | 1 | 2;
    }
    return best;
  }

  private validateStructurePlacement(
    p: InternalPlayer,
    type: StructureType,
    x: number,
    y: number,
    z: number,
    rotY: number,
  ): { ok: boolean; reason?: string } {
    if (!this.canBuildAt(p, x, z)) {
      return { ok: false, reason: 'Строительство запрещено (чужой шкаф, дорога, вода или монумент)!' };
    }
    return validateBuildPlacementServer(type, x, y, z, rotY, this.structures.values(), {
      getTerrainHeight,
      getTerrainSlope,
      getWaterSurfaceAt,
      getRoadFactor,
    });
  }

  private handlePlaceStructure(p: InternalPlayer, msg: Extract<ClientMessage, { type: 'place_structure' }>) {
    const cfg = BUILDING_CONFIG[msg.structureType];
    if (!cfg) return;
    if (Math.hypot(msg.x - p.x, msg.z - p.z) > 12) return;

    const check = this.validateStructurePlacement(p, msg.structureType, msg.x, msg.y, msg.z, msg.rotY);
    if (!check.ok) {
      this.sendToast(p, check.reason || 'Невозможно разместить постройку здесь!', 'danger');
      return;
    }

    // Check resources OR deployable item in inventory
    const held = this.getHeldStack(p);
    let consumedDeployable = false;
    if (!cfg.isStructural) {
      if (held && ITEMS[held.itemId]?.deployStructureType === msg.structureType) {
        held.qty -= 1;
        if (held.qty <= 0) p.hotbar[p.selectedHotbar] = null;
        consumedDeployable = true;
      } else if (this.countItem(p, msg.structureType) > 0) {
        this.consumeItem(p, msg.structureType, 1);
        consumedDeployable = true;
      }
    }

    if (!consumedDeployable) {
      for (const ing of cfg.cost) {
        if (this.countItem(p, ing.itemId) < ing.qty) {
          this.sendToast(p, `Недостаточно ресурсов: ${ITEMS[ing.itemId]?.name} (${ing.qty})`, 'warn');
          return;
        }
      }
      for (const ing of cfg.cost) {
        this.consumeItem(p, ing.itemId, ing.qty);
      }
    }

    const tier: BuildingTier = cfg.isStructural ? 'twig' : 'wood';
    const maxHp = Math.round(cfg.baseHp * TIER_HP_MULTIPLIER[tier]);
    const id = uid('str');

    let appliedSkinId: string | null = null;
    const candidateSkinId =
      typeof msg.skinId === 'string' && msg.skinId.length > 0
        ? msg.skinId
        : p.equippedSkins?.[msg.structureType] || null;
    if (candidateSkinId) {
      const skin = getWorkshopSkinById(candidateSkinId, p.token);
      if (skin && skin.targetItemId === msg.structureType && (skin.published || isSkinOwnedOrPublic(candidateSkinId, p.token))) {
        appliedSkinId = skin.id;
      }
    }

    const s: InternalStructure = {
      id,
      type: msg.structureType,
      tier,
      x: msg.x,
      y: msg.y,
      z: msg.z,
      rotY: msg.rotY,
      hp: maxHp,
      maxHp,
      ownerId: p.id,
      ownerName: p.name,
      clanId: p.clanId,
      hasCodeLock: false,
      codeHash: null,
      isLocked: false,
      isOpen: false,
      authorizedIds: [p.id],
      skinId: appliedSkinId,
      createdAt: Date.now(),
    };

    this.structures.set(id, s);
    this.syncStructureColliders(s);
    this.saveStructureToDb(s);

    if (msg.structureType === 'wood_chest') {
      const c: InternalContainer = {
        id: uid('chest'),
        type: 'chest',
        x: msg.x,
        y: msg.y,
        z: msg.z,
        rotY: msg.rotY,
        items: Array(18).fill(null),
        structureId: id,
        respawnAt: 0,
      };
      this.containers.set(c.id, c);
      this.db.stmts.UpsertContainer.run(c.id, c.type, c.x, c.y, c.z, c.rotY, JSON.stringify(c.items), id, 0);
      this.broadcast({ type: 'container_add', container: this.publicContainer(c) });
    } else if (msg.structureType === 'sleeping_bag') {
      this.db.stmts.UpsertBag.run(id, p.id, `Спальник (${Math.round(msg.x)}, ${Math.round(msg.z)})`, msg.x, msg.y, msg.z, 0);
      p.sleepingBags = this.getPlayerBags(p.id);
      this.sendToast(p, 'Точка возрождения (спальный мешок) установлена!', 'success');
    } else if (msg.structureType === 'tool_cupboard') {
      this.db.stmts.InsertBaseLog.run(uid('log'), p.id, `Установлен шкаф авторизации на (${Math.round(msg.x)}, ${Math.round(msg.z)})`, Date.now());
      this.sendToast(p, 'Шкаф авторизации установлен! База защищена в радиусе 22м.', 'success');
    } else if (msg.structureType === 'furnace' || msg.structureType === 'refinery') {
      this.createStationForStructure(s);
      this.sendToast(
        p,
        `${msg.structureType === 'refinery' ? 'Переработчик / НПЗ' : 'Плавильная печь'} установлен! Нажмите [E] для управления.`,
        'success',
      );
    }

    this.trackStat(p, 'structuresBuilt', 1);
    this.awardXp(p, 12);
    this.broadcast({ type: 'structure_add', structure: this.publicStructure(s) });
  }

  private createStationForStructure(s: InternalStructure): ProcessingStationState {
    const kind: StationKind = s.type === 'refinery' ? 'refinery' : 'furnace';
    const st: ProcessingStationState = {
      id: `st_${s.id}`,
      kind,
      label: kind === 'refinery' ? 'Переработчик / НПЗ' : 'Плавильная печь',
      x: s.x,
      y: s.y,
      z: s.z,
      rotY: s.rotY,
      structureId: s.id,
      fuel: null,
      inputs: Array(4).fill(null),
      outputs: Array(4).fill(null),
      isRunning: false,
      progress: 0,
    };
    this.stations.set(st.id, st);
    this.db.stmts.UpsertStation.run(
      st.id,
      st.kind,
      st.label,
      st.x,
      st.y,
      st.z,
      st.rotY,
      s.id,
      null,
      JSON.stringify(st.inputs),
      JSON.stringify(st.outputs),
      0,
      0,
    );
    return st;
  }

  private handleUpgradeStructure(p: InternalPlayer, structureId: string, targetTier: BuildingTier) {
    const s = this.structures.get(structureId);
    if (!s || !BUILDING_CONFIG[s.type]?.isStructural) return;
    if (Math.hypot(p.x - s.x, p.z - s.z) > 10) return;
    if (!this.canBuildAt(p, s.x, s.z)) {
      this.sendToast(p, 'Вы не авторизованы в шкафу для улучшения.', 'danger');
      return;
    }

    const order: BuildingTier[] = ['twig', 'wood', 'stone', 'metal', 'armored'];
    if (order.indexOf(targetTier) <= order.indexOf(s.tier) || targetTier === 'twig') return;

    const cost = TIER_UPGRADE_COST[targetTier];
    if (this.countItem(p, cost.itemId) < cost.qty) {
      this.sendToast(p, `Нужно ${cost.qty}x ${ITEMS[cost.itemId]?.name} для улучшения.`, 'warn');
      return;
    }

    this.consumeItem(p, cost.itemId, cost.qty);
    s.tier = targetTier;
    s.maxHp = Math.round(BUILDING_CONFIG[s.type].baseHp * TIER_HP_MULTIPLIER[targetTier]);
    s.hp = s.maxHp;

    this.saveStructureToDb(s);
    this.broadcast({ type: 'structure_update', structure: this.publicStructure(s) });
    this.sendToast(p, `Постройка улучшена до уровня "${targetTier}".`, 'success');
  }

  private handleRepairStructure(p: InternalPlayer, structureId: string) {
    const s = this.structures.get(structureId);
    if (!s || s.hp >= s.maxHp) return;
    if (Math.hypot(p.x - s.x, p.z - s.z) > 10) return;
    const repairItem = s.tier === 'stone' ? 'stone' : s.tier === 'metal' ? 'metal_frag' : s.tier === 'armored' ? 'high_quality_metal' : 'wood';
    if (!this.consumeItem(p, repairItem, 10)) {
      this.sendToast(p, `Нужно 10x ${ITEMS[repairItem]?.name} для ремонта.`, 'warn');
      return;
    }
    s.hp = Math.min(s.maxHp, s.hp + Math.round(s.maxHp * 0.35));
    this.saveStructureToDb(s);
    this.broadcast({ type: 'structure_update', structure: this.publicStructure(s) });
  }

  private handleSetCodeLock(p: InternalPlayer, structureId: string, rawCode: string) {
    const s = this.structures.get(structureId);
    if (!s) return;
    const pin = rawCode.trim().slice(0, 6);
    if (!/^\d{4,6}$/.test(pin)) {
      this.sendToast(p, 'Код должен состоять из 4-6 цифр.', 'warn');
      return;
    }

    if (!s.hasCodeLock) {
      if (s.ownerId !== p.id && !(p.clanId && s.clanId === p.clanId)) {
        this.sendToast(p, 'Только владелец может установить кодовый замок.', 'danger');
        return;
      }
      if (!this.consumeItem(p, 'code_lock', 1)) {
        this.sendToast(p, 'Скрафтите Кодовый замок в инвентаре!', 'warn');
        return;
      }
      s.hasCodeLock = true;
      s.codeHash = hashPin(pin);
      s.isLocked = true;
      if (!s.authorizedIds.includes(p.id)) s.authorizedIds.push(p.id);
      this.sendToast(p, 'Кодовый замок установлен и заблокирован!', 'success');
    } else {
      // Unlock attempt with PIN
      if (s.codeHash === hashPin(pin)) {
        if (!s.authorizedIds.includes(p.id)) s.authorizedIds.push(p.id);
        this.sendToast(p, 'Код принят! Вы авторизованы.', 'success');
      } else {
        this.damagePlayer(p, 12, { causeKind: 'shock', cause: 'Удар током кодового замка' });
        this.sendToast(p, 'Неверный пин-код! Удар током (-12 HP).', 'danger');
        return;
      }
    }

    this.saveStructureToDb(s);
    this.broadcast({ type: 'structure_update', structure: this.publicStructure(s) });
  }

  private handleInteract(p: InternalPlayer, msg: Extract<ClientMessage, { type: 'interact' }>) {
    if (msg.targetKind === 'node') {
      const node = this.nodes.get(msg.targetId);
      if (node && node.alive && node.type === 'hemp' && Math.hypot(p.x - node.x, p.z - node.z) < 5) {
        this.harvestNode(p, node, ITEMS.rock);
      }
      return;
    }

    if (msg.targetKind === 'container') {
      const c = this.containers.get(msg.targetId);
      if (!c || Math.hypot(p.x - c.x, p.z - c.z) > 6.5 || Math.abs(p.y - c.y) > 4.5) return;
      if (c.lockedUntil && c.lockedUntil > Date.now()) {
        this.handleUnlockCrate(p, c.id);
        return;
      }
      if (c.structureId) {
        const s = this.structures.get(c.structureId);
        if (s && s.hasCodeLock && s.isLocked && !this.isPlayerAuthorized(p, s)) {
          this.sendToast(p, 'Ящик закрыт кодовым замком! Введите пин-код.', 'warn');
          return;
        }
      }
      if (p.ws) this.send(p.ws, { type: 'open_container', container: this.publicContainer(c) });
      return;
    }

    if (msg.targetKind === 'npc') {
      const npc = this.npcs.get(msg.targetId);
      if (npc && npc.type === 'trader' && Math.hypot(p.x - npc.x, p.z - npc.z) < 7) {
        if (p.ws) this.send(p.ws, { type: 'open_trader', offers: TRADER_OFFERS });
      }
      return;
    }

    if (msg.targetKind === 'interactable') {
      const it = this.interactables.get(msg.targetId);
      if (!it) return;
      const d2 = Math.hypot(p.x - it.x, p.z - it.z);
      if (d2 > 7.5 || (it.kind !== 'elevator' && Math.abs(p.y - it.y) > 4.5)) return;

      if (it.kind === 'recycler') {
        const st = this.stations.get(`st_recycler_${it.poiId}`);
        if (st && p.ws) this.send(p.ws, { type: 'open_station', station: st });
        return;
      }

      if (it.kind === 'oneway_door') {
        this.sendToast(p, 'Аварийный выход заблокирован снаружи! Откройте рычагом изнутри шахты.', 'danger');
        return;
      }

      if (it.kind === 'oneway_switch') {
        const ic = it.insideCheck;
        if (ic) {
          const inRoom =
            Math.hypot(p.x - ic.x, p.z - ic.z) <= ic.radius && p.y >= ic.yMin && p.y <= ic.yMax;
          if (!inRoom) {
            this.sendToast(p, 'Рычаг доступен только изнутри шлюза шахты!', 'danger');
            return;
          }
        }
        const door = it.linkedDoorId ? this.interactables.get(it.linkedDoorId) : undefined;
        if (door) {
          door.isOpen = true;
          door.unlockUntil = Date.now() + 25_000;
          it.isOpen = true;
          this.broadcast({ type: 'interactable_update', interactable: door });
          this.broadcast({ type: 'interactable_update', interactable: it });
          this.broadcast({ type: 'combat_fx', kind: 'card_door', x: door.x, y: door.y, z: door.z });
          this.sendToast(p, 'Аварийный выход открыт изнутри на 25 сек!', 'success');
        }
        return;
      }

      if (it.kind === 'oil_rig_switch') {
        if (this.oilRigState.puzzlePowered) {
          this.sendToast(p, 'Питание Oil Rig уже подано на синий и красный шлюзы.', 'info');
          return;
        }
        this.oilRigState.puzzlePowered = true;
        it.isOpen = true;
        this.syncOilRigEvent();
        this.broadcast({ type: 'interactable_update', interactable: it });
        this.broadcast({ type: 'combat_fx', kind: 'card_door', x: it.x, y: it.y, z: it.z });
        this.sendToast(p, 'Питание Oil Rig включено! Синий и Красный считыватели активированы.', 'success');
        return;
      }

      if (it.kind === 'keycard_door') {
        if (
          (it.id === 'door_oil_rig_blue' || it.id === 'door_oil_rig_red') &&
          !this.oilRigState.puzzlePowered
        ) {
          this.sendToast(p, 'Считыватель обесточен! Сначала включите щиток питания в электрощитовой Палубы 1.', 'warn');
          return;
        }
        const reqCardId =
          it.cardTier === 'red' ? 'keycard_red' : it.cardTier === 'blue' ? 'keycard_blue' : 'keycard_green';
        if (it.isOpen) {
          this.sendToast(p, 'Шлюз уже открыт.', 'info');
          return;
        }
        if (this.countItem(p, reqCardId) <= 0) {
          this.sendToast(p, `Требуется ${ITEMS[reqCardId]?.name || reqCardId}!`, 'warn');
          return;
        }
        it.isOpen = true;
        it.unlockUntil = Date.now() + 60_000;
        this.broadcast({ type: 'interactable_update', interactable: it });
        this.broadcast({ type: 'combat_fx', kind: 'card_door', x: it.x, y: it.y, z: it.z });
        this.sendToast(p, `${ITEMS[reqCardId]?.name} принята! Дверь открыта на 60 сек.`, 'success');
        return;
      }

      if (it.kind === 'elevator' && it.floorHeights) {
        const curFloor = it.targetFloor ?? 0;
        const nextFloor =
          typeof msg.actionArg === 'number' && msg.actionArg >= 0 && msg.actionArg < it.floorHeights.length
            ? msg.actionArg
            : (curFloor + 1) % it.floorHeights.length;
        it.targetFloor = nextFloor;
        this.broadcast({ type: 'interactable_update', interactable: it });
        this.broadcast({ type: 'combat_fx', kind: 'elevator', x: it.x, y: it.y, z: it.z });
        const label = nextFloor === 0 ? 'Поверхность (16м)' : nextFloor === 1 ? 'Средний уровень (2м)' : 'Уровень Хранилища (-14м)';
        this.sendToast(p, `Лифт движется: ${label}`, 'info');
        return;
      }
    }

    if (msg.targetKind === 'station') {
      const st = this.stations.get(msg.targetId);
      if (st && Math.hypot(p.x - st.x, p.z - st.z) <= 7.5 && p.ws) {
        this.send(p.ws, { type: 'open_station', station: st });
      }
      return;
    }

    if (msg.targetKind === 'door' || msg.targetKind === 'structure') {
      const s = this.structures.get(msg.targetId);
      if (!s || Math.hypot(p.x - s.x, p.z - s.z) > 6.5) return;
      if (s.type === 'furnace' || s.type === 'refinery') {
        const st = this.stations.get(`st_${s.id}`) || this.createStationForStructure(s);
        if (p.ws) this.send(p.ws, { type: 'open_station', station: st });
        return;
      }
      if (s.type === 'door' || s.type === 'double_door' || s.type === 'hatch' || s.type === 'shutter') {
        if (s.hasCodeLock && s.isLocked && !this.isPlayerAuthorized(p, s)) {
          this.sendToast(p, 'Дверь заперта кодовым замком!', 'warn');
          return;
        }
        s.isOpen = !s.isOpen;
        this.syncStructureColliders(s);
        this.saveStructureToDb(s);
        this.broadcast({ type: 'structure_update', structure: this.publicStructure(s) });
      } else if (s.type === 'tool_cupboard') {
        if (s.hasCodeLock && s.isLocked && !this.isPlayerAuthorized(p, s)) {
          this.sendToast(p, 'Шкаф защищён кодовым замком!', 'warn');
          return;
        }
        if (!s.authorizedIds.includes(p.id)) {
          s.authorizedIds.push(p.id);
          this.saveStructureToDb(s);
          this.broadcast({ type: 'structure_update', structure: this.publicStructure(s) });
          this.sendToast(p, 'Вы авторизовались в Шкафу!', 'success');
        } else {
          this.sendToast(p, `Шкаф базы (${s.ownerName}): вы уже авторизованы.`, 'info');
        }
      }
    }
  }

  private handleUseInvItem(p: InternalPlayer, kind: 'inv' | 'hotbar' | 'equip', slot: number) {
    if (kind === 'equip') {
      const slotMeta = EQUIP_SLOTS[slot];
      if (!slotMeta) return;
      const eq = p.equipment[slotMeta.key];
      if (!eq) return;
      const freeInv = p.inventory.findIndex((s) => !s);
      if (freeInv < 0) {
        this.sendToast(p, 'Нет свободного места в инвентаре!', 'warn');
        return;
      }
      p.inventory[freeInv] = eq;
      p.equipment[slotMeta.key] = null;
      p.armorSlot = p.equipment.chest ?? null;
      p.dirtySave = true;
      this.sendToast(p, `Снято: ${ITEMS[eq.itemId]?.name || eq.itemId}`, 'info');
      return;
    }

    const arr = kind === 'hotbar' ? p.hotbar : p.inventory;
    const stack = arr[slot];
    if (!stack) return;
    const def = ITEMS[stack.itemId];
    if (!def) return;

    if (def.id === 'blueprint_fragment') {
      this.giveItem(p, 'scrap', def.scrapValue || 30);
      stack.qty -= 1;
      if (stack.qty <= 0) arr[slot] = null;
      p.dirtySave = true;
      this.sendToast(p, `Фрагмент чертежа расшифрован: +${def.scrapValue || 30} Скрапа!`, 'success');
      return;
    }

    if (def.category === 'medical' || def.category === 'consumable') {
      if (def.healAmount) p.hp = Math.min(p.maxHp, p.hp + def.healAmount);
      if (def.hungerRestore) p.hunger = Math.max(0, Math.min(100, p.hunger + def.hungerRestore));
      if (def.thirstRestore) p.thirst = Math.max(0, Math.min(100, p.thirst + def.thirstRestore));
      if (def.radReduce) p.rad = Math.max(0, p.rad - def.radReduce);
      stack.qty -= 1;
      if (stack.qty <= 0) arr[slot] = null;
      p.dirtySave = true;
      this.sendToast(p, `Использовано: ${def.name}`, 'success');
    } else if (def.category === 'armor') {
      const targetKey: EquipSlotKey = def.equipSlot || 'chest';
      const prev = p.equipment[targetKey] ?? null;
      p.equipment[targetKey] = stack;
      p.armorSlot = p.equipment.chest ?? null;
      arr[slot] = prev;
      p.dirtySave = true;
      this.sendToast(p, `Экипировано: ${def.name}`, 'success');
    }
  }

  private handleStationAction(p: InternalPlayer, msg: Extract<ClientMessage, { type: 'station_action' }>) {
    const st = this.stations.get(msg.stationId);
    if (!st || Math.hypot(p.x - st.x, p.z - st.z) > 7.5) return;

    if (msg.action === 'toggle') {
      st.isRunning = !st.isRunning;
      this.saveStation(st);
      if (p.ws) this.send(p.ws, { type: 'station_update', station: st });
      return;
    }

    if (msg.action === 'deposit' && msg.fromKind && typeof msg.fromSlot === 'number') {
      const srcArr = msg.fromKind === 'hotbar' ? p.hotbar : p.inventory;
      const src = srcArr[msg.fromSlot];
      if (!src) return;

      if (msg.kind === 'fuel') {
        if (st.kind === 'recycler') {
          this.sendToast(p, 'Переработчику не требуется топливо.', 'info');
          return;
        }
        if (src.itemId !== 'wood' && src.itemId !== 'coal' && src.itemId !== 'low_grade_fuel') {
          this.sendToast(p, 'Топливо: используйте Дерево, Уголь или Топливо.', 'warn');
          return;
        }
        if (!st.fuel) {
          st.fuel = src;
          srcArr[msg.fromSlot] = null;
        } else if (st.fuel.itemId === src.itemId) {
          const max = ITEMS[src.itemId]?.maxStack || 500;
          const add = Math.min(max - st.fuel.qty, src.qty);
          st.fuel.qty += add;
          src.qty -= add;
          if (src.qty <= 0) srcArr[msg.fromSlot] = null;
        } else {
          const tmp = st.fuel;
          st.fuel = src;
          srcArr[msg.fromSlot] = tmp;
        }
      } else {
        const idx = typeof msg.toSlot === 'number' && msg.toSlot >= 0 && msg.toSlot < 4 ? msg.toSlot : st.inputs.findIndex((x) => !x);
        if (idx < 0) return;
        const dst = st.inputs[idx];
        if (!dst) {
          st.inputs[idx] = src;
          srcArr[msg.fromSlot] = null;
        } else if (dst.itemId === src.itemId) {
          const max = ITEMS[src.itemId]?.maxStack || 500;
          const add = Math.min(max - dst.qty, src.qty);
          dst.qty += add;
          src.qty -= add;
          if (src.qty <= 0) srcArr[msg.fromSlot] = null;
        }
      }
      p.dirtySave = true;
      this.saveStation(st);
      if (p.ws) this.send(p.ws, { type: 'station_update', station: st });
      return;
    }

    if (msg.action === 'withdraw' && msg.kind) {
      let taken: ItemStack | null = null;
      if (msg.kind === 'fuel' && st.fuel) {
        taken = st.fuel;
        st.fuel = null;
      } else if (msg.kind === 'input' && typeof msg.slot === 'number' && st.inputs[msg.slot]) {
        taken = st.inputs[msg.slot];
        st.inputs[msg.slot] = null;
      } else if (msg.kind === 'output' && typeof msg.slot === 'number' && st.outputs[msg.slot]) {
        taken = st.outputs[msg.slot];
        st.outputs[msg.slot] = null;
      }
      if (taken) {
        this.giveItem(p, taken.itemId, taken.qty, taken.ammo);
        this.saveStation(st);
        if (p.ws) {
          this.send(p.ws, { type: 'sfx', kind: 'item_pickup' });
          this.send(p.ws, { type: 'station_update', station: st });
        }
      }
    }
  }

  private addStationOutput(st: ProcessingStationState, itemId: string, qty: number): boolean {
    const def = ITEMS[itemId];
    const max = def?.maxStack || 500;
    let rem = qty;
    for (let i = 0; i < st.outputs.length && rem > 0; i++) {
      const s = st.outputs[i];
      if (s && s.itemId === itemId && s.qty < max) {
        const add = Math.min(max - s.qty, rem);
        s.qty += add;
        rem -= add;
      }
    }
    for (let i = 0; i < st.outputs.length && rem > 0; i++) {
      if (!st.outputs[i]) {
        const add = Math.min(max, rem);
        st.outputs[i] = { itemId, qty: add };
        rem -= add;
      }
    }
    return rem === 0;
  }

  private stepStations(dt: number) {
    for (const st of this.stations.values()) {
      if (!st.isRunning) continue;

      const inputIdx = st.inputs.findIndex((s) => {
        if (!s) return false;
        return st.kind === 'recycler' ? true : Boolean(STATION_SMELT_MAP[s.itemId]);
      });

      const pushNearby = () => {
        for (const p of this.playersById.values()) {
          if (p.ws && p.ws.readyState === 1 && Math.hypot(p.x - st.x, p.z - st.z) <= 9) {
            this.send(p.ws, { type: 'station_update', station: st });
          }
        }
      };

      if (inputIdx < 0) {
        st.isRunning = false;
        st.progress = 0;
        this.saveStation(st);
        pushNearby();
        continue;
      }

      if (st.kind !== 'recycler' && (!st.fuel || st.fuel.qty <= 0)) {
        st.isRunning = false;
        st.progress = 0;
        this.saveStation(st);
        pushNearby();
        continue;
      }

      const rate = st.kind === 'refinery' ? 0.55 : st.kind === 'recycler' ? 0.45 : 0.35;
      st.progress = Math.min(1, st.progress + dt * rate);

      if (st.progress >= 1) {
        st.progress = 0;
        const inStack = st.inputs[inputIdx]!;

        if (st.kind === 'recycler') {
          const yields = RECYCLER_YIELDS[inStack.itemId] || RECYCLER_YIELDS.empty_fallback;
          inStack.qty -= 1;
          if (inStack.qty <= 0) st.inputs[inputIdx] = null;
          for (const y of yields) {
            this.addStationOutput(st, y.itemId, y.qty);
          }
        } else {
          const recipe = STATION_SMELT_MAP[inStack.itemId];
          if (recipe && st.fuel) {
            const batch = Math.min(inStack.qty, st.kind === 'refinery' ? 4 : 2);
            inStack.qty -= batch;
            if (inStack.qty <= 0) st.inputs[inputIdx] = null;
            for (const o of recipe.out) {
              this.addStationOutput(st, o.itemId, o.qty * batch);
            }
            if (st.fuel.itemId === 'wood') {
              this.addStationOutput(st, 'coal', 1);
            }
            st.fuel.qty -= 1;
            if (st.fuel.qty <= 0) st.fuel = null;
          }
        }
        this.saveStation(st);
      }
      pushNearby();
    }
  }

  private saveStation(st: ProcessingStationState) {
    this.db.stmts.UpsertStation.run(
      st.id,
      st.kind,
      st.label,
      st.x,
      st.y,
      st.z,
      st.rotY,
      st.structureId || null,
      st.fuel ? JSON.stringify(st.fuel) : null,
      JSON.stringify(st.inputs),
      JSON.stringify(st.outputs),
      st.isRunning ? 1 : 0,
      st.progress,
    );
  }

  private isPlayerAuthorized(p: InternalPlayer, s: InternalStructure): boolean {
    return s.ownerId === p.id || s.authorizedIds.includes(p.id) || Boolean(p.clanId && s.clanId === p.clanId);
  }

  private handleInvMove(p: InternalPlayer, msg: Extract<ClientMessage, { type: 'inv_move' }>) {
    if (msg.fromKind === msg.toKind && msg.fromSlot === msg.toSlot) {
      return;
    }

    const getEquipArray = (): (ItemStack | null)[] => EQUIP_SLOTS.map((s) => p.equipment[s.key] ?? null);
    let cachedEquipArr: (ItemStack | null)[] | null = null;

    const getList = (kind: 'inv' | 'hotbar' | 'armor' | 'equip' | 'container'): (ItemStack | null)[] | null => {
      if (kind === 'inv') return p.inventory;
      if (kind === 'hotbar') return p.hotbar;
      if (kind === 'armor') return [p.equipment.chest ?? p.armorSlot];
      if (kind === 'equip') {
        if (!cachedEquipArr) cachedEquipArr = getEquipArray();
        return cachedEquipArr;
      }
      if (kind === 'container' && msg.containerId) {
        const c = this.containers.get(msg.containerId);
        if (!c || Math.hypot(p.x - c.x, p.z - c.z) > 7.5) return null;
        if (c.lockedUntil && c.lockedUntil > Date.now()) return null;
        if (c.structureId) {
          const s = this.structures.get(c.structureId);
          if (s && s.hasCodeLock && s.isLocked && !this.isPlayerAuthorized(p, s)) return null;
        }
        return c.items;
      }
      return null;
    };

    const srcList = getList(msg.fromKind);
    const dstList = getList(msg.toKind);
    if (!srcList || !dstList) return;
    if (!isValidInt(msg.fromSlot, 0, srcList.length - 1)) return;
    if (!isValidInt(msg.toSlot, 0, dstList.length - 1)) return;

    const src = srcList[msg.fromSlot];
    if (!src || src.qty <= 0) return;
    const dst = dstList[msg.toSlot];
    const def = ITEMS[src.itemId];
    if (!def) return;

    if (msg.toKind === 'armor') {
      if (def.category !== 'armor' || (def.equipSlot && def.equipSlot !== 'chest')) {
        this.sendToast(p, 'В этот слот можно надеть только нагрудную броню.', 'warn');
        return;
      }
    }
    if (msg.toKind === 'equip') {
      const targetSlot = EQUIP_SLOTS[msg.toSlot];
      const expectedSlot = def.equipSlot || 'chest';
      if (!targetSlot || def.category !== 'armor' || expectedSlot !== targetSlot.key) {
        this.sendToast(p, `Предмет нельзя надеть в слот "${targetSlot?.label || ''}".`, 'warn');
        return;
      }
    }
    if (msg.fromKind === 'equip' && dst) {
      const originSlot = EQUIP_SLOTS[msg.fromSlot];
      const dstDef = ITEMS[dst.itemId];
      if (!dstDef || dstDef.category !== 'armor' || (dstDef.equipSlot || 'chest') !== originSlot?.key) {
        this.sendToast(p, 'Нельзя поменять местами несовместимую экипировку.', 'warn');
        return;
      }
    }

    if (msg.split && src.qty > 1 && !dst) {
      const half = Math.floor(src.qty / 2);
      src.qty -= half;
      dstList[msg.toSlot] = { ...src, qty: half };
    } else if (dst && dst.itemId === src.itemId && def.maxStack > 1) {
      const space = Math.max(0, def.maxStack - dst.qty);
      const move = Math.min(space, src.qty);
      if (move <= 0) return;
      dst.qty += move;
      src.qty -= move;
      if (src.qty <= 0) srcList[msg.fromSlot] = null;
    } else {
      dstList[msg.toSlot] = src;
      srcList[msg.fromSlot] = dst;
    }

    if (msg.fromKind === 'armor') p.equipment.chest = srcList[0];
    if (msg.toKind === 'armor') p.equipment.chest = dstList[0];
    if (cachedEquipArr) {
      EQUIP_SLOTS.forEach((s, i) => {
        p.equipment[s.key] = cachedEquipArr![i] ?? null;
      });
    }
    p.armorSlot = p.equipment.chest ?? null;
    p.dirtySave = true;

    if ((msg.fromKind === 'container' || msg.toKind === 'container') && msg.containerId) {
      const c = this.containers.get(msg.containerId);
      if (c) {
        const isWorldLoot =
          c.type === 'barrel' ||
          c.type === 'crate_wood' ||
          c.type === 'crate_military' ||
          c.type === 'crate_elite' ||
          c.type === 'crate_medical' ||
          c.type === 'crate_component' ||
          c.type === 'crate_secret';

        if (msg.fromKind === 'container' && msg.toKind !== 'container') {
          if (p.ws) this.send(p.ws, { type: 'sfx', kind: 'item_pickup' });
          if (c.type !== 'chest') {
            this.trackStat(p, 'itemsLooted', 1);
            this.awardXp(p, 5);
          }
        }

        const isEmpty = c.items.every((x) => !x);
        if (isWorldLoot && (isEmpty || (msg.fromKind === 'container' && c.respawnAt === 0))) {
          c.respawnAt = Date.now() + 180_000;
        }
        if (isEmpty && (c.type === 'loot_bag' || c.type === 'airdrop')) {
          this.containers.delete(c.id);
          this.broadcast({ type: 'container_remove', id: c.id });
          return;
        }
        this.db.stmts.UpsertContainer.run(c.id, c.type, c.x, c.y, c.z, c.rotY, JSON.stringify(c.items), c.structureId || null, c.respawnAt);
        if (p.ws) this.send(p.ws, { type: 'open_container', container: this.publicContainer(c) });
        this.broadcast({ type: 'container_update', container: this.publicContainer(c) });
      }
    }
  }

  private handleInvDrop(p: InternalPlayer, kind: 'inv' | 'hotbar' | 'armor' | 'equip', slot: number) {
    let dropped: ItemStack | null = null;
    if (kind === 'inv' && p.inventory[slot]) {
      dropped = p.inventory[slot];
      p.inventory[slot] = null;
    } else if (kind === 'hotbar' && p.hotbar[slot]) {
      dropped = p.hotbar[slot];
      p.hotbar[slot] = null;
    } else if (kind === 'armor' && (p.equipment.chest || p.armorSlot)) {
      dropped = p.equipment.chest ?? p.armorSlot;
      p.equipment.chest = null;
      p.armorSlot = null;
    } else if (kind === 'equip') {
      const slotMeta = EQUIP_SLOTS[slot];
      if (slotMeta && p.equipment[slotMeta.key]) {
        dropped = p.equipment[slotMeta.key] ?? null;
        p.equipment[slotMeta.key] = null;
        p.armorSlot = p.equipment.chest ?? null;
      }
    }
    if (!dropped) return;
    p.dirtySave = true;

    const bag: InternalContainer = {
      id: uid('drop'),
      type: 'loot_bag',
      x: p.x + Math.sin(p.yaw) * 1.3,
      y: getTerrainHeight(p.x + Math.sin(p.yaw) * 1.3, p.z + Math.cos(p.yaw) * 1.3),
      z: p.z + Math.cos(p.yaw) * 1.3,
      rotY: 0,
      items: [dropped, ...Array(11).fill(null)],
      respawnAt: Date.now() + 300_000,
    };
    this.containers.set(bag.id, bag);
    this.broadcast({ type: 'container_add', container: this.publicContainer(bag) });
  }

  private handleCraft(p: InternalPlayer, recipeId: string) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return;

    if (p.craftingQueue.length >= 5) {
      this.sendToast(p, 'Очередь крафта заполнена (максимум 5 предметов)!', 'warn');
      return;
    }

    if (!p.unlockedRecipes.includes(recipe.id)) {
      this.sendToast(p, 'Сначала изучите чертёж этого предмета (раздел Чертежи)!', 'warn');
      return;
    }

    const wb = this.getPlayerWorkbenchLevel(p);
    if (wb < recipe.workbenchLevel) {
      this.sendToast(p, `Требуется Верстак Ур.${recipe.workbenchLevel} поблизости (или Аванпост).`, 'warn');
      return;
    }

    for (const ing of recipe.ingredients) {
      if (this.countItem(p, ing.itemId) < ing.qty) {
        this.sendToast(p, `Недостаточно: ${ITEMS[ing.itemId]?.name} (${ing.qty})`, 'warn');
        return;
      }
    }
    for (const ing of recipe.ingredients) {
      this.consumeItem(p, ing.itemId, ing.qty);
    }

    const now = Date.now();
    const craftScale = Math.max(0.5, this.serverCfg.craftScale || 1);
    const durationMs = Math.max(500, Math.round((recipe.craftTime * 1000) / craftScale));
    const qItem: CraftingQueueItem = {
      id: uid('craft'),
      recipeId: recipe.id,
      outputItemId: recipe.outputItemId,
      outputQty: recipe.outputQty,
      startedAt: now,
      endsAt: now + durationMs,
    };
    p.craftingQueue.push(qItem);
    this.sendToast(p, `В очереди крафта: ${ITEMS[recipe.outputItemId]?.name} (${(durationMs / 1000).toFixed(1)}с)`, 'info');
  }

  private handleCancelCraft(p: InternalPlayer, queueId: string) {
    const idx = p.craftingQueue.findIndex((q) => q.id === queueId);
    if (idx < 0) return;
    const [removed] = p.craftingQueue.splice(idx, 1);
    const recipe = RECIPES.find((r) => r.id === removed.recipeId);
    if (recipe) {
      for (const ing of recipe.ingredients) {
        this.giveItem(p, ing.itemId, ing.qty);
      }
    }
    if (idx === 0 && p.craftingQueue.length > 0) {
      const now = Date.now();
      const dur = p.craftingQueue[0].endsAt - p.craftingQueue[0].startedAt;
      p.craftingQueue[0].startedAt = now;
      p.craftingQueue[0].endsAt = now + dur;
    }
    this.sendToast(p, 'Крафт отменён, ресурсы возвращены.', 'info');
  }

  private handleResearch(p: InternalPlayer, recipeId: string) {
    const recipe = RECIPES.find((r) => r.id === recipeId);
    if (!recipe || p.unlockedRecipes.includes(recipe.id)) return;
    const cost = recipe.blueprintCost || 50;

    // Require research table nearby or Safe Outpost
    const hasTable =
      isInSafeZone(p.x, p.z) ||
      Array.from(this.structures.values()).some((s) => s.type === 'research_table' && Math.hypot(p.x - s.x, p.z - s.z) < 7);
    if (!hasTable) {
      this.sendToast(p, 'Подойдите к Столу исследований (или в Аванпост)!', 'warn');
      return;
    }

    if (!this.consumeItem(p, 'scrap', cost)) {
      this.sendToast(p, `Нужно ${cost} Скрапа для изучения чертежа.`, 'warn');
      return;
    }
    p.unlockedRecipes.push(recipe.id);
    p.dirtySave = true;
    this.awardXp(p, 35);
    this.sendToast(p, `Чертёж изучен: ${ITEMS[recipe.outputItemId]?.name}!`, 'success');
  }

  private handleTrade(p: InternalPlayer, offerId: string) {
    if (!isInSafeZone(p.x, p.z)) {
      this.sendToast(p, 'Торговля доступна только в Аванпосте.', 'warn');
      return;
    }
    const offer = TRADER_OFFERS.find((o) => o.id === offerId);
    if (!offer) return;
    if (!this.consumeItem(p, offer.costItemId, offer.costQty)) {
      this.sendToast(p, `Недостаточно: ${ITEMS[offer.costItemId]?.name} (${offer.costQty})`, 'warn');
      return;
    }
    this.giveItem(p, offer.giveItemId, offer.giveQty);
    this.sendToast(p, `Обмен выполнен: получено ${offer.label}`, 'success');
  }

  private handleRespawn(p: InternalPlayer, bagId?: string) {
    if (p.alive) return;
    const now = Date.now();
    let spawn = getSpawnPoint(this.spawnCounter++);

    if (typeof bagId === 'string' && bagId.length > 0) {
      // Strictly validate ownership & cooldown of sleeping bag on server
      p.sleepingBags = this.getPlayerBags(p.id);
      const bag = p.sleepingBags.find((b) => b.id === bagId);
      if (!bag) {
        this.sendToast(p, 'Выбранный спальник не найден или уничтожен.', 'warn');
        return;
      }
      if (now < bag.cooldownUntil) {
        const rem = Math.ceil((bag.cooldownUntil - now) / 1000);
        this.sendToast(p, `Спальник перезаряжается: осталось ${rem} сек.`, 'warn');
        return;
      }
      const safeFloorY = this.getVehicleFloorHeight(bag.x, bag.y + 0.5, bag.z);
      spawn = { x: bag.x, y: Math.max(bag.y + 0.25, safeFloorY + 0.15), z: bag.z };
      this.db.stmts.UpsertBag.run(bag.id, p.id, bag.name, bag.x, bag.y, bag.z, now + 120_000);
      p.sleepingBags = this.getPlayerBags(p.id);
    }

    p.x = spawn.x;
    p.y = spawn.y;
    p.z = spawn.z;
    p.fallPeakY = spawn.y;
    p.lastMoveY = spawn.y;
    p.oxygen = 100;
    p.hp = 100;
    p.hunger = 85;
    p.thirst = 85;
    p.temp = 20;
    p.rad = 0;
    p.alive = true;
    p.bornAt = now;
    p.killedBy = null;
    p.hotbar[0] = { itemId: 'rock', qty: 1 };
    p.hotbar[1] = { itemId: 'bandage', qty: 1 };
    this.savePlayer(p);
  }

  private handleChat(p: InternalPlayer, channel: 'global' | 'team', rawText: string) {
    const text = rawText.trim().slice(0, 180);
    if (!text) return;

    const msg: ChatMessage = {
      id: uid('msg'),
      channel,
      senderId: p.id,
      senderName: p.name,
      clanTag: p.clanTag,
      text,
      timestamp: Date.now(),
    };

    if (channel === 'team') {
      if (!p.clanId) {
        this.sendToast(p, 'Вы не состоите в клане / команде.', 'warn');
        return;
      }
      for (const target of this.playersById.values()) {
        if (target.clanId === p.clanId && target.ws && target.ws.readyState === 1) {
          this.send(target.ws, { type: 'chat', message: msg });
        }
      }
    } else {
      this.broadcastChat(msg);
    }
  }

  private handleClanAction(p: InternalPlayer, msg: Extract<ClientMessage, { type: 'clan_action' }>) {
    if (msg.action === 'create') {
      if (p.clanId) return;
      const name = (msg.name || '').trim().slice(0, 20);
      const tag = (msg.tag || '').trim().toUpperCase().slice(0, 4);
      if (name.length < 2 || tag.length < 2) {
        this.sendToast(p, 'Укажите название (от 2 симв.) и тег клана (2-4 симв.).', 'warn');
        return;
      }
      const clanId = uid('clan');
      const clan: ClanInfo = {
        id: clanId,
        name,
        tag,
        leaderId: p.id,
        members: [{ id: p.id, name: p.name, online: true, level: p.level, kills: p.kills }],
      };
      this.clans.set(clanId, clan);
      p.clanId = clanId;
      p.clanTag = tag;
      this.db.stmts.UpsertClan.run(clanId, name, tag, p.id, JSON.stringify([p.id]));
      this.savePlayer(p);
      this.sendToast(p, `Клан [${tag}] ${name} создан!`, 'success');
    } else if (msg.action === 'invite') {
      if (!p.clanId || !msg.targetPlayerId) return;
      const clan = this.clans.get(p.clanId);
      const target = this.playersById.get(msg.targetPlayerId);
      if (!clan || !target) return;
      if (!target.pendingInvites.some((i) => i.clanId === clan.id)) {
        target.pendingInvites.push({ clanId: clan.id, clanName: clan.name, clanTag: clan.tag });
      }
      if (target.ws && target.ws.readyState === 1) {
        this.sendToast(target, `${p.name} приглашает вас в клан [${clan.tag}] ${clan.name}`, 'info');
        this.sendSocialData(target);
      }
    } else if (msg.action === 'join') {
      const invite = p.pendingInvites.find((i) => i.clanId === msg.targetPlayerId || i.clanId === msg.name);
      if (!invite) return;
      const clan = this.clans.get(invite.clanId);
      if (!clan) return;
      p.clanId = clan.id;
      p.clanTag = clan.tag;
      p.pendingInvites = p.pendingInvites.filter((i) => i.clanId !== clan.id);
      if (!clan.members.some((m) => m.id === p.id)) {
        clan.members.push({ id: p.id, name: p.name, online: true, level: p.level, kills: p.kills });
      }
      this.db.stmts.UpsertClan.run(clan.id, clan.name, clan.tag, clan.leaderId, JSON.stringify(clan.members.map((m) => m.id)));
      this.savePlayer(p);
      this.sendToast(p, `Вы вступили в клан [${clan.tag}] ${clan.name}!`, 'success');
    } else if (msg.action === 'kick') {
      if (!p.clanId || !msg.targetPlayerId || msg.targetPlayerId === p.id) return;
      const clan = this.clans.get(p.clanId);
      if (!clan || clan.leaderId !== p.id) {
        this.sendToast(p, 'Только лидер клана может исключать участников.', 'danger');
        return;
      }
      const hadMember = clan.members.some((m) => m.id === msg.targetPlayerId);
      if (!hadMember) return;
      clan.members = clan.members.filter((m) => m.id !== msg.targetPlayerId);
      this.db.stmts.UpsertClan.run(clan.id, clan.name, clan.tag, clan.leaderId, JSON.stringify(clan.members.map((m) => m.id)));
      const target = this.playersById.get(msg.targetPlayerId);
      if (target) {
        target.clanId = null;
        target.clanTag = null;
        this.savePlayer(target);
        if (target.ws && target.ws.readyState === 1) {
          this.sendToast(target, `Вы были исключены из клана [${clan.tag}] ${clan.name}.`, 'warn');
          this.sendSocialData(target);
        }
      }
      this.sendToast(p, 'Участник исключён из клана.', 'info');
    } else if (msg.action === 'leave') {
      if (!p.clanId) return;
      const clan = this.clans.get(p.clanId);
      if (clan) {
        clan.members = clan.members.filter((m) => m.id !== p.id);
        if (clan.members.length === 0) {
          this.clans.delete(clan.id);
          this.db.stmts.DeleteClan.run(clan.id);
        } else {
          if (clan.leaderId === p.id) clan.leaderId = clan.members[0].id;
          this.db.stmts.UpsertClan.run(clan.id, clan.name, clan.tag, clan.leaderId, JSON.stringify(clan.members.map((m) => m.id)));
        }
      }
      p.clanId = null;
      p.clanTag = null;
      this.savePlayer(p);
    }
    this.sendSocialData(p);
  }

  private sendSocialData(p: InternalPlayer) {
    if (!p.ws || p.ws.readyState !== 1) return;
    const dbPlayers = this.db.stmts.GetAllPlayers.all() as any[];
    const onlineIds = new Set(
      Array.from(this.playersById.values())
        .filter((pl) => pl.ws && pl.ws.readyState === 1)
        .map((pl) => pl.id),
    );

    const players = Array.from(this.playersById.values())
      .filter((pl) => pl.ws && pl.ws.readyState === 1)
      .map((pl) => ({ id: pl.id, name: pl.name, clanTag: pl.clanTag, online: true, level: pl.level }));

    const leaderboard: LeaderboardEntry[] = dbPlayers.slice(0, 20).map((r) => ({
      id: r.id,
      name: r.name,
      clanTag: r.clan_id ? this.clans.get(r.clan_id)?.tag || null : null,
      kills: r.kills,
      deaths: r.deaths,
      level: r.level || 1,
      online: onlineIds.has(r.id),
    }));

    const clan = p.clanId ? this.clans.get(p.clanId) || null : null;
    if (clan) {
      clan.members = clan.members.map((m) => {
        const live = this.playersById.get(m.id);
        return {
          id: m.id,
          name: live?.name || m.name,
          online: onlineIds.has(m.id),
          level: live?.level ?? m.level ?? 1,
          kills: live?.kills ?? m.kills ?? 0,
        };
      });
    }

    const logRows = this.db.stmts.GetBaseLogs.all(p.id) as any[];
    const baseLogs: BaseLogEntry[] = logRows.map((l) => ({
      id: l.id,
      message: l.message,
      createdAt: l.created_at,
    }));

    this.send(p.ws, {
      type: 'social_data',
      players,
      clan,
      invites: p.pendingInvites,
      leaderboard,
      baseLogs,
    });
  }

  private handleUnlockCrate(p: InternalPlayer, containerId: string) {
    const c = this.containers.get(containerId);
    if (!c || Math.hypot(p.x - c.x, p.z - c.z) > 7.5 || Math.abs(p.y - c.y) > 4.5) return;
    if (!c.lockedUntil || c.lockedUntil <= Date.now()) {
      if (p.ws) this.send(p.ws, { type: 'open_container', container: this.publicContainer(c) });
      return;
    }
    const ev = this.events.find(
      (e) => (e.type === 'locked_crate' || e.type === 'oil_rig') && e.containerId === c.id,
    );
    if (!ev) return;
    const now = Date.now();
    if (!ev.hackEndsAt) {
      ev.hackEndsAt = now + 45_000;
      ev.hackStartedBy = p.name;
      c.lockedUntil = ev.hackEndsAt;
      if (ev.type === 'oil_rig') {
        this.triggerOilRigAlarm(p.name, now);
      } else {
        this.broadcastToast(`${p.name} запустил взлом спецконтейнера (${getMapGridCoord(ev.x, ev.z)})! Открытие через 45 сек.`, 'warn');
      }
    } else {
      const rem = Math.max(1, Math.ceil((ev.hackEndsAt - now) / 1000));
      this.sendToast(p, `Взлом ящика: осталось ${rem} сек...`, 'info');
    }
  }

  private findSafeVehicleExitPos(v: InternalVehicle): { x: number; y: number; z: number } {
    const cos = Math.cos(v.rotY);
    const sin = Math.sin(v.rotY);
    const fwdX = -sin;
    const fwdZ = -cos;
    // Right side, left side, rear-right, rear-left, rear, closer sides
    const offsets: [number, number][] = [
      [cos * 2.15, -sin * 2.15],
      [-cos * 2.15, sin * 2.15],
      [cos * 1.9 - fwdX * 1.5, -sin * 1.9 - fwdZ * 1.5],
      [-cos * 1.9 - fwdX * 1.5, sin * 1.9 - fwdZ * 1.5],
      [-fwdX * 2.7, -fwdZ * 2.7],
      [cos * 1.55, -sin * 1.55],
      [-cos * 1.55, sin * 1.55],
    ];
    for (const [ox, oz] of offsets) {
      const cx = Math.max(-WORLD_HALF_SIZE + 12, Math.min(WORLD_HALF_SIZE - 12, v.x + ox));
      const cz = Math.max(-WORLD_HALF_SIZE + 12, Math.min(WORLD_HALF_SIZE - 12, v.z + oz));
      const cy = Math.max(WATER_LEVEL + 0.12, this.getVehicleFloorHeight(cx, v.y + 0.8, cz));
      if (!this.collidesAtPos(cx, cy, cz, 0.42, 1.6, v.id)) {
        return { x: cx, y: cy, z: cz };
      }
    }
    const fallbackY = Math.max(WATER_LEVEL + 0.15, this.getVehicleFloorHeight(v.x, v.y + 1.0, v.z));
    return {
      x: Math.max(-WORLD_HALF_SIZE + 12, Math.min(WORLD_HALF_SIZE - 12, v.x)),
      y: Math.max(fallbackY, v.y + 0.8),
      z: Math.max(-WORLD_HALF_SIZE + 12, Math.min(WORLD_HALF_SIZE - 12, v.z)),
    };
  }

  private ejectFromVehicle(p: InternalPlayer) {
    if (!p.ridingVehicleId) return;
    const v = this.vehicles.get(p.ridingVehicleId);
    if (v && v.driverId === p.id) {
      const cfg = VEHICLE_CONFIG[v.type];
      v.driverId = null;
      v.driverName = null;
      // Preserve vehicle velocity so it continues rolling smoothly by inertia
      v.speed = Math.max(-14, Math.min(cfg.boostSpeed, v.speed || 0));
      v.lastMoveAt = Date.now();
      v.dirtySave = true;
      const safeExit = this.findSafeVehicleExitPos(v);
      p.x = safeExit.x;
      p.y = safeExit.y;
      p.z = safeExit.z;
      p.fallPeakY = safeExit.y;
      p.lastMoveY = safeExit.y;
    }
    p.ridingVehicleId = null;
    p.dirtySave = true;
  }

  private handleVehicleAction(
    p: InternalPlayer,
    action: 'enter' | 'exit' | 'refuel' | 'repair',
    vehicleId: string,
    exitPose?: { x: number; y: number; z: number; rotY: number; speed: number },
  ) {
    const v = this.vehicles.get(vehicleId);
    if (!v || v.hp <= 0) return;

    if (action === 'enter') {
      if (p.ridingVehicleId) return;
      if (Math.hypot(p.x - v.x, p.z - v.z) > 6.5) return;
      if (v.driverId && v.driverId !== p.id) {
        this.sendToast(p, 'Транспорт уже занят другим игроком!', 'warn');
        return;
      }
      v.driverId = p.id;
      v.driverName = p.name;
      v.lastMoveAt = Date.now();
      p.ridingVehicleId = v.id;
      p.x = v.x;
      p.y = v.y + 0.6;
      p.z = v.z;
      this.trackStat(p, 'vehiclesDriven', 1);
      this.sendToast(p, `Вы сели в "${v.name}". [WASD] руль/газ, [F] заправка, [E] выход.`, 'info');
      return;
    }

    if (action === 'exit') {
      if (p.ridingVehicleId !== v.id) return;
      if (exitPose && v.driverId === p.id) {
        const cfg = VEHICLE_CONFIG[v.type];
        const distFromServer = Math.hypot(exitPose.x - v.x, exitPose.z - v.z);
        if (distFromServer <= cfg.boostSpeed * 1.15 + 9.0) {
          this.applyVehicleMove(v, p, exitPose.x, exitPose.z, exitPose.rotY, exitPose.speed, 0.25);
        }
      }
      this.ejectFromVehicle(p);
      return;
    }

    if (Math.hypot(p.x - v.x, p.z - v.z) > 7.5 && p.ridingVehicleId !== v.id) return;

    if (action === 'refuel') {
      if (v.fuel >= v.maxFuel) {
        this.sendToast(p, 'Бак уже полон.', 'info');
        return;
      }
      const avail = this.countItem(p, 'low_grade_fuel');
      if (avail <= 0) {
        this.sendToast(p, 'Нет Топлива (Low Grade Fuel) в инвентаре!', 'warn');
        return;
      }
      const add = Math.min(20, avail, Math.ceil(v.maxFuel - v.fuel));
      this.consumeItem(p, 'low_grade_fuel', add);
      v.fuel = Math.min(v.maxFuel, v.fuel + add);
      v.dirtySave = true;
      this.sendToast(p, `Заправлено +${add} топлива (${Math.round(v.fuel)}/${v.maxFuel}).`, 'success');
      return;
    }

    if (action === 'repair') {
      if (v.hp >= v.maxHp) return;
      const cfg = VEHICLE_CONFIG[v.type];
      if (!this.consumeItem(p, cfg.repairCostPer25Hp.itemId, cfg.repairCostPer25Hp.qty)) {
        this.sendToast(
          p,
          `Нужно ${cfg.repairCostPer25Hp.qty}x ${ITEMS[cfg.repairCostPer25Hp.itemId]?.name} для ремонта.`,
          'warn',
        );
        return;
      }
      v.hp = Math.min(v.maxHp, v.hp + 55);
      v.dirtySave = true;
      this.sendToast(p, `Транспорт отремонтирован (${Math.round(v.hp)}/${v.maxHp} HP).`, 'success');
    }
  }

  private applyVehicleMove(
    v: InternalVehicle,
    p: InternalPlayer,
    rawX: number,
    rawZ: number,
    rotY: number,
    speed: number,
    dt: number,
  ) {
    const cfg = VEHICLE_CONFIG[v.type];
    const effDt = Math.max(dt, 0.14);
    const maxStep = (cfg.boostSpeed + 12) * effDt + 4.5;
    const nx = Math.max(-WORLD_HALF_SIZE + 12, Math.min(WORLD_HALF_SIZE - 12, rawX));
    const nz = Math.max(-WORLD_HALF_SIZE + 12, Math.min(WORLD_HALF_SIZE - 12, rawZ));
    const stepDist = Math.hypot(nx - v.x, nz - v.z);
    if (stepDist > maxStep) return;

    if (v.type === 'boat') {
      const w = getWaterSurfaceAt(nx, nz);
      if (!w.hasWater || w.frozen) return;
      v.x = nx;
      v.z = nz;
      v.y = w.waterY;
    } else {
      const w = getWaterSurfaceAt(nx, nz);
      const onBridge = this.isPointOnBridgeDeck(nx, nz);
      if (w.hasWater && !w.frozen && w.depth > 0.85 && !onBridge) return;
      v.x = nx;
      v.z = nz;
      v.y = Math.max(WATER_LEVEL + 0.05, this.getVehicleFloorHeight(nx, v.y + 0.6, nz));
    }

    v.rotY = rotY;
    v.speed = Math.max(-14, Math.min(cfg.boostSpeed, speed));
    if (stepDist > 0.04) {
      v.fuel = Math.max(0, v.fuel - cfg.fuelPerSec * dt * (Math.abs(v.speed) / cfg.maxSpeed + 0.25));
      v.dirtySave = true;
    }

    p.x = v.x;
    p.y = v.y + 0.65;
    p.z = v.z;
    p.yaw = v.rotY;
    p.dirtySave = true;
  }

  private handleVehicleDrive(p: InternalPlayer, msg: Extract<ClientMessage, { type: 'vehicle_drive' }>) {
    if (p.ridingVehicleId !== msg.vehicleId) return;
    const v = this.vehicles.get(msg.vehicleId);
    if (!v || v.driverId !== p.id || v.hp <= 0) return;

    const now = Date.now();
    const dt = Math.max(0.02, Math.min(0.25, (now - (v.lastMoveAt || now - 66)) / 1000));
    v.lastMoveAt = now;

    if (v.fuel <= 0.05) {
      v.speed = 0;
      p.x = v.x;
      p.y = v.y + 0.6;
      p.z = v.z;
      return;
    }

    this.applyVehicleMove(v, p, msg.x, msg.z, msg.rotY, msg.speed, dt);
  }

  private awardXp(p: InternalPlayer, amount: number) {
    if (amount <= 0) return;
    p.xp += amount;
    let leveledUp = false;
    while (p.xp >= p.xpNext) {
      p.xp -= p.xpNext;
      p.level += 1;
      p.xpNext = xpForNextLevel(p.level);
      leveledUp = true;
    }
    p.dirtySave = true;
    if (leveledUp) {
      this.sendToast(p, `Новый уровень выжившего: Ур.${p.level}!`, 'success');
    }
  }

  private trackStat(p: InternalPlayer, key: keyof PlayerStats, delta: number) {
    if (delta <= 0) return;
    p.stats[key] = (p.stats[key] || 0) + delta;
    p.dirtySave = true;
    this.checkAchievements(p);
  }

  private checkAchievements(p: InternalPlayer) {
    for (const ach of ACHIEVEMENTS) {
      if (p.achievements.includes(ach.id)) continue;
      if ((p.stats[ach.statKey] || 0) >= ach.target) {
        p.achievements.push(ach.id);
        this.sendToast(p, `Достижение открыто: "${ach.title}" (+${ach.xpReward} XP)!`, 'success');
        this.awardXp(p, ach.xpReward);
      }
    }
  }

  private initOilRigEvent() {
    this.events.push({
      id: 'ev_oil_rig',
      type: 'oil_rig',
      title: 'Нефтяная вышка (Oil Rig)',
      x: OIL_RIG_POS.x,
      y: OIL_RIG_POS.deck3Y,
      z: OIL_RIG_POS.z,
      active: false,
      expiresAt: Number.MAX_SAFE_INTEGER,
      containerId: 'oil_rig_heavy_crate',
      oilRig: { ...this.oilRigState },
    });
  }

  private syncOilRigEvent() {
    const ev = this.events.find((e) => e.id === 'ev_oil_rig');
    if (!ev) return;
    ev.active = this.oilRigState.alarmActive || this.oilRigState.heliPhase !== 'idle';
    ev.title =
      this.oilRigState.heliPhase === 'incoming'
        ? `Oil Rig: Подлёт вертолёта (${this.oilRigState.heliEtaSec ?? 0}с)`
        : this.oilRigState.heliPhase === 'landing'
          ? 'Oil Rig: Десант Heavy Scientists!'
          : this.oilRigState.alarmActive
            ? 'Oil Rig: ТРЕВОГА КОМПЛЕКСА'
            : 'Нефтяная вышка (Oil Rig)';
    ev.oilRig = { ...this.oilRigState };
  }

  private triggerOilRigAlarm(initiatorName: string, now: number) {
    this.oilRigState.alarmActive = true;
    this.oilRigState.alarmEndsAt = now + 95_000;
    this.oilRigState.stealthBroken = true;

    for (const npc of this.npcs.values()) {
      if (npc.alive && Math.hypot(npc.x - OIL_RIG_POS.x, npc.z - OIL_RIG_POS.z) <= OIL_RIG_POS.radius + 10) {
        npc.alertedUntil = now + 45_000;
        npc.alertX = OIL_RIG_POS.x;
        npc.alertZ = OIL_RIG_POS.z;
      }
    }

    if (this.oilRigState.heliPhase === 'idle' && !this.oilRigState.heavyDeployed) {
      this.oilRigState.heliPhase = 'incoming';
      this.oilRigHeliPhaseStartedAt = now;
      this.oilRigState.heliX = OIL_RIG_POS.x + 520;
      this.oilRigState.heliY = 70;
      this.oilRigState.heliZ = OIL_RIG_POS.z - 280;
      this.oilRigState.heliYaw = Math.atan2(
        OIL_RIG_POS.heliPadX - this.oilRigState.heliX,
        OIL_RIG_POS.heliPadZ - this.oilRigState.heliZ,
      );
      this.oilRigState.heliEtaSec = 18;
      this.broadcastToast(
        `ТРЕВОГА OIL RIG (${getMapGridCoord(OIL_RIG_POS.x, OIL_RIG_POS.z)})! ${initiatorName} вызвал подкрепление Heavy Scientists!`,
        'danger',
      );
    } else {
      this.broadcastToast(`Сработала сирена на Oil Rig (${getMapGridCoord(OIL_RIG_POS.x, OIL_RIG_POS.z)})!`, 'warn');
    }

    this.broadcast({
      type: 'combat_fx',
      kind: 'oil_rig_alarm',
      x: OIL_RIG_POS.x,
      y: OIL_RIG_POS.deck3Y,
      z: OIL_RIG_POS.z,
    });
    this.syncOilRigEvent();
  }

  private deployOilRigHeavySquad(now: number) {
    if (this.oilRigState.heavyDeployed) return;
    this.oilRigState.heavyDeployed = true;
    const spots: [number, number][] = [
      [OIL_RIG_POS.heliPadX - 4, OIL_RIG_POS.heliPadZ + 4],
      [OIL_RIG_POS.heliPadX + 4, OIL_RIG_POS.heliPadZ - 4],
      [OIL_RIG_POS.x + 4, OIL_RIG_POS.z - 6],
    ];
    spots.forEach(([nx, nz], idx) => {
      const id = `npc_oil_heavy_drop_${idx}_${now}`;
      this.npcs.set(id, {
        id,
        type: 'heavy_scientist',
        name: `Десант Heavy Scientist #${idx + 1}`,
        x: nx,
        y: OIL_RIG_POS.deck3Y,
        z: nz,
        yaw: Math.random() * Math.PI * 2,
        hp: 290,
        maxHp: 290,
        state: 'patrol',
        alive: true,
        homeX: OIL_RIG_POS.x,
        homeZ: OIL_RIG_POS.z,
        fixedY: idx < 2 ? OIL_RIG_POS.heliY : OIL_RIG_POS.deck3Y,
        patrolRadius: 9,
        patrolAngle: idx * 2.1,
        respawnAt: 0,
        lastAttackAt: 0,
        targetPlayerId: null,
        alertedUntil: now + 60_000,
        eventId: 'ev_oil_rig_reinforce',
      });
    });

    const bonusId = `oil_rig_drop_elite_${now}`;
    const bonusCrate: InternalContainer = {
      id: bonusId,
      type: 'crate_elite',
      x: OIL_RIG_POS.heliPadX,
      y: OIL_RIG_POS.heliY,
      z: OIL_RIG_POS.heliPadZ,
      rotY: 0,
      items: this.rollLootForContainer('crate_elite'),
      respawnAt: 0,
    };
    this.containers.set(bonusId, bonusCrate);
    this.broadcast({ type: 'container_add', container: this.publicContainer(bonusCrate) });
    this.broadcastToast('Вертолёт высадил отряд Heavy Scientists на вертолётной площадке Oil Rig!', 'danger');
  }

  private resetOilRigCycle(now: number) {
    this.oilRigState = {
      alarmActive: false,
      alarmEndsAt: 0,
      puzzlePowered: false,
      stealthBroken: false,
      heliPhase: 'idle',
      heliX: OIL_RIG_POS.x + 540,
      heliY: 68,
      heliZ: OIL_RIG_POS.z - 260,
      heliYaw: 0,
      heliEtaSec: 0,
      heavyDeployed: false,
    };
    const sw = this.interactables.get('oil_rig_fuse_switch');
    if (sw) {
      sw.isOpen = false;
      this.broadcast({ type: 'interactable_update', interactable: sw });
    }
    const crate = this.containers.get('oil_rig_heavy_crate');
    if (crate) {
      crate.items = this.rollLootForContainer('crate_elite');
      crate.lockedUntil = now + 86_400_000;
      crate.respawnAt = 0;
      this.broadcast({ type: 'container_update', container: this.publicContainer(crate) });
    }
    for (const [id, npc] of this.npcs.entries()) {
      if (npc.eventId === 'ev_oil_rig_reinforce') this.npcs.delete(id);
    }
    const ev = this.events.find((e) => e.id === 'ev_oil_rig');
    if (ev) ev.hackEndsAt = undefined;
    this.syncOilRigEvent();
  }

  private stepOilRig(now: number) {
    if (this.oilRigState.alarmActive && this.oilRigState.alarmEndsAt && now >= this.oilRigState.alarmEndsAt) {
      this.oilRigState.alarmActive = false;
      this.oilRigState.alarmEndsAt = 0;
    }

    const startX = OIL_RIG_POS.x + 520;
    const startZ = OIL_RIG_POS.z - 280;
    const padX = OIL_RIG_POS.heliPadX;
    const padY = OIL_RIG_POS.heliY + 2.4;
    const padZ = OIL_RIG_POS.heliPadZ;

    if (this.oilRigState.heliPhase === 'incoming') {
      const t = Math.min(1, (now - this.oilRigHeliPhaseStartedAt) / 18_000);
      const ease = 1 - Math.pow(1 - t, 2);
      this.oilRigState.heliX = startX + (padX - startX) * ease;
      this.oilRigState.heliZ = startZ + (padZ - startZ) * ease;
      this.oilRigState.heliY = 70 + (padY - 70) * ease;
      this.oilRigState.heliYaw = Math.atan2(padX - startX, padZ - startZ);
      this.oilRigState.heliEtaSec = Math.max(0, Math.ceil((1 - t) * 18));
      if (t >= 1) {
        this.oilRigState.heliPhase = 'landing';
        this.oilRigHeliPhaseStartedAt = now;
        this.deployOilRigHeavySquad(now);
      }
    } else if (this.oilRigState.heliPhase === 'landing') {
      this.oilRigState.heliX = padX;
      this.oilRigState.heliY = padY + Math.sin(now * 0.004) * 0.18;
      this.oilRigState.heliZ = padZ;
      this.oilRigState.heliEtaSec = 0;
      if (now - this.oilRigHeliPhaseStartedAt >= 9_000) {
        this.oilRigState.heliPhase = 'departing';
        this.oilRigHeliPhaseStartedAt = now;
      }
    } else if (this.oilRigState.heliPhase === 'departing') {
      const t = Math.min(1, (now - this.oilRigHeliPhaseStartedAt) / 14_000);
      const outX = OIL_RIG_POS.x - 560;
      const outZ = OIL_RIG_POS.z - 420;
      this.oilRigState.heliX = padX + (outX - padX) * (t * t);
      this.oilRigState.heliZ = padZ + (outZ - padZ) * (t * t);
      this.oilRigState.heliY = padY + t * 56;
      this.oilRigState.heliYaw = Math.atan2(outX - padX, outZ - padZ);
      if (t >= 1) {
        this.oilRigState.heliPhase = 'idle';
      }
    }

    this.syncOilRigEvent();
  }

  private hasAdminConfigured(): boolean {
    if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) return true;
    const row = this.db.stmts.GetWorldMeta.get('admin_pass_hash') as { value: string } | undefined;
    return Boolean(row && row.value);
  }

  private verifyAdminPasscode(rawPass: string): boolean {
    const clean = rawPass.trim();
    if (!clean) return false;
    const envPass = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPass.length > 0) {
      const a = crypto.createHash('sha256').update(clean).digest();
      const b = crypto.createHash('sha256').update(envPass).digest();
      return crypto.timingSafeEqual(a, b);
    }
    const row = this.db.stmts.GetWorldMeta.get('admin_pass_hash') as { value: string } | undefined;
    if (!row || !row.value.includes(':')) return false;
    const [saltHex, hashHex] = row.value.split(':');
    if (!saltHex || !hashHex) return false;
    const expected = Buffer.from(hashHex, 'hex');
    const derived = crypto.scryptSync(clean, saltHex, expected.length);
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  private writeServerLog(p: InternalPlayer, command: string, result: string) {
    try {
      this.db.stmts.InsertServerLog.run(uid('slog'), p.id, p.name, command.slice(0, 120), result.slice(0, 220), Date.now());
    } catch {
      // ignore log errors
    }
  }

  public findPlayerToken(query: string): { token: string; name: string; id: string } | null {
    const q = query.trim().toLowerCase();
    for (const pl of this.playersById.values()) {
      if (pl.id.toLowerCase() === q || pl.name.toLowerCase() === q) {
        return { token: pl.token, name: pl.name, id: pl.id };
      }
    }
    return null;
  }

  public notifySkinCreatorUpdated(token: string, enabled: boolean): void {
    const pl = this.playersByToken.get(token);
    if (!pl) return;
    if (pl.ws && pl.ws.readyState === 1) {
      this.sendToast(
        pl,
        enabled
          ? 'Сервер выдал вам права на создание скинов в Мастерской!'
          : 'Права на создание скинов в Мастерской отозваны.',
        enabled ? 'success' : 'warn',
      );
      this.send(pl.ws, {
        type: 'workshop_data',
        skins: listWorkshopSkins(pl.token),
        canCreateSkins: enabled,
      });
    }
  }

  private handleConsoleCommand(p: InternalPlayer, rawInput: string) {
    if (!p.ws) return;
    const clean = rawInput.trim().slice(0, 180);
    if (!clean) return;
    const parts = clean.split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);
    const reply = (lines: { text: string; tone?: 'info' | 'ok' | 'warn' | 'error' | 'admin' }[]) => {
      if (p.ws) this.send(p.ws, { type: 'console_output', lines, isAdmin: p.isAdmin });
    };

    if (cmd === 'admin.claim') {
      if (this.hasAdminConfigured()) {
        this.writeServerLog(p, 'admin.claim', 'DENIED: already configured');
        reply([{ text: 'Пароль администратора уже задан на сервере. Используйте: admin.login <пароль>', tone: 'error' }]);
        return;
      }
      const pass = args[0] || '';
      if (pass.length < 6) {
        reply([{ text: 'Ошибка: задайте пароль длиной не менее 6 символов (admin.claim <пароль>).', tone: 'warn' }]);
        return;
      }
      const saltHex = crypto.randomBytes(16).toString('hex');
      const derivedHex = crypto.scryptSync(pass, saltHex, 32).toString('hex');
      this.db.stmts.SetWorldMeta.run('admin_pass_hash', `${saltHex}:${derivedHex}`);
      p.isAdmin = true;
      this.writeServerLog(p, 'admin.claim', 'SUCCESS: initial admin claimed');
      reply([{ text: 'Права администратора инициализированы и выданы текущей сессии.', tone: 'admin' }]);
      return;
    }

    if (cmd === 'admin.login') {
      const now = Date.now();
      if (now < p.adminLockedUntil) {
        const waitSec = Math.ceil((p.adminLockedUntil - now) / 1000);
        reply([{ text: `Слишком много неудачных попыток. Повторите через ${waitSec}с.`, tone: 'error' }]);
        return;
      }
      if (!this.hasAdminConfigured()) {
        reply([{ text: 'На сервере ещё не задан админ-пароль. Выполните: admin.claim <новый_пароль>', tone: 'warn' }]);
        return;
      }
      const pass = args[0] || '';
      if (this.verifyAdminPasscode(pass)) {
        p.isAdmin = true;
        p.adminFailCount = 0;
        p.adminLockedUntil = 0;
        this.writeServerLog(p, 'admin.login', 'SUCCESS');
        reply([{ text: 'Авторизация администратора успешна. Введите help для списка admin-команд.', tone: 'admin' }]);
      } else {
        p.adminFailCount += 1;
        if (p.adminFailCount >= 5) {
          p.adminLockedUntil = now + 30_000;
          p.adminFailCount = 0;
        }
        this.writeServerLog(p, 'admin.login', 'FAILED');
        reply([{ text: 'Неверный пароль администратора.', tone: 'error' }]);
      }
      return;
    }

    if (cmd === 'admin.logout') {
      p.isAdmin = false;
      this.writeServerLog(p, 'admin.logout', 'SUCCESS');
      reply([{ text: 'Вы вышли из режима администратора.', tone: 'info' }]);
      return;
    }

    if (cmd.startsWith('admin.')) {
      if (!p.isAdmin) {
        this.writeServerLog(p, cmd, 'DENIED: not authorized');
        reply([{ text: `Доступ запрещён для "${cmd}". Сначала выполните admin.login <пароль> (или admin.claim <пароль>).`, tone: 'error' }]);
        return;
      }

      if (cmd === 'admin.grant_skin_creator' || cmd === 'admin.revoke_skin_creator') {
        const targetQuery = args.join(' ').trim() || p.name;
        const enable = cmd === 'admin.grant_skin_creator';
        const res = this.clusterHooks.grantCreatorAcrossCluster(targetQuery, enable, p.name);
        if (!res.ok) {
          this.writeServerLog(p, clean, `FAILED: ${res.error}`);
          reply([{ text: res.error || 'Не удалось обновить права создателя.', tone: 'error' }]);
          return;
        }
        this.writeServerLog(p, clean, `${enable ? 'GRANTED' : 'REVOKED'} ${res.matchedName}`);
        reply([
          {
            text: enable
              ? `Игроку "${res.matchedName}" выданы права создателя скинов в Мастерской.`
              : `У игрока "${res.matchedName}" отозваны права создателя скинов.`,
            tone: 'ok',
          },
        ]);
        return;
      }

      if (cmd === 'admin.players') {
        const rows = this.db.stmts.GetAllPlayers.all() as any[];
        const onlineMap = new Map(
          Array.from(this.playersById.values())
            .filter((pl) => pl.ws && pl.ws.readyState === 1)
            .map((pl) => [pl.id, pl]),
        );
        const lines: { text: string; tone?: 'info' | 'ok' | 'warn' | 'error' | 'admin' }[] = [
          { text: `Игроки (онлайн: ${onlineMap.size} / всего в БД: ${rows.length}):`, tone: 'admin' },
        ];
        rows.slice(0, 25).forEach((r) => {
          const live = onlineMap.get(r.id);
          const grid = live ? getMapGridCoord(live.x, live.z) : getMapGridCoord(r.x || 0, r.z || 0);
          lines.push({
            text: `${live ? '[ON ]' : '[OFF]'} ${r.name} (${r.id}) · Lvl ${r.level || 1} · HP ${Math.round(live ? live.hp : r.hp || 0)} · ${grid} · K:${r.kills}/D:${r.deaths}`,
            tone: live ? 'ok' : 'info',
          });
        });
        this.writeServerLog(p, cmd, `listed ${rows.length} players`);
        reply(lines);
        return;
      }

      if (cmd === 'admin.server') {
        const upSec = Math.floor((Date.now() - this.startedAt) / 1000);
        const st = this.getStats();
        const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
        const activeEvs = this.events.filter((e) => e.active).length;
        this.writeServerLog(p, cmd, 'inspected server stats');
        reply([
          { text: `=== ${this.serverCfg.name} (uptime ${upSec}s, RSS ${memMb} MB) ===`, tone: 'admin' },
          { text: `Онлайн: ${st.online} | Постройки: ${st.structures} | Ресурсы: ${st.nodes} | NPC: ${st.npcs} | Транспорт: ${st.vehicles}`, tone: 'info' },
          { text: `Рейты: gather=${this.serverCfg.gatherScale}x | craft=${this.serverCfg.craftScale}x`, tone: 'info' },
          { text: `Время суток: ${(this.timeOfDay * 24).toFixed(2)}ч | Погода: ${this.weather.type} | Активных событий: ${activeEvs}`, tone: 'info' },
          {
            text: `Config -> daySpeed=${this.worldConfig.daySpeed} | radScale=${this.worldConfig.radScale} | pvp=${this.worldConfig.pvpEnabled} | lootRespawnMult=${this.worldConfig.lootRespawnMult}`,
            tone: 'info',
          },
          {
            text: `Oil Rig -> alarm=${this.oilRigState.alarmActive} | powered=${this.oilRigState.puzzlePowered} | heli=${this.oilRigState.heliPhase} | heavy=${this.oilRigState.heavyDeployed}`,
            tone: 'ok',
          },
        ]);
        return;
      }

      if (cmd === 'admin.time') {
        const arg = (args[0] || '').toLowerCase();
        const presets: Record<string, number> = {
          dawn: 6 / 24,
          morning: 8 / 24,
          day: 12 / 24,
          noon: 12 / 24,
          dusk: 19 / 24,
          night: 23 / 24,
          midnight: 0,
        };
        let nextTod: number | null = null;
        if (arg in presets) nextTod = presets[arg];
        else if (arg !== '') {
          const hrs = Number(arg);
          if (Number.isFinite(hrs)) nextTod = ((hrs % 24) + 24) % 24 / 24;
        }
        if (nextTod === null) {
          reply([{ text: `Текущее время: ${(this.timeOfDay * 24).toFixed(2)}ч. Использование: admin.time <0..24 | day | night | dawn | dusk>`, tone: 'warn' }]);
          return;
        }
        this.timeOfDay = nextTod;
        this.db.stmts.SetWorldMeta.run('timeOfDay', String(this.timeOfDay));
        this.writeServerLog(p, clean, `time=${(this.timeOfDay * 24).toFixed(2)}`);
        reply([{ text: `Время суток установлено на ${(this.timeOfDay * 24).toFixed(2)}ч.`, tone: 'ok' }]);
        return;
      }

      if (cmd === 'admin.weather') {
        const arg = (args[0] || '').toLowerCase() as WeatherType;
        const map: Record<WeatherType, { intensity: number; wind: number; fog: number }> = {
          clear: { intensity: 0, wind: 0.22, fog: 1.0 },
          cloudy: { intensity: 0.45, wind: 0.36, fog: 1.15 },
          windy: { intensity: 0.65, wind: 0.85, fog: 1.05 },
          rain: { intensity: 0.68, wind: 0.48, fog: 1.45 },
          heavy_rain: { intensity: 0.92, wind: 0.68, fog: 1.75 },
          fog: { intensity: 0.78, wind: 0.18, fog: 2.35 },
          storm: { intensity: 1.0, wind: 0.92, fog: 1.85 },
          snow: { intensity: 0.82, wind: 0.55, fog: 1.65 },
        };
        if (!(arg in map)) {
          reply([{ text: `Доступная погода: ${Object.keys(map).join(', ')}`, tone: 'warn' }]);
          return;
        }
        const cfg = map[arg];
        this.weather = {
          type: arg,
          intensity: cfg.intensity,
          windStrength: cfg.wind,
          windAngle: this.weather.windAngle,
          fogDensity: cfg.fog,
        };
        this.nextWeatherChangeAt = Date.now() + 180_000;
        this.writeServerLog(p, clean, `weather=${arg}`);
        reply([{ text: `Погода изменена на "${arg}".`, tone: 'ok' }]);
        return;
      }

      if (cmd === 'admin.respawn_resources') {
        let nodesRestored = 0;
        let cratesRestored = 0;
        for (const node of this.nodes.values()) {
          if (!node.alive || node.hp < node.maxHp) {
            node.alive = true;
            node.hp = node.maxHp;
            node.respawnAt = 0;
            node.weakspotActive = false;
            this.broadcast({ type: 'node_update', node: this.publicNode(node) });
            nodesRestored++;
          }
        }
        for (const c of this.containers.values()) {
          if (!c.structureId && c.type !== 'loot_bag' && c.type !== 'airdrop') {
            c.items = this.rollLootForContainer(c.type);
            c.respawnAt = 0;
            this.db.stmts.UpsertContainer.run(c.id, c.type, c.x, c.y, c.z, c.rotY, JSON.stringify(c.items), null, 0);
            this.broadcast({ type: 'container_update', container: this.publicContainer(c) });
            cratesRestored++;
          }
        }
        this.writeServerLog(p, cmd, `nodes=${nodesRestored}, crates=${cratesRestored}`);
        reply([{ text: `Ресурсы обновлены: узлов ${nodesRestored}, ящиков/бочек ${cratesRestored}.`, tone: 'ok' }]);
        return;
      }

      if (cmd === 'admin.restart_events') {
        const target = (args[0] || '').toLowerCase();
        const now = Date.now();
        if (target === 'oil_rig') {
          this.resetOilRigCycle(now);
          this.triggerOilRigAlarm(`${p.name} [ADMIN]`, now);
          this.writeServerLog(p, clean, 'restarted oil_rig event');
          reply([{ text: 'Цикл Oil Rig сброшен и запущена тревога с подлётом вертолёта.', tone: 'ok' }]);
          return;
        }
        if (target === 'airdrop') {
          this.triggerAirdrop(now);
        } else if (target === 'locked_crate') {
          this.triggerLockedCrateEvent(now);
        } else if (target === 'patrol_convoy') {
          this.triggerPatrolConvoyEvent(now);
        } else if (target === 'boss') {
          this.triggerBossSurgeEvent(now);
        } else {
          this.resetOilRigCycle(now);
          this.triggerAirdrop(now);
          this.triggerOilRigAlarm(`${p.name} [ADMIN]`, now);
        }
        this.writeServerLog(p, clean, `events restarted (${target || 'default'})`);
        reply([{ text: `Мировые события перезапущены (${target || 'oil_rig + airdrop'}).`, tone: 'ok' }]);
        return;
      }

      if (cmd === 'admin.world') {
        const key = (args[0] || '').toLowerCase();
        const rawVal = args[1];
        if (!key || rawVal === undefined) {
          reply([
            {
              text: `worldConfig: daySpeed=${this.worldConfig.daySpeed}, radScale=${this.worldConfig.radScale}, pvp=${this.worldConfig.pvpEnabled}, lootRespawnMult=${this.worldConfig.lootRespawnMult}`,
              tone: 'info',
            },
            { text: 'Использование: admin.world <daySpeed|radScale|pvp|lootRespawnMult> <значение>', tone: 'warn' },
          ]);
          return;
        }
        if (key === 'dayspeed') {
          const v = Number(rawVal);
          if (!Number.isFinite(v) || v < 0.1 || v > 20) {
            reply([{ text: 'daySpeed должен быть от 0.1 до 20.', tone: 'error' }]);
            return;
          }
          this.worldConfig.daySpeed = v;
        } else if (key === 'radscale') {
          const v = Number(rawVal);
          if (!Number.isFinite(v) || v < 0 || v > 10) {
            reply([{ text: 'radScale должен быть от 0 до 10.', tone: 'error' }]);
            return;
          }
          this.worldConfig.radScale = v;
        } else if (key === 'pvp') {
          this.worldConfig.pvpEnabled = rawVal === 'true' || rawVal === '1' || rawVal === 'on';
        } else if (key === 'lootrespawnmult') {
          const v = Number(rawVal);
          if (!Number.isFinite(v) || v < 0.1 || v > 10) {
            reply([{ text: 'lootRespawnMult должен быть от 0.1 до 10.', tone: 'error' }]);
            return;
          }
          this.worldConfig.lootRespawnMult = v;
        } else {
          reply([{ text: `Неизвестный параметр "${key}". Доступны: daySpeed, radScale, pvp, lootRespawnMult`, tone: 'error' }]);
          return;
        }
        this.db.stmts.SetWorldMeta.run('worldConfig', JSON.stringify(this.worldConfig));
        this.writeServerLog(p, clean, JSON.stringify(this.worldConfig));
        reply([{ text: `Параметр мира обновлён: ${key}=${rawVal}`, tone: 'ok' }]);
        return;
      }

      if (cmd === 'admin.logs') {
        const limit = Math.max(1, Math.min(40, Number(args[0]) || 15));
        const rows = this.db.stmts.GetServerLogs.all(limit) as any[];
        if (rows.length === 0) {
          reply([{ text: 'Журнал серверных команд пока пуст.', tone: 'info' }]);
          return;
        }
        const lines = rows.map((r) => ({
          text: `[${new Date(r.created_at).toLocaleTimeString('ru-RU')}] ${r.actor_name}: ${r.command} -> ${r.result}`,
          tone: 'info' as const,
        }));
        reply([{ text: `=== SERVER LOGS (последние ${rows.length}) ===`, tone: 'admin' }, ...lines]);
        return;
      }

      reply([{ text: `Неизвестная admin-команда: ${cmd}`, tone: 'error' }]);
      return;
    }

    reply([{ text: `Неизвестная серверная команда: ${cmd}`, tone: 'warn' }]);
  }

  private broadcastSnapshots() {
    const activePlayers = Array.from(this.playersById.values()).filter((p) => p.ws && p.ws.readyState === 1);
    const remoteList: RemotePlayerState[] = activePlayers.map((p) => ({
      id: p.id,
      name: p.name,
      characterId: p.characterId,
      hairStyle: p.hairStyle || DEFAULT_HAIR_STYLE,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      pitch: p.pitch,
      headYawOffset: p.headYawOffset,
      crouching: p.crouching,
      swimming: p.swimming,
      heldItemId: p.ridingVehicleId ? null : this.getHeldStack(p)?.itemId || null,
      hp: p.hp,
      alive: p.alive,
      clanTag: p.clanTag,
      clanId: p.clanId,
      armorTier:
        p.armorSlot?.itemId === 'hazmat_suit'
          ? 4
          : p.armorSlot?.itemId === 'heavy_armor' || p.armorSlot?.itemId === 'metal_chestplate'
            ? 3
            : p.armorSlot?.itemId === 'roadsign_armor'
              ? 2
              : p.armorSlot?.itemId === 'wood_armor' || p.armorSlot?.itemId === 'burlap_clothes'
                ? 1
                : 0,
      armorItemId: (p.equipment.chest ?? p.armorSlot)?.itemId || null,
      equipment: Object.fromEntries(
        EQUIP_SLOTS.map((s) => [s.key, (p.equipment[s.key] ?? null)?.itemId || null]),
      ) as EquipmentAppearanceMap,
      equippedSkins: p.equippedSkins ? { ...p.equippedSkins } : {},
      lastActionTime: p.lastActionTime,
      lastActionType: p.lastActionType,
      lastHitTime: p.lastHitTime,
    }));

    const npcList: NpcState[] = Array.from(this.npcs.values()).map((n) => ({
      id: n.id,
      type: n.type,
      name: n.name,
      x: n.x,
      y: n.y,
      z: n.z,
      yaw: n.yaw,
      hp: n.hp,
      maxHp: n.maxHp,
      state: n.state,
      alive: n.alive,
      alerted: n.alerted,
    }));

    const vehicleList: VehicleState[] = Array.from(this.vehicles.values()).map((v) => this.publicVehicle(v));
    const interactableList = Array.from(this.interactables.values());

    for (const p of activePlayers) {
      if (!p.ws) continue;
      this.send(p.ws, {
        type: 'snapshot',
        timeOfDay: this.timeOfDay,
        weather: this.weather,
        self: this.publicSelf(p),
        players: remoteList.filter((r) => r.id !== p.id),
        npcs: npcList,
        vehicles: vehicleList,
        interactables: interactableList,
        events: this.events,
      });
    }
  }

  private publicSelf(p: InternalPlayer): SelfPlayerState {
    const { armorProtect, radProtect, coldProtect } = this.getPlayerDefenseTotals(p);
    const teamPositions: TeamMemberPos[] = [];
    if (p.clanId) {
      for (const other of this.playersById.values()) {
        if (other.id !== p.id && other.clanId === p.clanId && other.ws && other.ws.readyState === 1) {
          teamPositions.push({ id: other.id, name: other.name, x: other.x, z: other.z, alive: other.alive });
        }
      }
    }

    let homePos: { x: number; z: number; grid: string } | null = null;
    for (const s of this.structures.values()) {
      if (s.type === 'tool_cupboard' && (s.ownerId === p.id || s.authorizedIds.includes(p.id))) {
        homePos = { x: s.x, z: s.z, grid: getMapGridCoord(s.x, s.z) };
        break;
      }
    }
    if (!homePos && p.sleepingBags.length > 0) {
      const b = p.sleepingBags[0];
      homePos = { x: b.x, z: b.z, grid: b.grid || getMapGridCoord(b.x, b.z) };
    }

    return {
      id: p.id,
      name: p.name,
      characterId: p.characterId,
      hairStyle: p.hairStyle || DEFAULT_HAIR_STYLE,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      pitch: p.pitch,
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      hunger: Math.round(p.hunger),
      thirst: Math.round(p.thirst),
      temp: p.temp,
      rad: Math.round(p.rad),
      radProtect,
      armorProtect,
      coldProtect,
      alive: p.alive,
      bornAt: p.bornAt,
      killedBy: p.killedBy,
      lastDeath: p.lastDeath || null,
      homePos,
      teamPositions,
      kills: p.kills,
      deaths: p.deaths,
      clanId: p.clanId,
      clanTag: p.clanTag,
      friends: p.friends,
      inventory: p.inventory,
      hotbar: p.hotbar,
      armorSlot: p.equipment.chest ?? p.armorSlot,
      equipment: { ...p.equipment },
      equippedSkins: p.equippedSkins ? { ...p.equippedSkins } : {},
      canCreateSkins: this.clusterHooks.isCreatorByToken(p.token),
      selectedHotbar: p.selectedHotbar,
      unlockedRecipes: p.unlockedRecipes,
      sleepingBags: p.sleepingBags,
      workbenchLevel: p.workbenchLevel,
      inSafeZone: p.inSafeZone,
      buildingAuthorized: p.buildingAuthorized,
      xp: p.xp,
      level: p.level,
      xpNext: p.xpNext,
      stats: { ...p.stats },
      achievements: [...p.achievements],
      craftingQueue: p.craftingQueue.map((q) => ({ ...q })),
      ridingVehicleId: p.ridingVehicleId,
    };
  }

  private publicVehicle(v: InternalVehicle): VehicleState {
    return {
      id: v.id,
      type: v.type,
      name: v.name,
      x: v.x,
      y: v.y,
      z: v.z,
      rotY: v.rotY,
      speed: v.speed,
      hp: Math.round(v.hp),
      maxHp: v.maxHp,
      fuel: Math.round(v.fuel * 10) / 10,
      maxFuel: v.maxFuel,
      driverId: v.driverId,
      driverName: v.driverName,
    };
  }

  private publicNode(n: InternalNode): ResourceNodeState {
    return {
      id: n.id,
      type: n.type,
      variant: n.variant ?? 0,
      x: n.x,
      y: n.y,
      z: n.z,
      scale: n.scale,
      rotY: n.rotY,
      hp: n.hp,
      maxHp: n.maxHp,
      alive: n.alive,
      weakspotActive: Boolean(n.weakspotActive),
      weakspotAngle: n.weakspotAngle ?? 0,
      weakspotHeight: n.weakspotHeight ?? 1.4,
    };
  }

  private publicStructure(s: InternalStructure): StructureState {
    return {
      id: s.id,
      type: s.type,
      tier: s.tier,
      x: s.x,
      y: s.y,
      z: s.z,
      rotY: s.rotY,
      hp: Math.round(s.hp),
      maxHp: s.maxHp,
      ownerId: s.ownerId,
      ownerName: s.ownerName,
      clanId: s.clanId,
      hasCodeLock: s.hasCodeLock,
      isLocked: s.isLocked,
      isOpen: s.isOpen,
      authorizedIds: s.authorizedIds,
      skinId: s.skinId || null,
    };
  }

  private publicContainer(c: InternalContainer): ContainerState {
    return {
      id: c.id,
      type: c.type,
      x: c.x,
      y: c.y,
      z: c.z,
      rotY: c.rotY,
      items: c.items,
      structureId: c.structureId,
      lockedUntil: c.lockedUntil,
    };
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendToast(p: InternalPlayer, text: string, tone: 'info' | 'warn' | 'danger' | 'success') {
    if (p.ws && p.ws.readyState === 1) {
      this.send(p.ws, { type: 'toast', text, tone });
    }
  }

  private broadcast(msg: ServerMessage) {
    const payload = JSON.stringify(msg);
    for (const p of this.playersById.values()) {
      if (p.ws && p.ws.readyState === 1) p.ws.send(payload);
    }
  }

  private broadcastToast(text: string, tone: 'info' | 'warn' | 'danger' | 'success') {
    this.broadcast({ type: 'toast', text, tone });
  }

  private broadcastChat(message: ChatMessage) {
    this.chatHistory.push(message);
    if (this.chatHistory.length > 60) this.chatHistory.shift();
    this.broadcast({ type: 'chat', message });
  }

  public getStats() {
    const online = Array.from(this.playersById.values()).filter((p) => p.ws && p.ws.readyState === 1).length;
    return {
      online,
      structures: this.structures.size,
      nodes: this.nodes.size,
      npcs: this.npcs.size,
      vehicles: this.vehicles.size,
    };
  }
}
