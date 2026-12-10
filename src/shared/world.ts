import type { BiomeType, POIDef } from './types.ts';

export const WORLD_HALF_SIZE = 1300; // 2600m x 2600m open island archipelago
export const WATER_LEVEL = 0.0;
export const GRID_SIZE = 4.0; // 4m x 4m building grid
export const WALL_HEIGHT = 3.2;

export const MAP_GRID_COLS = 26; // A..Z x 1..26 (100m x 100m cells)

export function getMapGridCoord(x: number, z: number): string {
  const size = WORLD_HALF_SIZE * 2;
  const colIdx = Math.max(0, Math.min(MAP_GRID_COLS - 1, Math.floor(((x + WORLD_HALF_SIZE) / size) * MAP_GRID_COLS)));
  const rowIdx = Math.max(0, Math.min(MAP_GRID_COLS - 1, Math.floor(((z + WORLD_HALF_SIZE) / size) * MAP_GRID_COLS)));
  const letter = String.fromCharCode(65 + colIdx);
  return `${letter}${rowIdx + 1}`;
}

export function getGridCenterWorld(code: string): { x: number; z: number } | null {
  const m = /^([A-Za-z])(\d{1,2})$/.exec(code.trim());
  if (!m) return null;
  const col = m[1].toUpperCase().charCodeAt(0) - 65;
  const row = Number(m[2]) - 1;
  if (col < 0 || col >= MAP_GRID_COLS || row < 0 || row >= MAP_GRID_COLS) return null;
  const cell = (WORLD_HALF_SIZE * 2) / MAP_GRID_COLS;
  return {
    x: -WORLD_HALF_SIZE + (col + 0.5) * cell,
    z: -WORLD_HALF_SIZE + (row + 0.5) * cell,
  };
}

export const MISSILE_SILO_POS = {
  x: 460,
  z: -560,
  padHeight: 16.0,
  midHeight: 2.0,
  vaultHeight: -14.0,
  shaftRadius: 15.0,
};

export const OIL_RIG_POS = {
  x: 1030,
  z: -880,
  radius: 75,
  dockY: 2.2,
  deck1Y: 6.6,
  deck2Y: 11.4,
  deck3Y: 16.4,
  heliY: 21.6,
  heliPadX: 1014,
  heliPadZ: -896,
};

export const POIS: POIDef[] = [
  {
    id: 'poi_outpost',
    name: 'Торговый Аванпост',
    type: 'outpost',
    x: -20,
    z: 110,
    radius: 46,
    radiation: 0,
    safeZone: true,
    padHeight: 8.5,
  },
  {
    id: 'poi_bandit_camp',
    name: 'Лагерь Бандитов',
    type: 'bandit_camp',
    x: -540,
    z: 190,
    radius: 44,
    radiation: 0,
    safeZone: true,
    padHeight: 6.5,
  },
  {
    id: 'poi_fishing_village',
    name: 'Рыбацкая Деревня',
    type: 'fishing_village',
    x: 540,
    z: 810,
    radius: 36,
    radiation: 0,
    safeZone: true,
    padHeight: 2.2,
  },
  {
    id: 'poi_supermarket',
    name: 'Заброшенный Супермаркет',
    type: 'supermarket',
    x: -190,
    z: 240,
    radius: 36,
    radiation: 0.4,
    cardTier: 'green',
    padHeight: 7.5,
  },
  {
    id: 'poi_mining_outpost',
    name: 'Шахтёрский Аванпост',
    type: 'mining_outpost',
    x: 185,
    z: 105,
    radius: 36,
    radiation: 0.4,
    padHeight: 11.5,
  },
  {
    id: 'poi_junkyard',
    name: 'Свалка Металлолома',
    type: 'junkyard',
    x: 140,
    z: 500,
    radius: 48,
    radiation: 1.0,
    padHeight: 6.5,
  },
  {
    id: 'poi_satellite_dish',
    name: 'Спутниковая Станция',
    type: 'satellite_dish',
    x: 330,
    z: 340,
    radius: 44,
    radiation: 1.4,
    cardTier: 'green',
    padHeight: 12.0,
  },
  {
    id: 'poi_sewer_branch',
    name: 'Канализационный Узел',
    type: 'sewer_branch',
    x: -360,
    z: -130,
    radius: 44,
    radiation: 1.6,
    cardTier: 'green',
    padHeight: 7.0,
  },
  {
    id: 'poi_harbor',
    name: 'Южный Порт',
    type: 'harbor',
    x: -360,
    z: 780,
    radius: 50,
    radiation: 0.8,
    cardTier: 'green',
    padHeight: 2.2,
  },
  {
    id: 'poi_lighthouse',
    name: 'Старый Маяк',
    type: 'lighthouse',
    x: -820,
    z: 620,
    radius: 32,
    radiation: 0.3,
    padHeight: 5.0,
  },
  {
    id: 'poi_water_treatment',
    name: 'Водоочистная Станция',
    type: 'water_treatment',
    x: -580,
    z: -390,
    radius: 56,
    radiation: 2.1,
    cardTier: 'blue',
    padHeight: 9.0,
  },
  {
    id: 'poi_power_plant',
    name: 'Электростанция',
    type: 'power_plant',
    x: -220,
    z: -500,
    radius: 56,
    radiation: 2.4,
    cardTier: 'blue',
    padHeight: 10.5,
  },
  {
    id: 'poi_train_yard',
    name: 'Железнодорожное Депо',
    type: 'train_yard',
    x: 260,
    z: -240,
    radius: 56,
    radiation: 2.2,
    cardTier: 'blue',
    padHeight: 10.0,
  },
  {
    id: 'poi_airfield',
    name: 'Военный Аэродром',
    type: 'airfield',
    x: 700,
    z: -80,
    radius: 72,
    radiation: 2.3,
    cardTier: 'blue',
    padHeight: 8.5,
  },
  {
    id: 'poi_excavator',
    name: 'Гигантский Экскаватор',
    type: 'excavator',
    x: 760,
    z: 430,
    radius: 60,
    radiation: 2.0,
    padHeight: 11.0,
  },
  {
    id: 'poi_military_base',
    name: 'Военная База "Радар"',
    type: 'military_base',
    x: 165,
    z: -680,
    radius: 58,
    radiation: 3.1,
    cardTier: 'blue',
    padHeight: 15.0,
  },
  {
    id: 'poi_arctic_research',
    name: 'Арктическая База',
    type: 'arctic_research',
    x: -560,
    z: -840,
    radius: 50,
    radiation: 2.8,
    cardTier: 'blue',
    padHeight: 14.0,
  },
  {
    id: 'poi_underground_bunker',
    name: 'Подземный Бункер "К-9"',
    type: 'underground_bunker',
    x: -110,
    z: -890,
    radius: 48,
    radiation: 3.6,
    cardTier: 'red',
    padHeight: 13.5,
  },
  {
    id: 'poi_launch_site',
    name: 'Космодром',
    type: 'launch_site',
    x: 840,
    z: -520,
    radius: 74,
    radiation: 4.5,
    cardTier: 'red',
    padHeight: 12.0,
  },
  {
    id: 'poi_missile_silo',
    name: 'Ракетная Шахта (Missile Silo)',
    type: 'missile_silo',
    x: MISSILE_SILO_POS.x,
    z: MISSILE_SILO_POS.z,
    radius: 54,
    radiation: 5.2,
    cardTier: 'red',
    padHeight: MISSILE_SILO_POS.padHeight,
  },
  {
    id: 'poi_settlement_west',
    name: 'Заброшенный Посёлок',
    type: 'settlement',
    x: -120,
    z: -240,
    radius: 36,
    radiation: 0.4,
    padHeight: 9.0,
  },
  {
    id: 'poi_settlement_east',
    name: 'Руины Поселения',
    type: 'settlement',
    x: 520,
    z: 180,
    radius: 36,
    radiation: 0.4,
    padHeight: 8.5,
  },
  {
    id: 'poi_oil_rig',
    name: 'Нефтяная вышка (Oil Rig)',
    type: 'oil_rig',
    x: OIL_RIG_POS.x,
    z: OIL_RIG_POS.z,
    radius: OIL_RIG_POS.radius,
    radiation: 2.6,
    cardTier: 'red',
    padHeight: OIL_RIG_POS.dockY,
  },
];

export type MicroPoiKind =
  | 'checkpoint'
  | 'camp'
  | 'ruin'
  | 'shack'
  | 'cave'
  | 'ruined_bridge';

export interface MicroPoiDef {
  id: string;
  kind: MicroPoiKind;
  name: string;
  x: number;
  z: number;
  rotY: number;
  radius: number;
}

export const WORLD_MICRO_POIS: MicroPoiDef[] = [
  // Roadblock checkpoints along major roads
  { id: 'mpoi_chk_1', kind: 'checkpoint', name: 'Блокпост "Юг"', x: -105, z: 175, rotY: 0.65, radius: 13 },
  { id: 'mpoi_chk_2', kind: 'checkpoint', name: 'Блокпост "Перевал"', x: 105, z: -380, rotY: -0.45, radius: 13 },
  { id: 'mpoi_chk_3', kind: 'checkpoint', name: 'Блокпост "Восток"', x: 610, z: 50, rotY: 1.15, radius: 13 },
  { id: 'mpoi_chk_4', kind: 'checkpoint', name: 'КПП "Север"', x: -390, z: -670, rotY: 0.85, radius: 13 },
  // Survivor Camps in forests & hills
  { id: 'mpoi_camp_1', kind: 'camp', name: 'Лагерь охотников', x: -290, z: 45, rotY: 0.4, radius: 9 },
  { id: 'mpoi_camp_2', kind: 'camp', name: 'Стоянка у озера', x: -195, z: 485, rotY: 1.9, radius: 9 },
  { id: 'mpoi_camp_3', kind: 'camp', name: 'Привал лесорубов', x: 120, z: -60, rotY: -0.8, radius: 9 },
  { id: 'mpoi_camp_4', kind: 'camp', name: 'Лагерь у водопада', x: 280, z: 65, rotY: 2.3, radius: 9 },
  { id: 'mpoi_camp_5', kind: 'camp', name: 'Снежный бивак', x: -340, z: -720, rotY: 0.2, radius: 9 },
  // Old stone ruins
  { id: 'mpoi_ruin_1', kind: 'ruin', name: 'Древние руины', x: -330, z: 330, rotY: 0.5, radius: 12 },
  { id: 'mpoi_ruin_2', kind: 'ruin', name: 'Развалины фермы', x: 295, z: 540, rotY: 1.2, radius: 12 },
  { id: 'mpoi_ruin_3', kind: 'ruin', name: 'Старая водонапорка', x: 460, z: -120, rotY: -0.3, radius: 12 },
  { id: 'mpoi_ruin_4', kind: 'ruin', name: 'Заброшенный форт', x: -720, z: -180, rotY: 0.9, radius: 12 },
  // Abandoned wooden shacks & roadside huts
  { id: 'mpoi_shack_1', kind: 'shack', name: 'Хижина лесника', x: -125, z: -30, rotY: 0.35, radius: 9 },
  { id: 'mpoi_shack_2', kind: 'shack', name: 'Дом у болота', x: -495, z: 455, rotY: -1.1, radius: 9 },
  { id: 'mpoi_shack_3', kind: 'shack', name: 'Путевая будка', x: 410, z: 245, rotY: 0.75, radius: 9 },
  { id: 'mpoi_shack_4', kind: 'shack', name: 'Рыбацкий сарай', x: 190, z: 740, rotY: 2.1, radius: 9 },
  { id: 'mpoi_shack_5', kind: 'shack', name: 'Пост старателей', x: -75, z: -690, rotY: -0.5, radius: 9 },
  // Natural mountain/hillside caves
  { id: 'mpoi_cave_1', kind: 'cave', name: 'Медвежья пещера', x: -245, z: -620, rotY: 2.6, radius: 14 },
  { id: 'mpoi_cave_2', kind: 'cave', name: 'Пещера хребта', x: 420, z: 55, rotY: -1.3, radius: 14 },
  { id: 'mpoi_cave_3', kind: 'cave', name: 'Прибрежный грот', x: -690, z: 430, rotY: 0.8, radius: 14 },
  // Ruined bridges over creeks/river
  { id: 'mpoi_rbridge_1', kind: 'ruined_bridge', name: 'Разрушенный мост', x: 35, z: -195, rotY: 0.05, radius: 14 },
  { id: 'mpoi_rbridge_2', kind: 'ruined_bridge', name: 'Старый деревянный мост', x: -215, z: 10, rotY: 1.52, radius: 12 },
];

// Deterministic hash & 2D value noise
function hash2(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7 + 42.17) * 43758.5453123;
  return n - Math.floor(n);
}

export function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smoothstep(x - ix);
  const fz = smoothstep(z - iz);

  const v00 = hash2(ix, iz);
  const v10 = hash2(ix + 1, iz);
  const v01 = hash2(ix, iz + 1);
  const v11 = hash2(ix + 1, iz + 1);

  const a = v00 + (v10 - v00) * fx;
  const b = v01 + (v11 - v01) * fx;
  return a + (b - a) * fz;
}

export function fbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, z * freq) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

function ridgedFbm(x: number, z: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = valueNoise2D(x * freq, z * freq);
    const ridge = 1.0 - Math.abs(n * 2.0 - 1.0);
    sum += ridge * ridge * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.07;
  }
  return sum / norm;
}

// Primary Ring Road + Monument Spur Network across 2600m island
export const ROAD_SEGMENTS: [number, number, number, number][] = [
  [-20, 110, -190, 240],
  [-190, 240, -360, 780],
  [-360, 780, -820, 620],
  [-190, 240, -540, 190],
  [-540, 190, -360, -130],
  [-360, -130, -580, -390],
  [-580, -390, -220, -500],
  [-220, -500, -120, -240],
  [-120, -240, -20, 110],
  [-220, -500, -560, -840],
  [-560, -840, -110, -890],
  [-110, -890, 165, -680],
  [165, -680, 460, -560],
  [460, -560, 840, -520],
  [840, -520, 700, -80],
  [700, -80, 520, 180],
  [520, 180, 760, 430],
  [760, 430, 540, 810],
  [540, 810, 140, 500],
  [140, 500, 330, 340],
  [330, 340, 185, 105],
  [185, 105, -20, 110],
  [185, 105, 260, -240],
  [260, -240, 460, -560],
  [260, -240, -120, -240],
];

function distToSegment(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / lenSq));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

export function getRoadFactor(x: number, z: number): number {
  let minDist = 9999;
  for (const [x1, z1, x2, z2] of ROAD_SEGMENTS) {
    const d = distToSegment(x, z, x1, z1, x2, z2);
    if (d < minDist) minDist = d;
  }
  if (minDist < 4.2) return 1;
  if (minDist < 8.4) return 1 - (minDist - 4.2) / 4.2;
  return 0;
}

export function getRiverCenterX(z: number): number {
  return Math.sin(z * 0.0052) * 110 + Math.cos(z * 0.011) * 34 + 35;
}

// Forest & Alpine Creek geometry helpers
export interface WaterfallSite {
  id: string;
  x: number;
  z: number;
  topY: number;
  botY: number;
  width: number;
  dirX: number;
  dirZ: number;
}

export function getWaterfallSites(): WaterfallSite[] {
  return [
    {
      id: 'wf_east_ridge',
      x: 248,
      z: 18,
      topY: 11.4,
      botY: 2.2,
      width: 7.5,
      dirX: -0.98,
      dirZ: 0.15,
    },
    {
      id: 'wf_north_gorge',
      x: -242,
      z: -328,
      topY: 9.8,
      botY: 3.1,
      width: 6.2,
      dirX: 0.88,
      dirZ: 0.48,
    },
  ];
}

// Distance from eastern alpine creek (tarn at (390,-20) -> waterfall at (248,18) -> main river at (140, 32))
function getEastCreekDist(x: number, z: number): { dist: number; t: number } {
  const pts: [number, number][] = [
    [388, -18],
    [325, -4],
    [262, 14],
    [232, 22],
    [172, 28],
    [110, 32],
    [52, 30],
  ];
  let bestD = 9999;
  let bestT = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    const segT = lenSq > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / lenSq)) : 0;
    const d = Math.hypot(x - (x1 + segT * dx), z - (z1 + segT * dz));
    if (d < bestD) {
      bestD = d;
      bestT = (i + segT) / (pts.length - 1);
    }
  }
  return { dist: bestD, t: bestT };
}

// Distance from western forest creek ((-410, -25) -> (-220, 10) -> river at (-55, 18))
function getWestCreekDist(x: number, z: number): { dist: number; t: number } {
  const pts: [number, number][] = [
    [-415, -24],
    [-315, -8],
    [-215, 10],
    [-125, 16],
    [-25, 22],
  ];
  let bestD = 9999;
  let bestT = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    const segT = lenSq > 0 ? Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / lenSq)) : 0;
    const d = Math.hypot(x - (x1 + segT * dx), z - (z1 + segT * dz));
    if (d < bestD) {
      bestD = d;
      bestT = (i + segT) / (pts.length - 1);
    }
  }
  return { dist: bestD, t: bestT };
}

// Swamp zone mask (0..1)
export function getSwampFactor(x: number, z: number): number {
  const dMain = Math.hypot((x + 455) * 0.9, (z - 455) * 1.05);
  const f1 = dMain < 185 ? 1 - smoothstep(Math.max(0, dMain - 75) / 110) : 0;
  const dPocket = Math.hypot(x - 360, z - 660);
  const f2 = dPocket < 115 ? 1 - smoothstep(Math.max(0, dPocket - 45) / 70) : 0;
  return Math.max(f1, f2);
}

// Meadow / Plains zone mask (0..1)
export function getPlainsFactor(x: number, z: number): number {
  const n = fbm(x * 0.0022 + 51.3, z * 0.0022 - 27.4, 3);
  const central = Math.max(0, 1 - Math.hypot(x + 90, z - 290) / 310);
  const eastMeadow = Math.max(0, 1 - Math.hypot(x - 420, z - 360) / 220);
  const westMeadow = Math.max(0, 1 - Math.hypot(x + 250, z - 35) / 190);
  const raw = Math.max(central * 0.85, eastMeadow * 0.8, westMeadow * 0.78) + (n - 0.5) * 0.55;
  return Math.max(0, Math.min(1, (raw - 0.36) * 2.4));
}

// Natural forest clumping vs clearings (0 = open clearing, 1 = dense forest grove)
export function getForestDensityAt(x: number, z: number): number {
  const warpX = x + (fbm(x * 0.004 + 3.1, z * 0.004 - 7.2, 2) - 0.5) * 90;
  const warpZ = z + (fbm(x * 0.004 - 8.4, z * 0.004 + 5.9, 2) - 0.5) * 90;
  const groveNoise = fbm(warpX * 0.0075 + 17.2, warpZ * 0.0075 + 31.8, 3);
  const microGrove = fbm(x * 0.022 - 4.1, z * 0.022 + 9.3, 2);
  return Math.max(0, Math.min(1, groveNoise * 0.75 + microGrove * 0.25));
}

export function getTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  // Natural continent falloff + offshore rocky islets
  let islandMask = Math.max(0, Math.min(1, 1 - Math.pow(r / (WORLD_HALF_SIZE - 85), 3.1)));
  const isletWest = Math.max(0, 1 - Math.hypot(x + 980, z + 380) / 215);
  const isletEast = Math.max(0, 1 - Math.hypot(x - 1020, z - 660) / 205);
  islandMask = Math.max(islandMask, isletWest * 0.86, isletEast * 0.86);

  // Domain-warped organic multi-scale hills, valleys & plateaus
  const warpX = x + (fbm(x * 0.0018 + 2.4, z * 0.0018 - 5.1, 2) - 0.5) * 140;
  const warpZ = z + (fbm(x * 0.0018 - 6.7, z * 0.0018 + 8.3, 2) - 0.5) * 140;

  const macro = fbm(warpX * 0.0018 + 10.2, warpZ * 0.0018 + 10.2, 4); // broad hills & valleys
  const meso = fbm(warpX * 0.0062 - 5.0, warpZ * 0.0062 + 3.0, 3); // small hills & undulations
  const detail = fbm(x * 0.019 + 1.3, z * 0.019 - 2.7, 2); // micro relief
  const ridge = ridgedFbm(warpX * 0.0029 + 14.5, warpZ * 0.0029 - 9.2, 3);

  // Plateau terracing on mid-high uplands so bases have scenic buildable mesas & escarpments
  const rawHills = macro * 26 + meso * 9.5 + (detail - 0.5) * 2.4 - 3.8;
  const plateauBand = Math.floor(rawHills / 9.5) * 9.5 + smoothstep((rawHills % 9.5 + 9.5) % 9.5 / 9.5) * 9.5;
  const plateauWeight = smoothstep((macro - 0.48) * 3.5) * 0.42;
  let h = (rawHills * (1 - plateauWeight) + plateauBand * plateauWeight) * islandMask;

  // Natural valleys / depressions
  const valleyNoise = fbm(warpX * 0.0031 - 12.1, warpZ * 0.0031 + 19.4, 2);
  if (valleyNoise < 0.36 && islandMask > 0.35) {
    h -= (0.36 - valleyNoise) * 18 * islandMask;
  }

  // Ravines / small gorges (sharp-ish winding troughs outside roads/POIs)
  const gorgeLine = Math.abs(fbm(warpX * 0.0024 + 41.2, warpZ * 0.0024 - 18.7, 2) - 0.5);
  if (gorgeLine < 0.048 && islandMask > 0.4) {
    const gf = 1 - gorgeLine / 0.048;
    const roadGuard = 1 - getRoadFactor(x, z);
    h -= Math.pow(gf, 1.5) * 7.5 * roadGuard;
  }

  // Northern alpine peaks & jagged mountain ridges
  const mtnNorth = Math.hypot(x + 60, z + 640);
  if (mtnNorth < 370) {
    const mf = Math.pow(1 - mtnNorth / 370, 1.65);
    h += mf * (34 + ridge * 24) * (0.65 + 0.4 * meso);
  }
  const mtnEast = Math.hypot(x - 385, z - 25);
  if (mtnEast < 235) {
    const ef = Math.pow(1 - mtnEast / 235, 1.72);
    h += ef * (20 + ridge * 14) * (0.68 + 0.36 * meso);
  }
  const mtnNorthWest = Math.hypot(x + 670, z + 610);
  if (mtnNorthWest < 240) {
    h += Math.pow(1 - mtnNorthWest / 240, 1.75) * (18 + ridge * 13);
  }

  // Rocky cliff ridge along western coast overlooking lighthouse
  const cliffWest = Math.hypot((x + 760) * 1.2, (z - 220) * 0.65);
  if (cliffWest < 180) {
    const cf = smoothstep(1 - cliffWest / 180);
    h += cf * 11.5;
  }

  // Gentle Plains smoothing so green meadows feel open & inviting for bases
  const plains = getPlainsFactor(x, z);
  if (plains > 0.05) {
    const gentleH = 4.6 + macro * 5.2 + (meso - 0.5) * 2.0;
    h = h * (1 - plains * 0.68) + gentleH * (plains * 0.68);
  }

  // Swamp low wet terrain (with shallow bog islands & pools near y = -0.55..0.95)
  const swamp = getSwampFactor(x, z);
  if (swamp > 0.02) {
    const hummock = fbm(x * 0.045 + 7.1, z * 0.045 - 3.3, 2);
    const swampTarget = -0.65 + hummock * 1.75;
    h = h * (1 - swamp * 0.92) + swampTarget * (swamp * 0.92);
  }

  // Coastal shelf
  if (islandMask < 0.24) {
    h -= (0.24 - islandMask) * 32;
  }

  // Main winding River carving (north-to-south)
  const riverX = getRiverCenterX(z);
  const riverDist = Math.abs(x - riverX);
  if (riverDist < 28 && Math.abs(z) < WORLD_HALF_SIZE - 140) {
    const factor = Math.cos((riverDist / 28) * (Math.PI * 0.5));
    const bankNoise = (fbm(x * 0.04, z * 0.04, 2) - 0.5) * 0.7;
    const carved = -2.6 - factor * 3.5 + bankNoise * (1 - factor);
    h = h * (1 - factor * 0.88) + carved * (factor * 0.88);
  }

  // Eastern alpine tarn & cascading creek (flows from (390,-20) -> waterfall at (248,18) -> main river)
  const tarnD = Math.hypot(x - 392, z + 18);
  if (tarnD < 44) {
    const tf = Math.cos((tarnD / 44) * (Math.PI * 0.5));
    const tarnBed = 8.4 - tf * 1.4;
    h = h * (1 - tf * 0.82) + tarnBed * (tf * 0.82);
  }
  const eastCreek = getEastCreekDist(x, z);
  if (eastCreek.dist < 13 && eastCreek.t > 0.04) {
    const cf = Math.cos((eastCreek.dist / 13) * (Math.PI * 0.5));
    // Waterfall step drop near t = 0.45..0.56
    const drop = smoothstep((eastCreek.t - 0.42) / 0.16);
    const creekBed = (10.5 * (1 - drop) + 0.8 * drop) - eastCreek.t * 2.2 - cf * 1.3;
    h = h * (1 - cf * 0.78) + creekBed * (cf * 0.78);
  }

  // Western forest creek
  const westCreek = getWestCreekDist(x, z);
  if (westCreek.dist < 11) {
    const cf = Math.cos((westCreek.dist / 11) * (Math.PI * 0.5));
    const creekBed = (2.8 - westCreek.t * 3.8) - cf * 1.1;
    h = h * (1 - cf * 0.75) + creekBed * (cf * 0.75);
  }

  // Southern lake basin near Outpost/Junkyard
  const lakeD = Math.hypot(x + 120, z - 520);
  if (lakeD < 82) {
    const lf = Math.cos((lakeD / 82) * (Math.PI * 0.5));
    h -= lf * 10.5;
  }

  // Small forest pond near (-275, -335) fed by north gorge waterfall
  const northPondD = Math.hypot(x + 215, z + 315);
  if (northPondD < 40) {
    const pf = Math.cos((northPondD / 40) * (Math.PI * 0.5));
    const pondBed = 1.6 - pf * 1.6;
    h = h * (1 - pf * 0.78) + pondBed * (pf * 0.78);
  }

  // Gentle roadbed grading where roads run on dry land (outside deep rivers)
  const road = getRoadFactor(x, z);
  if (road > 0.1 && riverDist > 26 && h > WATER_LEVEL + 0.6) {
    const hAvg =
      (rawHills * 0.55 + (h - rawHills * 0.55)) * 0 + h; // subtle smoothing via neighbor average
    const hN =
      (fbm((x + 6) * 0.0028 + 10, z * 0.0028 + 10, 3) +
        fbm((x - 6) * 0.0028 + 10, z * 0.0028 + 10, 3) +
        fbm(x * 0.0028 + 10, (z + 6) * 0.0028 + 10, 3) +
        fbm(x * 0.0028 + 10, (z - 6) * 0.0028 + 10, 3)) *
      0.25;
    const roadFlat = h * 0.88 + (hN * 24 - 2.0) * 0.12;
    h = h * (1 - road * 0.35) + roadFlat * (road * 0.35);
    void hAvg;
  }

  // Flatten POI pads smoothly so structures sit cleanly on ground (skip offshore oil rig)
  for (const poi of POIS) {
    if (poi.type === 'oil_rig') continue;
    const d = Math.hypot(x - poi.x, z - poi.z);
    const outer = poi.radius + 26;
    if (d < outer) {
      const targetH = poi.padHeight ?? 8.5;
      const blend = d < poi.radius ? 1 : 1 - smoothstep((d - poi.radius) / 26);
      h = h * (1 - blend) + targetH * blend;
    }
  }

  // Carve deep Missile Silo shaft inside POI pad so 3 underground levels are cleanly open!
  const siloD = Math.hypot(x - MISSILE_SILO_POS.x, z - MISSILE_SILO_POS.z);
  if (siloD < MISSILE_SILO_POS.shaftRadius + 5) {
    const shaftFloor = MISSILE_SILO_POS.vaultHeight - 0.35;
    if (siloD <= MISSILE_SILO_POS.shaftRadius - 1.5) {
      h = shaftFloor;
    } else {
      const t = smoothstep((siloD - (MISSILE_SILO_POS.shaftRadius - 1.5)) / 6.5);
      h = shaftFloor * (1 - t) + MISSILE_SILO_POS.padHeight * t;
    }
  }

  return h;
}

// Terrain slope 0 (flat) .. 1 (vertical cliff)
export function getTerrainSlope(x: number, z: number): number {
  const eps = 2.0;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  const dx = (hR - hL) / (2 * eps);
  const dz = (hU - hD) / (2 * eps);
  const grad = Math.hypot(dx, dz);
  return grad / Math.sqrt(1 + grad * grad);
}

export interface WaterSurfaceInfo {
  hasWater: boolean;
  waterY: number;
  flowX: number;
  flowZ: number;
  frozen: boolean;
  depth: number;
  kind: 'ocean' | 'river' | 'creek' | 'lake' | 'swamp';
}

export function getWaterSurfaceAt(x: number, z: number): WaterSurfaceInfo {
  const groundH = getTerrainHeight(x, z);
  const frozen = z < -420;

  // 1. Elevated eastern alpine tarn & upper creek (before waterfall drop)
  const tarnD = Math.hypot(x - 392, z + 18);
  const eastCreek = getEastCreekDist(x, z);
  if ((tarnD < 36 || (eastCreek.dist < 8.5 && eastCreek.t <= 0.48)) && groundH < 11.4) {
    const waterY = tarnD < 36 ? 11.2 : 11.2 - eastCreek.t * 1.4;
    if (groundH < waterY) {
      return {
        hasWater: true,
        waterY,
        flowX: tarnD < 36 ? -0.15 : -0.95,
        flowZ: tarnD < 36 ? 0.05 : 0.25,
        frozen: false,
        depth: waterY - groundH,
        kind: tarnD < 36 ? 'lake' : 'creek',
      };
    }
  }
  if (eastCreek.dist < 8.5 && eastCreek.t > 0.48 && groundH < 2.2) {
    const waterY = Math.max(WATER_LEVEL, 2.0 - (eastCreek.t - 0.48) * 3.8);
    if (groundH < waterY) {
      return {
        hasWater: true,
        waterY,
        flowX: -0.95,
        flowZ: 0.12,
        frozen: false,
        depth: waterY - groundH,
        kind: 'creek',
      };
    }
  }

  // 2. Western forest creek
  const westCreek = getWestCreekDist(x, z);
  if (westCreek.dist < 7.2) {
    const waterY = Math.max(WATER_LEVEL, 2.1 - westCreek.t * 2.2);
    if (groundH < waterY) {
      return {
        hasWater: true,
        waterY,
        flowX: 0.94,
        flowZ: 0.18,
        frozen: false,
        depth: waterY - groundH,
        kind: 'creek',
      };
    }
  }

  // 3. Northern forest pond
  const northPondD = Math.hypot(x + 215, z + 315);
  if (northPondD < 30 && groundH < 2.1) {
    return {
      hasWater: true,
      waterY: 2.1,
      flowX: 0.2,
      flowZ: 0.1,
      frozen: false,
      depth: 2.1 - groundH,
      kind: 'lake',
    };
  }

  // 4. Swamp shallow pools
  const swamp = getSwampFactor(x, z);
  if (swamp > 0.28 && groundH < 0.22) {
    return {
      hasWater: true,
      waterY: 0.22,
      flowX: 0.03,
      flowZ: 0.02,
      frozen: false,
      depth: 0.22 - groundH,
      kind: 'swamp',
    };
  }

  // 5. Sea-level ocean, main river & southern lake (exclude Missile Silo deep shaft!)
  const siloD = Math.hypot(x - MISSILE_SILO_POS.x, z - MISSILE_SILO_POS.z);
  if (siloD > MISSILE_SILO_POS.shaftRadius + 6 && groundH < WATER_LEVEL) {
    const riverDist = Math.abs(x - getRiverCenterX(z));
    const lakeD = Math.hypot(x + 120, z - 520);
    const isRiver = riverDist < 28 && Math.abs(z) < WORLD_HALF_SIZE - 140;
    const isLake = lakeD < 82;
    return {
      hasWater: true,
      waterY: WATER_LEVEL,
      flowX: isRiver ? Math.cos(z * 0.0052) * 0.45 : 0.05,
      flowZ: isRiver ? 0.85 : 0.04,
      frozen: frozen && (isRiver || groundH > -4.0),
      depth: WATER_LEVEL - groundH,
      kind: isRiver ? 'river' : isLake ? 'lake' : 'ocean',
    };
  }

  return {
    hasWater: false,
    waterY: WATER_LEVEL,
    flowX: 0,
    flowZ: 0,
    frozen: false,
    depth: 0,
    kind: 'ocean',
  };
}

export function getBiome(x: number, z: number): BiomeType {
  // Keep missile silo shaft classified as snow/rock rather than ocean
  if (Math.hypot(x - MISSILE_SILO_POS.x, z - MISSILE_SILO_POS.z) < MISSILE_SILO_POS.shaftRadius + 8) {
    return 'snow';
  }
  const h = getTerrainHeight(x, z);
  if (h < WATER_LEVEL - 0.15) {
    return getSwampFactor(x, z) > 0.35 ? 'swamp' : 'ocean';
  }
  if (getSwampFactor(x, z) > 0.36 && h < 3.2) return 'swamp';
  if (h < 2.2) return 'beach';
  if (z < -420 || h > 29) return 'snow';
  if (z > 310 && x > 140 && getSwampFactor(x, z) < 0.2) return 'desert';
  if (h > 19.5 || getTerrainSlope(x, z) > 0.44) return 'mountain';
  if (getPlainsFactor(x, z) > 0.42 && getForestDensityAt(x, z) < 0.56) return 'plains';
  return 'forest';
}

export function isBuildableZone(x: number, z: number): boolean {
  const h = getTerrainHeight(x, z);
  if (h < WATER_LEVEL + 0.5) return false;
  if (getRoadFactor(x, z) > 0.15) return false;
  if (getTerrainSlope(x, z) > 0.22) return false;
  for (const poi of POIS) {
    if (Math.hypot(x - poi.x, z - poi.z) < poi.radius + 14) return false;
  }
  for (const mp of WORLD_MICRO_POIS) {
    if (Math.hypot(x - mp.x, z - mp.z) < mp.radius + 6) return false;
  }
  return true;
}

export function getZoneRadiation(x: number, z: number): number {
  let maxRad = 0;
  for (const poi of POIS) {
    if (poi.radiation <= 0) continue;
    const d = Math.hypot(x - poi.x, z - poi.z);
    if (d < poi.radius) {
      let intensity = poi.radiation * (1 - (d / poi.radius) * 0.45);
      // Missile Silo gets even higher radiation deep underground
      if (poi.type === 'missile_silo') {
        const curY = getTerrainHeight(x, z);
        if (curY < 6) intensity *= 1.35;
      } else if (poi.type === 'oil_rig' && d < 28) {
        intensity *= 1.3;
      }
      if (intensity > maxRad) maxRad = intensity;
    }
  }
  return maxRad;
}

export function isInSafeZone(x: number, z: number): boolean {
  for (const poi of POIS) {
    if (poi.safeZone && Math.hypot(x - poi.x, z - poi.z) <= poi.radius) {
      return true;
    }
  }
  return false;
}

export function getAmbientTemp(x: number, z: number, timeOfDay: number): number {
  const biome = getBiome(x, z);
  const dayWarmth = Math.sin(timeOfDay * Math.PI) * 10 - 5;
  let base = 18;
  if (biome === 'snow') base = -11;
  else if (biome === 'desert') base = 34;
  else if (biome === 'mountain') base = 7;
  else if (biome === 'ocean') base = 7;
  else if (biome === 'swamp') base = 15;
  else if (biome === 'plains') base = 20;
  else if (biome === 'beach') base = 21;
  return Math.round(base + dayWarmth);
}

export function getSpawnPoint(seedIndex: number): { x: number; y: number; z: number } {
  // Spawn along southern/south-western coast near beginner resources & Outpost
  const candidates = [
    { x: -160, z: 460 },
    { x: 40, z: 430 },
    { x: -340, z: 390 },
    { x: 250, z: 540 },
    { x: -245, z: 615 },
    { x: -70, z: 620 },
  ];
  const pt = candidates[seedIndex % candidates.length];
  const y = Math.max(WATER_LEVEL + 1.2, getTerrainHeight(pt.x, pt.z)) + 0.15;
  return { x: pt.x, y, z: pt.z };
}

export const BRIDGE_CENTER = { x: getRiverCenterX(45), z: 45, width: 9, length: 56 };
export const BRIDGE_NORTH = { x: getRiverCenterX(-360), z: -360, width: 9, length: 56 };
