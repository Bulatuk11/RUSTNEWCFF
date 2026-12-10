import type { SkinCategory, SkinFinishConfig, WorkshopSkinDef } from './skins.ts';

export type ServerCategory = 'official' | 'community' | 'modded';

export interface ServerInfo {
  id: string;
  name: string;
  description: string;
  category: ServerCategory;
  region: string;
  mapName: string;
  mapSize: number;
  monumentCount: number;
  mode: 'PvP' | 'PvE';
  wipeId: string;
  wipeSchedule: string;
  lastWipeAt: number;
  tags: string[];
  maxPlayers: number;
  onlinePlayers: number;
  gatherScale: number;
  craftScale: number;
  status: 'online' | 'offline';
  verified?: boolean;
  bannerKey?: string;
  favorite?: boolean;
  lastConnectedAt?: number | null;
}

export interface ServerConnectionHistoryItem {
  serverId: string;
  connectedAt: number;
}

export type CharacterModelId = 'female_bald' | 'female_dark' | 'male_bearded';

export interface CharacterDef {
  id: CharacterModelId;
  name: string;
  subtitle: string;
  gender: 'female' | 'male';
  skinHex: number;
  isMale: boolean;
}

export const CHARACTER_DEFS: CharacterDef[] = [
  {
    id: 'female_bald',
    name: 'Кайла',
    subtitle: 'Бритая атлетка · Светло-оливковая кожа',
    gender: 'female',
    skinHex: 0xcc9d82,
    isMale: false,
  },
  {
    id: 'female_dark',
    name: 'Линь',
    subtitle: 'Тёмные слоистые волосы · Атлетичная',
    gender: 'female',
    skinHex: 0xc79879,
    isMale: false,
  },
  {
    id: 'male_bearded',
    name: 'Маркус',
    subtitle: 'Длинные тёмные волосы и борода · Мощный',
    gender: 'male',
    skinHex: 0xc18f72,
    isMale: true,
  },
];

export const DEFAULT_CHARACTER_ID: CharacterModelId = 'female_bald';

export function isCharacterModelId(val: unknown): val is CharacterModelId {
  return val === 'female_bald' || val === 'female_dark' || val === 'male_bearded';
}

export type HairStyleId = 'default' | 'bald' | 'short_crop' | 'layered' | 'ponytail' | 'mohawk';

export const HAIR_STYLE_DEFS: { id: HairStyleId; name: string }[] = [
  { id: 'default', name: 'Стандартная' },
  { id: 'bald', name: 'Бритый' },
  { id: 'short_crop', name: 'Короткая стрижка' },
  { id: 'layered', name: 'Слоистая' },
  { id: 'ponytail', name: 'Хвост' },
  { id: 'mohawk', name: 'Ирокез' },
];

export const DEFAULT_HAIR_STYLE: HairStyleId = 'default';

export function isHairStyleId(val: unknown): val is HairStyleId {
  return (
    val === 'default' ||
    val === 'bald' ||
    val === 'short_crop' ||
    val === 'layered' ||
    val === 'ponytail' ||
    val === 'mohawk'
  );
}

export type ItemCategory =
  | 'resource'
  | 'tool'
  | 'weapon'
  | 'ammo'
  | 'armor'
  | 'medical'
  | 'building'
  | 'explosive'
  | 'consumable'
  | 'component'
  | 'keycard'
  | 'special';

export type ItemRarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';

export type BuildingTier = 'twig' | 'wood' | 'stone' | 'metal' | 'armored';

export type StructureType =
  | 'foundation'
  | 'triangle_foundation'
  | 'low_wall'
  | 'wall'
  | 'high_wall'
  | 'triangle_wall'
  | 'doorway'
  | 'window_wall'
  | 'door'
  | 'double_door'
  | 'ceiling'
  | 'triangle_ceiling'
  | 'stairs'
  | 'stairs_frame'
  | 'roof'
  | 'triangle_roof'
  | 'pillar'
  | 'balcony'
  | 'hatch'
  | 'shutter'
  | 'tool_cupboard'
  | 'sleeping_bag'
  | 'wood_chest'
  | 'workbench_1'
  | 'workbench_2'
  | 'furnace'
  | 'refinery'
  | 'research_table';

export type EquipSlotKey = 'head' | 'face' | 'chest' | 'arms' | 'gloves' | 'legs' | 'feet' | 'extra';

export const EQUIP_SLOTS: { key: EquipSlotKey; label: string }[] = [
  { key: 'head', label: 'Голова' },
  { key: 'face', label: 'Лицо / Маска' },
  { key: 'chest', label: 'Торс / Броня' },
  { key: 'arms', label: 'Руки' },
  { key: 'gloves', label: 'Перчатки' },
  { key: 'legs', label: 'Ноги / Штаны' },
  { key: 'feet', label: 'Обувь' },
  { key: 'extra', label: 'Рюкзак / Пояс' },
];

export type EquipmentMap = Partial<Record<EquipSlotKey, ItemStack | null>>;
export type EquipmentAppearanceMap = Partial<Record<EquipSlotKey, string | null>>;

export interface ItemDef {
  id: string;
  name: string;
  description: string;
  usageText?: string;
  category: ItemCategory;
  rarity: ItemRarity;
  maxStack: number;
  weight?: number; // kg per unit
  iconKey: string;
  // Combat / tool stats
  damage?: number;
  fireRate?: number; // seconds between shots/swings
  range?: number;
  spread?: number;
  recoil?: number;
  magSize?: number;
  reloadTime?: number;
  ammoId?: string;
  pelletCount?: number;
  isMelee?: boolean;
  isRanged?: boolean;
  isExplosive?: boolean;
  projectileSpeed?: number;
  splashRadius?: number;
  structureDamage?: number;
  harvestPower?: {
    wood: number;
    stone: number;
    ore: number;
    flesh: number;
  };
  // Armor / medical / consumable / special
  equipSlot?: EquipSlotKey;
  fullBody?: boolean;
  armorBonus?: number;
  radProtect?: number; // 0..1 fraction of radiation blocked
  coldProtect?: number; // 0..1 fraction of cold blocked
  healAmount?: number;
  hungerRestore?: number;
  thirstRestore?: number;
  radReduce?: number;
  keycardTier?: 'green' | 'blue' | 'red';
  scrapValue?: number;
  // Deployable
  deployStructureType?: StructureType;
}

export interface ItemStack {
  itemId: string;
  qty: number;
  ammo?: number;
  durability?: number;
}

export interface RecipeIngredient {
  itemId: string;
  qty: number;
}

export interface RecipeDef {
  id: string;
  outputItemId: string;
  outputQty: number;
  ingredients: RecipeIngredient[];
  craftTime: number; // seconds
  workbenchLevel: 0 | 1 | 2;
  blueprintCost?: number; // scrap cost to research if locked
  defaultUnlocked: boolean;
}

export interface TraderOffer {
  id: string;
  giveItemId: string;
  giveQty: number;
  costItemId: string;
  costQty: number;
  label: string;
}

export type BiomeType = 'ocean' | 'beach' | 'forest' | 'plains' | 'swamp' | 'mountain' | 'snow' | 'desert';

export type WeatherType =
  | 'clear'
  | 'cloudy'
  | 'rain'
  | 'heavy_rain'
  | 'fog'
  | 'storm'
  | 'snow'
  | 'windy';

export interface WeatherState {
  type: WeatherType;
  intensity: number; // 0..1
  windStrength: number; // 0..1
  windAngle: number; // radians
  fogDensity: number; // 0..1
}

export type MonumentType =
  | 'outpost'
  | 'military_base'
  | 'launch_site'
  | 'missile_silo'
  | 'train_yard'
  | 'water_treatment'
  | 'power_plant'
  | 'sewer_branch'
  | 'satellite_dish'
  | 'airfield'
  | 'harbor'
  | 'lighthouse'
  | 'mining_outpost'
  | 'supermarket'
  | 'junkyard'
  | 'excavator'
  | 'fishing_village'
  | 'bandit_camp'
  | 'arctic_research'
  | 'underground_bunker'
  | 'settlement'
  | 'oil_rig';

export interface POIDef {
  id: string;
  name: string;
  type: MonumentType;
  x: number;
  z: number;
  radius: number;
  radiation: number; // rad/sec
  safeZone?: boolean;
  cardTier?: 'green' | 'blue' | 'red';
  padHeight?: number;
}

export type ResourceNodeType = 'tree' | 'stone_node' | 'metal_node' | 'sulfur_node' | 'hqm_node' | 'hemp';

export interface ResourceNodeState {
  id: string;
  type: ResourceNodeType;
  variant?: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  weakspotActive?: boolean;
  weakspotAngle?: number;
  weakspotHeight?: number;
}

export interface StructureState {
  id: string;
  type: StructureType;
  tier: BuildingTier;
  x: number;
  y: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  ownerId: string;
  ownerName: string;
  clanId: string | null;
  hasCodeLock: boolean;
  isLocked: boolean;
  isOpen: boolean;
  authorizedIds: string[];
  skinId?: string | null;
}

export type ContainerType =
  | 'crate_wood'
  | 'crate_military'
  | 'crate_elite'
  | 'crate_medical'
  | 'crate_component'
  | 'crate_secret'
  | 'barrel'
  | 'airdrop'
  | 'chest'
  | 'loot_bag';

export interface ContainerState {
  id: string;
  type: ContainerType;
  x: number;
  y: number;
  z: number;
  rotY: number;
  items: (ItemStack | null)[];
  structureId?: string;
  lockedUntil?: number;
}

export type WorldInteractableKind =
  | 'keycard_door'
  | 'elevator'
  | 'oneway_door'
  | 'oneway_switch'
  | 'recycler'
  | 'oil_rig_switch';

export interface WorldInteractableState {
  id: string;
  kind: WorldInteractableKind;
  poiId: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  label: string;
  cardTier?: 'green' | 'blue' | 'red';
  isOpen?: boolean;
  unlockUntil?: number;
  currentY?: number;
  targetFloor?: number;
  floorHeights?: number[];
  linkedDoorId?: string;
  insideCheck?: { x: number; yMin: number; yMax: number; z: number; radius: number };
}

export type StationKind = 'furnace' | 'refinery' | 'recycler';

export interface ProcessingStationState {
  id: string;
  kind: StationKind;
  label: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  structureId?: string;
  fuel: ItemStack | null;
  inputs: (ItemStack | null)[];
  outputs: (ItemStack | null)[];
  isRunning: boolean;
  progress: number; // 0..1
}

export type NpcType =
  | 'guard'
  | 'patrol'
  | 'scientist'
  | 'heavy_scientist'
  | 'trader'
  | 'deer'
  | 'boar'
  | 'wolf'
  | 'bear'
  | 'boss';

export interface NpcState {
  id: string;
  type: NpcType;
  name: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  state: 'idle' | 'patrol' | 'chase' | 'attack' | 'flee' | 'cover';
  alive: boolean;
  alerted?: boolean;
}

export type VehicleType = 'car' | 'boat';

export interface VehicleState {
  id: string;
  type: VehicleType;
  name: string;
  x: number;
  y: number;
  z: number;
  rotY: number;
  speed: number;
  hp: number;
  maxHp: number;
  fuel: number;
  maxFuel: number;
  driverId: string | null;
  driverName: string | null;
}

export interface PlayerStats {
  resourcesHarvested: number;
  itemsCrafted: number;
  itemsLooted: number;
  structuresBuilt: number;
  npcsKilled: number;
  pvpKills: number;
  vehiclesDriven: number;
  playTimeSec: number;
}

export interface AchievementDef {
  id: string;
  title: string;
  description: string;
  statKey: keyof PlayerStats;
  target: number;
  xpReward: number;
}

export interface CraftingQueueItem {
  id: string;
  recipeId: string;
  outputItemId: string;
  outputQty: number;
  startedAt: number;
  endsAt: number;
}

export interface RemotePlayerState {
  id: string;
  name: string;
  characterId: CharacterModelId;
  hairStyle?: HairStyleId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  headYawOffset?: number;
  crouching: boolean;
  swimming?: boolean;
  heldItemId: string | null;
  hp: number;
  alive: boolean;
  clanTag: string | null;
  clanId: string | null;
  armorTier: number; // 0, 1, 2, 3, 4(hazmat)
  armorItemId?: string | null;
  equipment?: EquipmentAppearanceMap;
  equippedSkins?: Record<string, string>;
  lastActionTime: number;
  lastActionType: 'swing' | 'shoot' | 'none';
  lastHitTime?: number;
}

export type DeathCauseKind =
  | 'player'
  | 'npc'
  | 'fall'
  | 'drown'
  | 'radiation'
  | 'cold'
  | 'hunger'
  | 'thirst'
  | 'explosion'
  | 'fire'
  | 'shock'
  | 'suicide'
  | 'unknown';

export interface DeathMarkerInfo {
  x: number;
  y: number;
  z: number;
  grid: string;
  cause: string;
  causeKind?: DeathCauseKind;
  killerName?: string | null;
  killerId?: string | null;
  killerKind?: 'player' | 'npc' | null;
  weaponItemId?: string | null;
  weaponName?: string | null;
  distanceMeters?: number | null;
  bornAt?: number;
  survivedSec?: number;
  at: number;
}

export interface SleepingBagInfo {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  grid?: string;
  kind?: 'bag' | 'bed';
  cooldownUntil: number;
}

export interface TeamMemberPos {
  id: string;
  name: string;
  x: number;
  z: number;
  alive: boolean;
}

export interface SelfPlayerState {
  id: string;
  name: string;
  characterId: CharacterModelId;
  hairStyle?: HairStyleId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  hunger: number;
  thirst: number;
  temp: number;
  rad: number;
  radProtect?: number;
  armorProtect?: number;
  coldProtect?: number;
  alive: boolean;
  bornAt?: number;
  killedBy: string | null;
  lastDeath?: DeathMarkerInfo | null;
  homePos?: { x: number; z: number; grid: string } | null;
  teamPositions?: TeamMemberPos[];
  kills: number;
  deaths: number;
  clanId: string | null;
  clanTag: string | null;
  friends: string[];
  inventory: (ItemStack | null)[]; // 24 slots
  hotbar: (ItemStack | null)[]; // 6 slots
  armorSlot: ItemStack | null;
  equipment: EquipmentMap;
  selectedHotbar: number;
  unlockedRecipes: string[];
  sleepingBags: SleepingBagInfo[];
  workbenchLevel: 0 | 1 | 2;
  inSafeZone: boolean;
  buildingAuthorized: boolean;
  xp: number;
  level: number;
  xpNext: number;
  stats: PlayerStats;
  achievements: string[];
  craftingQueue: CraftingQueueItem[];
  ridingVehicleId: string | null;
  equippedSkins?: Record<string, string>;
  canCreateSkins?: boolean;
}

export interface ClanInfo {
  id: string;
  name: string;
  tag: string;
  leaderId: string;
  members: { id: string; name: string; online: boolean; level?: number; kills?: number }[];
}

export interface ChatMessage {
  id: string;
  channel: 'global' | 'team' | 'system';
  senderId: string;
  senderName: string;
  clanTag?: string | null;
  text: string;
  timestamp: number;
}

export interface OilRigEventState {
  alarmActive: boolean;
  alarmEndsAt?: number;
  puzzlePowered: boolean;
  stealthBroken: boolean;
  heliPhase: 'idle' | 'incoming' | 'landing' | 'departing';
  heliX: number;
  heliY: number;
  heliZ: number;
  heliYaw: number;
  heliEtaSec?: number;
  heavyDeployed: boolean;
}

export interface WorldEventInfo {
  id: string;
  type: 'airdrop' | 'boss' | 'patrol_convoy' | 'locked_crate' | 'oil_rig';
  title: string;
  x: number;
  y: number;
  z: number;
  active: boolean;
  expiresAt: number;
  containerId?: string;
  hackEndsAt?: number;
  hackStartedBy?: string;
  oilRig?: OilRigEventState;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  clanTag: string | null;
  kills: number;
  deaths: number;
  level?: number;
  online: boolean;
}

export interface BaseLogEntry {
  id: string;
  message: string;
  createdAt: number;
}

// Client -> Server messages
export type ClientMessage =
  | { type: 'auth'; token?: string; name: string; characterId?: CharacterModelId; hairStyle?: HairStyleId }
  | { type: 'select_character'; characterId: CharacterModelId; hairStyle?: HairStyleId }
  | { type: 'move'; x: number; y: number; z: number; yaw: number; pitch: number; headYawOffset?: number; crouching: boolean; swimming?: boolean }
  | { type: 'select_hotbar'; slot: number }
  | { type: 'use_item'; dirX: number; dirY: number; dirZ: number; originX: number; originY: number; originZ: number }
  | { type: 'use_inv_item'; kind: 'inv' | 'hotbar' | 'equip'; slot: number }
  | { type: 'reload' }
  | { type: 'interact'; targetKind: 'container' | 'structure' | 'node' | 'npc' | 'door' | 'tc' | 'bag' | 'interactable' | 'station'; targetId: string; code?: string; actionArg?: number }
  | { type: 'station_action'; stationId: string; action: 'toggle' | 'deposit' | 'withdraw'; kind?: 'fuel' | 'input' | 'output'; slot?: number; fromKind?: 'inv' | 'hotbar'; fromSlot?: number; toSlot?: number }
  | { type: 'place_structure'; structureType: StructureType; x: number; y: number; z: number; rotY: number; code?: string; skinId?: string | null }
  | { type: 'upgrade_structure'; structureId: string; targetTier: BuildingTier }
  | { type: 'repair_structure'; structureId: string }
  | { type: 'set_code_lock'; structureId: string; code: string }
  | { type: 'inv_move'; fromKind: 'inv' | 'hotbar' | 'armor' | 'equip' | 'container'; fromSlot: number; toKind: 'inv' | 'hotbar' | 'armor' | 'equip' | 'container'; toSlot: number; containerId?: string; split?: boolean }
  | { type: 'inv_drop'; kind: 'inv' | 'hotbar' | 'armor' | 'equip'; slot: number }
  | { type: 'craft'; recipeId: string }
  | { type: 'cancel_craft'; queueId: string }
  | { type: 'research'; recipeId: string }
  | { type: 'trade'; offerId: string }
  | { type: 'respawn'; bagId?: string | null }
  | { type: 'rename_bag'; bagId: string; name: string }
  | { type: 'suicide' }
  | { type: 'chat'; channel: 'global' | 'team'; text: string }
  | { type: 'clan_action'; action: 'create' | 'invite' | 'join' | 'leave' | 'kick'; name?: string; tag?: string; targetPlayerId?: string }
  | { type: 'friend_toggle'; targetPlayerId: string }
  | { type: 'vehicle_action'; action: 'enter' | 'exit' | 'refuel' | 'repair'; vehicleId: string; x?: number; y?: number; z?: number; rotY?: number; speed?: number }
  | { type: 'vehicle_drive'; vehicleId: string; x: number; y: number; z: number; rotY: number; speed: number }
  | { type: 'unlock_crate'; containerId: string }
  | { type: 'request_social' }
  | { type: 'ping_check'; ts: number }
  | { type: 'console_cmd'; raw: string }
  | { type: 'workshop_list' }
  | { type: 'workshop_create'; title: string; description: string; category: SkinCategory; targetItemId: string; finish: SkinFinishConfig; publish?: boolean }
  | { type: 'workshop_update'; skinId: string; title?: string; description?: string; category?: SkinCategory; targetItemId?: string; finish?: SkinFinishConfig }
  | { type: 'workshop_publish'; skinId: string; published: boolean }
  | { type: 'workshop_delete'; skinId: string }
  | { type: 'workshop_vote'; skinId: string; vote: 1 | -1 | 0 }
  | { type: 'workshop_favorite'; skinId: string; favorite: boolean }
  | { type: 'workshop_collect'; skinId: string; collect: boolean }
  | { type: 'skin_equip'; targetId: string; skinId: string | null }
  | { type: 'apply_structure_skin'; structureId: string; skinId: string | null };

// Server -> Client messages
export type ServerMessage =
  | {
      type: 'welcome';
      token: string;
      self: SelfPlayerState;
      timeOfDay: number;
      weather?: WeatherState;
      nodes: ResourceNodeState[];
      structures: StructureState[];
      containers: ContainerState[];
      interactables: WorldInteractableState[];
      stations: ProcessingStationState[];
      vehicles: VehicleState[];
      events: WorldEventInfo[];
      chatHistory: ChatMessage[];
    }
  | {
      type: 'snapshot';
      timeOfDay: number;
      weather?: WeatherState;
      self: SelfPlayerState;
      players: RemotePlayerState[];
      npcs: NpcState[];
      vehicles: VehicleState[];
      interactables: WorldInteractableState[];
      events: WorldEventInfo[];
    }
  | { type: 'node_update'; node: ResourceNodeState }
  | { type: 'structure_add'; structure: StructureState }
  | { type: 'structure_update'; structure: StructureState }
  | { type: 'structure_remove'; id: string }
  | { type: 'container_add'; container: ContainerState }
  | { type: 'container_update'; container: ContainerState }
  | { type: 'container_remove'; id: string }
  | { type: 'open_container'; container: ContainerState }
  | { type: 'open_station'; station: ProcessingStationState }
  | { type: 'station_update'; station: ProcessingStationState }
  | { type: 'interactable_update'; interactable: WorldInteractableState }
  | { type: 'open_trader'; offers: TraderOffer[] }
  | {
      type: 'combat_fx';
      kind: 'shot' | 'hit' | 'impact' | 'explosion' | 'harvest' | 'elevator' | 'card_door' | 'oil_rig_alarm';
      x: number;
      y: number;
      z: number;
      toX?: number;
      toY?: number;
      toZ?: number;
      hitPlayerId?: string;
      headshot?: boolean;
      damage?: number;
      itemId?: string;
      material?: 'wood' | 'stone' | 'metal' | 'ore' | 'sulfur' | 'hqm' | 'cloth' | 'flesh' | 'terrain';
      destroyed?: boolean;
      sourceId?: string;
      weakspotHit?: boolean;
      bonusQty?: number;
    }
  | { type: 'chat'; message: ChatMessage }
  | { type: 'toast'; text: string; tone: 'info' | 'warn' | 'danger' | 'success' }
  | { type: 'pong_check'; ts: number }
  | { type: 'auth_error'; message: string }
  | { type: 'sfx'; kind: 'craft_done' | 'item_pickup' }
  | { type: 'workshop_data'; skins: WorkshopSkinDef[]; canCreateSkins: boolean }
  | { type: 'console_output'; lines: { text: string; tone?: 'info' | 'ok' | 'warn' | 'error' | 'admin' }[]; isAdmin?: boolean }
  | { type: 'social_data'; players: { id: string; name: string; clanTag: string | null; online: boolean; level?: number }[]; clan: ClanInfo | null; invites: { clanId: string; clanName: string; clanTag: string }[]; leaderboard: LeaderboardEntry[]; baseLogs: BaseLogEntry[] };
