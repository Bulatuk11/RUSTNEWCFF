import { BUILDING_CONFIG } from './items.ts';
import type { StructureState } from './types.ts';
import {
  BRIDGE_CENTER,
  BRIDGE_NORTH,
  fbm,
  getBiome,
  getForestDensityAt,
  getPlainsFactor,
  getRoadFactor,
  getSwampFactor,
  getTerrainHeight,
  getTerrainSlope,
  getWaterSurfaceAt,
  GRID_SIZE,
  isBuildableZone,
  MISSILE_SILO_POS,
  OIL_RIG_POS,
  POIS,
  ROAD_SEGMENTS,
  WALL_HEIGHT,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_MICRO_POIS,
} from './world.ts';

export type ColliderMaterial = 'metal' | 'stone' | 'wood' | 'terrain';

export interface AabbCollider {
  kind: 'aabb';
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  blocksMovement: boolean;
  blocksSight: boolean;
  material: ColliderMaterial;
}

export interface ObbCollider {
  kind: 'obb';
  id: string;
  x: number;
  yMin: number;
  yMax: number;
  z: number;
  rotY: number;
  hx: number;
  hz: number;
  blocksMovement: boolean;
  blocksSight: boolean;
  material: ColliderMaterial;
}

export interface CylCollider {
  kind: 'cyl';
  id: string;
  x: number;
  yMin: number;
  yMax: number;
  z: number;
  r: number;
  blocksMovement: boolean;
  blocksSight: boolean;
  material: ColliderMaterial;
}

export type AnyWorldCollider = AabbCollider | ObbCollider | CylCollider;

function obbBounds(c: ObbCollider): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const cos = Math.abs(Math.cos(c.rotY));
  const sin = Math.abs(Math.sin(c.rotY));
  const ex = c.hx * cos + c.hz * sin;
  const ez = c.hx * sin + c.hz * cos;
  return { minX: c.x - ex, maxX: c.x + ex, minZ: c.z - ez, maxZ: c.z + ez };
}

export function getColliderBoundsXZ(c: AnyWorldCollider): { minX: number; maxX: number; minZ: number; maxZ: number } {
  if (c.kind === 'aabb') return c;
  if (c.kind === 'cyl') return { minX: c.x - c.r, maxX: c.x + c.r, minZ: c.z - c.r, maxZ: c.z + c.r };
  return obbBounds(c);
}

/**
 * Spatial Hash Grid (XZ) for fast broadphase obstacle queries and 2D DDA ray traversal.
 */
export class SpatialHashGrid<T extends { id: string }> {
  private readonly cellSize: number;
  private cells = new Map<string, T[]>();
  private itemCells = new Map<string, string[]>();

  constructor(cellSize = 16) {
    this.cellSize = cellSize;
  }

  public clear() {
    this.cells.clear();
    this.itemCells.clear();
  }

  public insert(item: T, minX: number, maxX: number, minZ: number, maxZ: number) {
    if (this.itemCells.has(item.id)) this.remove(item.id);
    const gx0 = Math.floor(minX / this.cellSize);
    const gx1 = Math.floor(maxX / this.cellSize);
    const gz0 = Math.floor(minZ / this.cellSize);
    const gz1 = Math.floor(maxZ / this.cellSize);
    const keys: string[] = [];
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = `${gx},${gz}`;
        let list = this.cells.get(key);
        if (!list) {
          list = [];
          this.cells.set(key, list);
        }
        list.push(item);
        keys.push(key);
      }
    }
    this.itemCells.set(item.id, keys);
  }

  public remove(id: string) {
    const keys = this.itemCells.get(id);
    if (!keys) return;
    for (const key of keys) {
      const list = this.cells.get(key);
      if (!list) continue;
      const next = list.filter((it) => it.id !== id);
      if (next.length === 0) this.cells.delete(key);
      else this.cells.set(key, next);
    }
    this.itemCells.delete(id);
  }

  public queryRadius(x: number, z: number, radius: number): T[] {
    const gx0 = Math.floor((x - radius) / this.cellSize);
    const gx1 = Math.floor((x + radius) / this.cellSize);
    const gz0 = Math.floor((z - radius) / this.cellSize);
    const gz1 = Math.floor((z + radius) / this.cellSize);
    const out: T[] = [];
    const seen = new Set<string>();
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const list = this.cells.get(`${gx},${gz}`);
        if (!list) continue;
        for (const it of list) {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            out.push(it);
          }
        }
      }
    }
    return out;
  }

  public queryRay(ox: number, oz: number, dx: number, dz: number, maxDist: number, pad = 2.0): T[] {
    const out: T[] = [];
    const seen = new Set<string>();
    const cs = this.cellSize;
    const x0 = ox - Math.sign(dx || 1) * pad;
    const z0 = oz - Math.sign(dz || 1) * pad;
    const endX = ox + dx * maxDist;
    const endZ = oz + dz * maxDist;

    let gx = Math.floor(x0 / cs);
    let gz = Math.floor(z0 / cs);
    const endGx = Math.floor(endX / cs);
    const endGz = Math.floor(endZ / cs);

    const pushCell = (cx: number, cz: number) => {
      for (let oxOff = -1; oxOff <= 1; oxOff++) {
        for (let ozOff = -1; ozOff <= 1; ozOff++) {
          const list = this.cells.get(`${cx + oxOff},${cz + ozOff}`);
          if (!list) continue;
          for (const it of list) {
            if (!seen.has(it.id)) {
              seen.add(it.id);
              out.push(it);
            }
          }
        }
      }
    };

    if (Math.hypot(dx, dz) < 1e-5 || (gx === endGx && gz === endGz)) {
      pushCell(gx, gz);
      return out;
    }

    const stepX = dx >= 0 ? 1 : -1;
    const stepZ = dz >= 0 ? 1 : -1;
    const tDeltaX = Math.abs(dx) > 1e-6 ? cs / Math.abs(dx) : 1e9;
    const tDeltaZ = Math.abs(dz) > 1e-6 ? cs / Math.abs(dz) : 1e9;
    const nextBoundX = (gx + (stepX > 0 ? 1 : 0)) * cs;
    const nextBoundZ = (gz + (stepZ > 0 ? 1 : 0)) * cs;
    let tMaxX = Math.abs(dx) > 1e-6 ? (nextBoundX - x0) / dx : 1e9;
    let tMaxZ = Math.abs(dz) > 1e-6 ? (nextBoundZ - z0) / dz : 1e9;
    if (tMaxX < 0) tMaxX = 0;
    if (tMaxZ < 0) tMaxZ = 0;

    const maxSteps = Math.min(240, Math.abs(endGx - gx) + Math.abs(endGz - gz) + 4);
    for (let s = 0; s <= maxSteps; s++) {
      pushCell(gx, gz);
      if (gx === endGx && gz === endGz) break;
      if (tMaxX < tMaxZ) {
        tMaxX += tDeltaX;
        gx += stepX;
      } else {
        tMaxZ += tDeltaZ;
        gz += stepZ;
      }
    }
    return out;
  }
}

function localOffsetToWorld(
  cx: number,
  cz: number,
  rotY: number,
  lx: number,
  lz: number,
): { x: number; z: number } {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return {
    x: cx + lx * c + lz * s,
    z: cz - lx * s + lz * c,
  };
}

function tierToColliderMat(tier: StructureState['tier']): ColliderMaterial {
  if (tier === 'metal' || tier === 'armored') return 'metal';
  if (tier === 'stone') return 'stone';
  return 'wood';
}

/**
 * Produces accurate physical OBB sub-boxes for every building piece / deployable.
 * Doorways leave the central portal open for players, NPCs, LoS & bullets,
 * while wall jambs, lintels, closed doors, closed shutters, roofs, and foundations block cleanly.
 */
export function getStructureColliderBoxes(s: StructureState): ObbCollider[] {
  const mat = tierToColliderMat(s.tier);
  const out: ObbCollider[] = [];

  const pushLocal = (
    suffix: string,
    lx: number,
    lz: number,
    yMin: number,
    yMax: number,
    hx: number,
    hz: number,
    rotOffset = 0,
    blocksMovement = true,
    blocksSight = true,
  ) => {
    const wp = localOffsetToWorld(s.x, s.z, s.rotY, lx, lz);
    out.push({
      kind: 'obb',
      id: `${s.id}:${suffix}`,
      x: wp.x,
      yMin,
      yMax,
      z: wp.z,
      rotY: s.rotY + rotOffset,
      hx,
      hz,
      blocksMovement,
      blocksSight,
      material: mat,
    });
  };

  switch (s.type) {
    case 'foundation':
      pushLocal('base', 0, 0, s.y - 0.1, s.y + 0.72, 2.0, 2.0);
      break;
    case 'triangle_foundation':
      pushLocal('tri_base', 0, -0.35, s.y - 0.1, s.y + 0.72, 1.85, 1.45);
      break;
    case 'ceiling':
      pushLocal('ceil', 0, 0, s.y - 0.05, s.y + 0.3, 2.02, 2.02);
      break;
    case 'triangle_ceiling':
      pushLocal('tri_ceil', 0, -0.35, s.y - 0.05, s.y + 0.3, 1.85, 1.45);
      break;
    case 'roof':
      // Approximate pitched gable/sloped roof volume cleanly without hollowing out cover
      pushLocal('roof_low', 0, 0, s.y, s.y + 1.05, 2.02, 1.95);
      pushLocal('roof_mid', 0, 0, s.y + 1.05, s.y + 1.85, 2.02, 1.1);
      pushLocal('roof_ridge', 0, 0, s.y + 1.85, s.y + 2.35, 2.02, 0.45);
      break;
    case 'triangle_roof':
      pushLocal('tri_roof_low', 0, -0.3, s.y, s.y + 1.15, 1.75, 1.35);
      pushLocal('tri_roof_top', 0, -0.3, s.y + 1.15, s.y + 1.95, 0.95, 0.75);
      break;
    case 'hatch':
      if (!s.isOpen) {
        pushLocal('hatch_closed', 0, 0, s.y - 0.04, s.y + 0.28, 2.0, 2.0);
      } else {
        pushLocal('hatch_n', 0, -1.4, s.y - 0.04, s.y + 0.28, 2.0, 0.6);
        pushLocal('hatch_s', 0, 1.4, s.y - 0.04, s.y + 0.28, 2.0, 0.6);
        pushLocal('hatch_w', -1.4, 0, s.y - 0.04, s.y + 0.28, 0.6, 0.8);
        pushLocal('hatch_e', 1.4, 0, s.y - 0.04, s.y + 0.28, 0.6, 0.8);
      }
      break;
    case 'balcony':
      pushLocal('bal_floor', 0, 0, s.y - 0.04, s.y + 0.26, 2.02, 1.04);
      pushLocal('bal_front', 0, 0.98, s.y + 0.26, s.y + 1.14, 2.02, 0.1, 0, true, false);
      pushLocal('bal_l', -1.94, 0, s.y + 0.26, s.y + 1.14, 0.1, 1.02, 0, true, false);
      pushLocal('bal_r', 1.94, 0, s.y + 0.26, s.y + 1.14, 0.1, 1.02, 0, true, false);
      break;
    case 'wall':
    case 'triangle_wall':
      pushLocal('wall', 0, 0, s.y, s.y + WALL_HEIGHT, 2.02, 0.2);
      break;
    case 'low_wall':
      pushLocal('low_wall', 0, 0, s.y, s.y + WALL_HEIGHT * 0.5, 2.02, 0.2);
      break;
    case 'high_wall':
      pushLocal('high_wall', 0, 0, s.y, s.y + WALL_HEIGHT * 1.45, 2.04, 0.24);
      break;
    case 'doorway':
      // Open doorway center [-0.69..+0.69, 0..2.38] lets characters & rays pass cleanly
      pushLocal('dw_l', -1.36, 0, s.y, s.y + WALL_HEIGHT, 0.66, 0.2);
      pushLocal('dw_r', 1.36, 0, s.y, s.y + WALL_HEIGHT, 0.66, 0.2);
      pushLocal('dw_top', 0, 0, s.y + 2.38, s.y + WALL_HEIGHT, 0.72, 0.2);
      break;
    case 'window_wall':
      pushLocal('ww_l', -1.44, 0, s.y, s.y + WALL_HEIGHT, 0.58, 0.2);
      pushLocal('ww_r', 1.44, 0, s.y, s.y + WALL_HEIGHT, 0.58, 0.2);
      pushLocal('ww_sill', 0, 0, s.y, s.y + 1.05, 0.88, 0.2);
      pushLocal('ww_top', 0, 0, s.y + 2.25, s.y + WALL_HEIGHT, 0.88, 0.2);
      break;
    case 'door':
      if (!s.isOpen) {
        pushLocal('door_closed', 0, 0, s.y, s.y + 2.48, 0.72, 0.14);
      } else {
        // Swung open into interior
        pushLocal('door_open', -0.68, -0.68, s.y, s.y + 2.48, 0.12, 0.68);
      }
      break;
    case 'double_door':
      if (!s.isOpen) {
        pushLocal('ddoor_closed', 0, 0, s.y, s.y + 2.48, 1.18, 0.14);
      } else {
        pushLocal('ddoor_open_l', -1.14, -0.58, s.y, s.y + 2.48, 0.12, 0.58);
        pushLocal('ddoor_open_r', 1.14, -0.58, s.y, s.y + 2.48, 0.12, 0.58);
      }
      break;
    case 'shutter':
      if (!s.isOpen) {
        pushLocal('shutter_closed', 0, 0, s.y + 1.04, s.y + 2.26, 0.86, 0.12);
      }
      break;
    case 'pillar':
      pushLocal('pillar', 0, 0, s.y, s.y + WALL_HEIGHT, 0.24, 0.24);
      break;
    case 'stairs':
    case 'stairs_frame':
      // Stepped ramp blocks movement under underside / side rails without blocking climbable open stair face
      pushLocal('stair_lo', 0, -1.2, s.y, s.y + 1.0, 1.9, 0.7, 0, true, false);
      pushLocal('stair_mid', 0, 0, s.y, s.y + 1.95, 1.9, 0.7, 0, true, true);
      pushLocal('stair_hi', 0, 1.2, s.y + 1.6, s.y + 3.0, 1.9, 0.7, 0, true, true);
      break;
    case 'sleeping_bag':
      break;
    case 'wood_chest':
      pushLocal('chest', 0, 0, s.y, s.y + 0.84, 0.65, 0.42, 0, true, false);
      break;
    case 'tool_cupboard':
      pushLocal('tc', 0, 0, s.y, s.y + 1.85, 0.46, 0.36);
      break;
    case 'furnace':
      pushLocal('furnace', 0, 0, s.y, s.y + 1.5, 0.56, 0.56);
      break;
    case 'refinery':
      pushLocal('refinery', 0, 0, s.y, s.y + 2.15, 1.08, 0.8);
      break;
    case 'workbench_1':
    case 'workbench_2':
    case 'research_table':
      pushLocal('bench', 0, 0, s.y, s.y + 1.18, 0.9, 0.48, 0, true, false);
      break;
    default:
      if (BUILDING_CONFIG[s.type]) {
        pushLocal('default', 0, 0, s.y, s.y + 1.4, 0.65, 0.65);
      }
      break;
  }

  return out;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function isNearMonument(x: number, z: number, extraPad = 10): boolean {
  for (const poi of POIS) {
    if (Math.hypot(x - poi.x, z - poi.z) < poi.radius + extraPad) return true;
  }
  return false;
}

function isNearMicroPoi(x: number, z: number, extraPad = 4): boolean {
  for (const mp of WORLD_MICRO_POIS) {
    if (Math.hypot(x - mp.x, z - mp.z) < mp.radius + extraPad) return true;
  }
  return false;
}

/**
 * Generates deterministic static physical colliders matching client monuments.ts,
 * bridges, WORLD_MICRO_POIS, boulders, trees, roadside cars, and fences.
 */
export function buildStaticWorldColliders(): AnyWorldCollider[] {
  const list: AnyWorldCollider[] = [];
  let seq = 0;

  const pushAabb = (
    prefix: string,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    material: ColliderMaterial = 'metal',
    blocksSight = true,
  ) => {
    list.push({
      kind: 'aabb',
      id: `${prefix}_${seq++}`,
      minX: Math.min(minX, maxX),
      maxX: Math.max(minX, maxX),
      minY: Math.min(minY, maxY),
      maxY: Math.max(minY, maxY),
      minZ: Math.min(minZ, maxZ),
      maxZ: Math.max(minZ, maxZ),
      blocksMovement: true,
      blocksSight,
      material,
    });
  };

  const pushObb = (
    prefix: string,
    x: number,
    yMin: number,
    yMax: number,
    z: number,
    rotY: number,
    hx: number,
    hz: number,
    material: ColliderMaterial = 'stone',
    blocksSight = true,
  ) => {
    list.push({
      kind: 'obb',
      id: `${prefix}_${seq++}`,
      x,
      yMin,
      yMax,
      z,
      rotY,
      hx,
      hz,
      blocksMovement: true,
      blocksSight,
      material,
    });
  };

  const pushCyl = (
    prefix: string,
    x: number,
    yMin: number,
    yMax: number,
    z: number,
    r: number,
    material: ColliderMaterial = 'stone',
    blocksSight = true,
  ) => {
    list.push({
      kind: 'cyl',
      id: `${prefix}_${seq++}`,
      x,
      yMin,
      yMax,
      z,
      r,
      blocksMovement: true,
      blocksSight,
      material,
    });
  };

  // 1. Bridges
  for (const [id, b] of [
    ['bridge_c', BRIDGE_CENTER],
    ['bridge_n', BRIDGE_NORTH],
  ] as const) {
    const by = Math.max(2.6, getTerrainHeight(b.x - b.length * 0.48, b.z) + 0.35);
    pushAabb(id, b.x - b.length * 0.5, b.x + b.length * 0.5, by - 0.28, by + 0.28, b.z - b.width * 0.5, b.z + b.width * 0.5, 'stone');
    for (const sz of [-b.width * 0.48, b.width * 0.48]) {
      pushAabb(id, b.x - b.length * 0.5, b.x + b.length * 0.5, by + 0.28, by + 1.28, b.z + sz - 0.14, b.z + sz + 0.14, 'metal', false);
    }
  }

  // 2. POIs & Monuments (mirrors monuments.ts solid colliders)
  for (const poi of POIS) {
    const py = poi.padHeight ?? getTerrainHeight(poi.x, poi.z);
    const px = poi.x;
    const pz = poi.z;
    const addPoiBox = (
      w: number,
      h: number,
      d: number,
      ox: number,
      oy: number,
      oz: number,
      material: ColliderMaterial = 'stone',
      rotY = 0,
      blocksSight = true,
    ) => {
      if (rotY) {
        pushObb(poi.id, px + ox, py + oy, py + oy + h, pz + oz, rotY, w * 0.5, d * 0.5, material, blocksSight);
      } else {
        pushAabb(
          poi.id,
          px + ox - w * 0.5,
          px + ox + w * 0.5,
          py + oy,
          py + oy + h,
          pz + oz - d * 0.5,
          pz + oz + d * 0.5,
          material,
          blocksSight,
        );
      }
    };

    switch (poi.type) {
      case 'outpost': {
        for (let i = 0; i < 12; i++) {
          if (i === 0 || i === 6) continue;
          const ang = (i / 12) * Math.PI * 2;
          addPoiBox(14, 3.6, 0.55, Math.cos(ang) * 32, 0, Math.sin(ang) * 32, 'wood', -ang + Math.PI / 2);
        }
        for (const [bx, bz] of [
          [-8, -4],
          [8, 5],
          [-10, 12],
        ]) {
          addPoiBox(5.6, 2.9, 3.8, bx, 0.25, bz, 'metal');
        }
        addPoiBox(3.4, 7.5, 3.4, 18, 0.25, -16, 'wood');
        break;
      }
      case 'bandit_camp': {
        for (const [cx, cz] of [
          [-12, -10],
          [10, -10],
          [0, 12],
        ]) {
          addPoiBox(7.2, 3.2, 5.8, cx, 0.25, cz, 'wood');
        }
        addPoiBox(9.5, 4.0, 8.0, 0, 0.25, -1, 'metal');
        break;
      }
      case 'fishing_village': {
        for (const [fx, fz] of [
          [-9, -6],
          [9, -5],
        ]) {
          addPoiBox(5.8, 2.8, 5.2, fx, 0.4, fz, 'wood');
        }
        break;
      }
      case 'supermarket': {
        addPoiBox(22, 4.6, 0.5, 0, 0.25, -8, 'stone');
        addPoiBox(0.5, 4.6, 15, -11, 0.25, -0.5, 'stone');
        addPoiBox(0.5, 4.6, 15, 11, 0.25, -0.5, 'stone');
        addPoiBox(6, 4.6, 0.5, -8, 0.25, 7, 'stone');
        addPoiBox(6, 4.6, 0.5, 8, 0.25, 7, 'stone');
        addPoiBox(23.2, 0.45, 16.2, 0, 4.85, -0.5, 'metal');
        for (const sx of [-5.5, 0, 5.5]) addPoiBox(1.2, 1.8, 6.5, sx, 0.25, -1, 'wood');
        addPoiBox(0.5, 4.4, 6.5, 5.2, 0.25, -4.5, 'metal');
        break;
      }
      case 'mining_outpost':
        addPoiBox(14, 5.5, 10, -5, 0.25, -4, 'metal');
        addPoiBox(5, 6.5, 5, 11, 0.25, 3, 'metal');
        break;
      case 'junkyard': {
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          const dist = 12 + (i % 3) * 5;
          addPoiBox(5.8, 2.6, 2.5, Math.cos(ang) * dist, 0.25, Math.sin(ang) * dist, 'metal', ang * 0.7);
        }
        addPoiBox(2.2, 13, 2.2, 0, 0.25, 0, 'metal');
        break;
      }
      case 'satellite_dish':
        addPoiBox(7.5, 11, 7.5, 0, 0.25, -8, 'stone');
        addPoiBox(8.5, 3.4, 6.2, 10, 0.25, 10, 'metal');
        break;
      case 'sewer_branch':
        for (const [pxo, pzo] of [
          [-12, -10],
          [12, -10],
        ]) {
          addPoiBox(16, 4.8, 4.8, pxo, 0, pzo, 'stone');
        }
        addPoiBox(12, 4.4, 10, 0, 0.25, 10, 'stone');
        break;
      case 'harbor':
        for (let i = 0; i < 6; i++) addPoiBox(6.6, 2.8, 2.6, -18 + (i % 3) * 12, 0.25, i >= 3 ? 8 : -10, 'metal');
        for (const cx of [-4, 4]) addPoiBox(1.2, 15, 1.2, cx, 0.25, 0, 'metal');
        addPoiBox(14, 5.2, 10, 18, 0.25, -4, 'metal');
        break;
      case 'lighthouse':
        pushCyl(poi.id, px, py, py + 5.5, pz, 4.6, 'stone');
        pushCyl(poi.id, px, py + 5.5, py + 20, pz, 3.3, 'stone');
        addPoiBox(6.8, 3.0, 5.4, 9, 0.25, 4, 'wood');
        break;
      case 'water_treatment':
        for (const tx of [-18, -4]) pushCyl(poi.id, px + tx, py, py + 4.5, pz - 12, 6.0, 'stone');
        addPoiBox(20, 7.5, 14, 14, 0.25, 6, 'stone');
        addPoiBox(10, 11, 8, -14, 0.25, 14, 'metal');
        break;
      case 'power_plant':
        for (const cx of [-18, 2]) pushCyl(poi.id, px + cx, py, py + 21, pz - 14, 7.0, 'stone');
        addPoiBox(24, 8.5, 14, 12, 0.25, 12, 'metal');
        for (const rx of [-18, -12, -6]) addPoiBox(3.0, 4.2, 3.0, rx, 0.25, 14, 'metal');
        break;
      case 'train_yard':
        addPoiBox(12, 3.6, 3.2, -14, 0.3, -12, 'metal');
        addPoiBox(12, 3.6, 3.2, 10, 0.3, 0, 'metal');
        addPoiBox(12, 3.6, 3.2, -8, 0.3, 12, 'metal');
        addPoiBox(14, 8.0, 12, 18, 0.25, -14, 'stone');
        break;
      case 'airfield':
        for (const hx of [-26, 0, 26]) {
          addPoiBox(0.6, 6.8, 18, hx - 7.5, 0.25, -14, 'metal');
          addPoiBox(0.6, 6.8, 18, hx + 7.5, 0.25, -14, 'metal');
          addPoiBox(15.6, 0.6, 18.4, hx, 7.05, -14, 'metal');
        }
        addPoiBox(7.5, 16, 7.5, -36, 0.25, 4, 'stone');
        addPoiBox(10.0, 3.4, 10.0, -36, 16.25, 4, 'metal');
        break;
      case 'excavator':
        addPoiBox(16, 10, 14, 0, 0.25, 0, 'metal');
        addPoiBox(2.4, 15, 2.4, -4, 10.5, 0, 'metal');
        break;
      case 'military_base':
        addPoiBox(16, 4.5, 12, -16, 0.25, -12, 'stone');
        addPoiBox(16, 4.5, 12, 16, 0.25, -12, 'metal');
        addPoiBox(18, 5.2, 13, 0, 0.25, 14, 'stone');
        addPoiBox(4.0, 12, 4.0, 0, 0.25, -20, 'metal');
        break;
      case 'arctic_research':
        for (const [ax, az] of [
          [-12, -8],
          [12, -8],
          [0, 10],
        ]) {
          addPoiBox(11, 3.8, 8, ax, 1.4, az, 'metal');
        }
        break;
      case 'underground_bunker':
        addPoiBox(24, 5.5, 22, 0, 0.25, -4, 'stone');
        addPoiBox(6.5, 3.8, 9.0, 0, 0.25, 11, 'metal');
        break;
      case 'launch_site':
        addPoiBox(30, 15, 20, -22, 0.25, -14, 'stone');
        addPoiBox(8.5, 34, 8.5, 24, 0.25, -10, 'metal');
        pushCyl(poi.id, px + 14, py, py + 28, pz - 10, 3.2, 'metal');
        addPoiBox(14, 5.5, 12, 0, 0.25, 22, 'metal');
        break;
      case 'missile_silo': {
        const surfaceY = MISSILE_SILO_POS.padHeight;
        const midY = MISSILE_SILO_POS.midHeight;
        const vaultY = MISSILE_SILO_POS.vaultHeight;
        const addAbs = (w: number, h: number, d: number, ax: number, ayBottom: number, az: number, mat: ColliderMaterial = 'stone') => {
          pushAabb('silo', ax - w * 0.5, ax + w * 0.5, ayBottom, ayBottom + h, az - d * 0.5, az + d * 0.5, mat);
        };
        // Surface collar & bunker pads
        addAbs(40, 0.6, 12, px, surfaceY - 0.5, pz - 19, 'stone');
        addAbs(40, 0.6, 12, px, surfaceY - 0.5, pz + 19, 'stone');
        addAbs(12, 0.6, 26, px - 19, surfaceY - 0.5, pz, 'stone');
        addAbs(12, 0.6, 26, px + 19, surfaceY - 0.5, pz, 'stone');
        addAbs(10.4, 0.5, 5.6, px - 8.1, surfaceY - 0.45, pz, 'metal');
        addAbs(8, 3.6, 8, px + 18, surfaceY + 0.1, pz - 18, 'metal');
        addAbs(1.2, 2.2, 34, px + 26, surfaceY + 0.1, pz);
        addAbs(34, 2.2, 1.2, px, surfaceY + 0.1, pz - 26);
        // Shaft walls
        addAbs(30, 31, 1.2, px, vaultY - 0.5, pz - 14.2);
        addAbs(30, 31, 1.2, px, vaultY - 0.5, pz + 14.2);
        addAbs(1.2, 31, 28, px + 14.2, vaultY - 0.5, pz);
        addAbs(1.2, 31, 11, px - 14.2, vaultY - 0.5, pz - 8.5);
        addAbs(1.2, 31, 11, px - 14.2, vaultY - 0.5, pz + 8.5);
        addAbs(1.2, 24, 6.2, px - 14.2, vaultY + 6.5, pz);
        // Mid Gallery Deck slabs (block vertical shots between mid & vault / surface!)
        addAbs(27, 0.5, 10.5, px, midY - 0.5, pz - 8.5, 'metal');
        addAbs(27, 0.5, 10.5, px, midY - 0.5, pz + 8.5, 'metal');
        addAbs(10.5, 0.5, 7.0, px - 8.5, midY - 0.5, pz, 'metal');
        addAbs(10.5, 0.5, 7.0, px + 8.5, midY - 0.5, pz, 'metal');
        // Vault Level Floor
        addAbs(30, 0.8, 30, px, vaultY - 0.8, pz, 'stone');
        // Missile cylinder
        pushCyl('silo_missile', px + 6.5, vaultY, vaultY + 23, pz + 8.5, 1.85, 'metal');
        // Red Vault Room
        addAbs(8.0, 0.5, 11.0, px + 10.2, vaultY + 4.2, pz, 'metal');
        addAbs(8.0, 4.2, 0.6, px + 10.2, vaultY, pz - 5.2, 'metal');
        addAbs(8.0, 4.2, 0.6, px + 10.2, vaultY, pz + 5.2, 'metal');
        addAbs(0.6, 4.2, 3.8, px + 6.4, vaultY, pz - 3.3, 'metal');
        addAbs(0.6, 4.2, 3.8, px + 6.4, vaultY, pz + 3.3, 'metal');
        addAbs(0.6, 1.3, 3.0, px + 6.4, vaultY + 2.9, pz, 'metal');
        // Exit vestibule
        addAbs(8.5, 4.0, 0.6, px - 19.5, surfaceY, pz - 3.0, 'metal');
        addAbs(8.5, 4.0, 0.6, px - 19.5, surfaceY, pz + 3.0, 'metal');
        addAbs(8.5, 0.6, 6.6, px - 19.5, surfaceY + 3.8, pz, 'metal');
        addAbs(0.6, 4.0, 2.0, px - 23.5, surfaceY, pz - 2.2, 'metal');
        addAbs(0.6, 4.0, 2.0, px - 23.5, surfaceY, pz + 2.2, 'metal');
        break;
      }
      case 'oil_rig': {
        const dockY = OIL_RIG_POS.dockY;
        const d1Y = OIL_RIG_POS.deck1Y;
        const d2Y = OIL_RIG_POS.deck2Y;
        const d3Y = OIL_RIG_POS.deck3Y;
        const heliY = OIL_RIG_POS.heliY;
        const hPadX = OIL_RIG_POS.heliPadX;
        const hPadZ = OIL_RIG_POS.heliPadZ;

        const addDeck = (xMin: number, xMax: number, zMin: number, zMax: number, topY: number, th = 0.45) => {
          pushAabb('oilrig', xMin, xMax, topY - th, topY, zMin, zMax, 'metal');
        };
        const addRigWall = (x1: number, z1: number, x2: number, z2: number, baseY: number, h = 3.5, th = 0.35) => {
          const cx = (x1 + x2) * 0.5;
          const cz = (z1 + z2) * 0.5;
          const hw = Math.max(th, Math.abs(x2 - x1)) * 0.5;
          const hd = Math.max(th, Math.abs(z2 - z1)) * 0.5;
          pushAabb('oilrig', cx - hw, cx + hw, baseY, baseY + h, cz - hd, cz + hd, 'metal');
        };

        // 4 Steel Legs
        for (const lx of [-15.5, 15.5]) {
          for (const lz of [-15.5, 15.5]) {
            pushCyl('oilrig', px + lx, -15, 17.5, pz + lz, 1.7, 'metal');
          }
        }
        // Dock + Decks (block vertical shooting/LoS through decks)
        addDeck(px - 28, px - 14, pz - 11, pz + 11, dockY);
        addDeck(px - 19, px + 19, pz - 13.5, pz + 19, d1Y);
        addDeck(px - 9.5, px + 19, pz - 19, pz - 13.5, d1Y);
        addDeck(px - 19, px + 19, pz - 13.5, pz + 13.8, d2Y);
        addDeck(px - 9.8, px + 19, pz - 19, pz - 13.5, d2Y);
        addDeck(px - 19, px + 9.2, pz + 13.8, pz + 19, d2Y);
        addDeck(px - 18, px + 18, pz - 18, pz + 13.8, d3Y);
        addDeck(px - 18, px + 9.2, pz + 13.8, pz + 18, d3Y);
        addDeck(hPadX - 9, hPadX + 9, hPadZ - 9, hPadZ + 9, heliY);

        // Deck 1 Containers + Fuse Room
        pushAabb('oilrig', px - 16.2, px - 9.8, d1Y, d1Y + 2.9, pz + 2.6, pz + 5.4, 'metal');
        pushAabb('oilrig', px - 4.2, px + 0.2, d1Y, d1Y + 2.2, pz + 10.8, pz + 13.2, 'metal');
        addRigWall(px + 7.5, pz + 7.5, px + 7.5, pz + 15.8, d1Y, 3.4);
        addRigWall(px + 15.8, pz + 7.5, px + 15.8, pz + 15.8, d1Y, 3.4);
        addRigWall(px + 7.5, pz + 15.8, px + 15.8, pz + 15.8, d1Y, 3.4);
        addRigWall(px + 7.5, pz + 7.5, px + 10.0, pz + 7.5, d1Y, 3.4);
        addRigWall(px + 13.0, pz + 7.5, px + 15.8, pz + 7.5, d1Y, 3.4);

        // Deck 2 Lab Room, Security Room, Containers & Tanks
        addRigWall(px - 16, pz - 10, px - 7.5, pz - 10, d2Y, 3.5);
        addRigWall(px - 16, pz - 2, px - 7.5, pz - 2, d2Y, 3.5);
        addRigWall(px - 16, pz - 10, px - 16, pz - 2, d2Y, 3.5);
        addRigWall(px - 7.5, pz - 10, px - 7.5, pz - 7.45, d2Y, 3.5);
        addRigWall(px - 7.5, pz - 4.55, px - 7.5, pz - 2, d2Y, 3.5);
        addDeck(px - 16.2, px - 7.3, pz - 10.2, pz - 1.8, d2Y + 3.6, 0.25);

        addRigWall(px + 7.5, pz - 10, px + 16, pz - 10, d2Y, 3.5);
        addRigWall(px + 7.5, pz - 2, px + 16, pz - 2, d2Y, 3.5);
        addRigWall(px + 16, pz - 10, px + 16, pz - 2, d2Y, 3.5);
        addRigWall(px + 7.5, pz - 10, px + 7.5, pz - 7.45, d2Y, 3.5);
        addRigWall(px + 7.5, pz - 4.55, px + 7.5, pz - 2, d2Y, 3.5);
        addDeck(px + 7.3, px + 16.2, pz - 10.2, pz - 1.8, d2Y + 3.6, 0.25);

        pushAabb('oilrig', px - 4.9, px + 0.9, d2Y, d2Y + 2.8, pz + 5.65, pz + 8.35, 'metal');
        pushAabb('oilrig', px + 7.4, px + 12.6, d2Y, d2Y + 2.8, pz + 6.1, pz + 8.9, 'metal');

        // Deck 3 Red Vault, Control Cabin, Tanks, Derricks, Crane
        addRigWall(px + 5.5, pz + 4, px + 15, pz + 4, d3Y, 3.6);
        addRigWall(px + 5.5, pz + 13, px + 15, pz + 13, d3Y, 3.6);
        addRigWall(px + 15, pz + 4, px + 15, pz + 13, d3Y, 3.6);
        addRigWall(px + 5.5, pz + 4, px + 5.5, pz + 6.55, d3Y, 3.6);
        addRigWall(px + 5.5, pz + 9.45, px + 5.5, pz + 13, d3Y, 3.6);
        addDeck(px + 5.3, px + 15.2, pz + 3.8, pz + 13.2, d3Y + 3.7, 0.3);

        addRigWall(px - 15.5, pz - 13, px - 6.5, pz - 13, d3Y, 3.4);
        addRigWall(px - 15.5, pz - 13, px - 15.5, pz - 5.5, d3Y, 3.4);
        addDeck(px - 15.7, px - 6.3, pz - 13.2, pz - 5.3, d3Y + 3.5, 0.25);

        pushCyl('oilrig', px - 12.5, d3Y, d3Y + 3.4, pz + 11.5, 2.3, 'metal');
        pushCyl('oilrig', px - 6.5, d3Y, d3Y + 3.4, pz + 11.5, 2.3, 'metal');
        pushAabb('oilrig', px - 3.2, px + 2.2, d3Y, d3Y + 3.1, pz + 10.7, pz + 13.7, 'metal');
        pushAabb('oilrig', px - 4.8, px - 2.2, d3Y, d3Y + 2.6, pz - 12.1, pz - 6.9, 'metal');
        pushAabb('oilrig', px + 0.1, px + 4.9, d3Y, d3Y + 2.6, pz - 7.75, pz - 5.25, 'metal');
        pushAabb('oilrig', px + 8.3, px + 12.7, d3Y, d3Y + 5.6, pz - 13.7, pz - 9.3, 'metal');
        pushAabb('oilrig', px + 8.3, px + 12.7, d3Y, d3Y + 5.6, pz - 6.2, pz - 1.8, 'metal');
        break;
      }
      case 'settlement':
      default: {
        for (const [vx, vz] of [
          [-11, -9],
          [10, -7],
          [-1, 11],
        ]) {
          addPoiBox(6.8, 3.2, 5.6, vx, 0, vz, 'wood');
        }
        break;
      }
    }
  }

  // 3. Micro-POIs (exact mirror of worldProps.ts)
  for (const mp of WORLD_MICRO_POIS) {
    const y = getTerrainHeight(mp.x, mp.z);
    const cos = Math.cos(mp.rotY);
    const sin = Math.sin(mp.rotY);
    const addMp = (lx: number, ly: number, lz: number, hx: number, hy: number, hz: number, mat: ColliderMaterial = 'stone') => {
      const wx = mp.x + lx * cos + lz * sin;
      const wz = mp.z - lx * sin + lz * cos;
      pushObb(mp.id, wx, y + ly - hy, y + ly + hy, wz, mp.rotY, hx, hz, mat);
    };
    if (mp.kind === 'checkpoint') {
      for (const bx of [-3.6, 3.6]) addMp(bx, 0.5, 2.2, 1.4, 0.55, 0.5, 'stone');
      addMp(-4.2, 1.25, -1.6, 1.35, 1.35, 1.25, 'metal');
    } else if (mp.kind === 'ruin') {
      addMp(0, 1.2, -3.2, 2.7, 1.35, 0.4, 'stone');
      addMp(-2.5, 0.85, -1.1, 0.4, 0.95, 2.2, 'stone');
      addMp(2.5, 0.58, -1.8, 0.4, 0.7, 1.4, 'stone');
      addMp(2.4, 1.45, 2.1, 0.45, 1.55, 0.45, 'stone');
    } else if (mp.kind === 'shack') {
      addMp(0, 1.5, -2.1, 2.2, 1.3, 0.2, 'wood');
      addMp(-2.1, 1.5, 0, 0.2, 1.3, 2.2, 'wood');
      addMp(2.1, 1.5, 0, 0.2, 1.3, 2.2, 'wood');
      addMp(-1.5, 1.5, 2.1, 0.72, 1.3, 0.2, 'wood');
      addMp(1.5, 1.5, 2.1, 0.72, 1.3, 0.2, 'wood');
    } else if (mp.kind === 'cave') {
      addMp(-3.2, 1.4, 0, 1.8, 2.5, 2.8, 'stone');
      addMp(3.2, 1.4, 0, 1.8, 2.5, 2.8, 'stone');
      addMp(0, 1.4, -4.4, 3.6, 2.5, 1.8, 'stone');
    }
  }

  // 4. Deterministic Boulders, Grove Trees, Dry Trees & Fences (same PRNG sequence as worldProps.ts)
  const gridCols = 8;
  const cellSize = (WORLD_HALF_SIZE * 2) / gridCols;
  for (let cz = 0; cz < gridCols; cz++) {
    for (let cx = 0; cx < gridCols; cx++) {
      const minX = -WORLD_HALF_SIZE + cx * cellSize;
      const minZ = -WORLD_HALF_SIZE + cz * cellSize;
      const rnd = seeded(7919 + cx * 313 + cz * 977);
      for (let cl = 0; cl < 14; cl++) {
        const clX = minX + 12 + rnd() * (cellSize - 24);
        const clZ = minZ + 12 + rnd() * (cellSize - 24);
        const clBiome = getBiome(clX, clZ);
        if (clBiome === 'ocean') continue;
        const clForest = getForestDensityAt(clX, clZ);
        const clPlains = getPlainsFactor(clX, clZ);
        const clSwamp = getSwampFactor(clX, clZ);
        const buildClearing = isBuildableZone(clX, clZ) && fbm(clX * 0.014, clZ * 0.014, 2) < 0.44;
        const members = buildClearing ? 4 : clForest > 0.55 || clSwamp > 0.35 ? 14 : 9;

        for (let m = 0; m < members; m++) {
          const ang = rnd() * Math.PI * 2;
          const rad = Math.pow(rnd(), 0.7) * 26;
          const x = clX + Math.cos(ang) * rad;
          const z = clZ + Math.sin(ang) * rad;
          if (Math.abs(x) > WORLD_HALF_SIZE - 25 || Math.abs(z) > WORLD_HALF_SIZE - 25) continue;
          if (getRoadFactor(x, z) > 0.1 || isNearMonument(x, z, 10) || isNearMicroPoi(x, z, 4)) continue;

          const y = getTerrainHeight(x, z);
          const slope = getTerrainSlope(x, z);
          const water = getWaterSurfaceAt(x, z);
          const biome = getBiome(x, z);

          if (water.hasWater) {
            if (!water.frozen && water.depth < 0.7 && (water.kind === 'river' || water.kind === 'creek' || water.kind === 'lake' || water.kind === 'swamp')) {
              if (rnd() < 0.65) {
                rnd(); rnd(); rnd(); rnd();
              } else if (rnd() < 0.45) {
                const rotY = rnd() * Math.PI * 2;
                const sx = 0.8 + rnd() * 0.4;
                const sy = 0.8 + rnd() * 0.4;
                rnd();
                void rotY;
                pushCyl('w_snag', x, y - 0.5, y + 2.2 * sy, z, 0.28 * sx, 'wood', false);
              }
            }
            continue;
          }

          const nearShore = y < WATER_LEVEL + 2.4 && (biome === 'beach' || biome === 'swamp' || Math.abs(y - getWaterSurfaceAt(x + 4, z).waterY) < 1.6);
          if (nearShore && rnd() < 0.35) {
            rnd(); rnd(); rnd(); rnd();
            if (rnd() < 0.35 && biome !== 'snow') {
              rnd(); rnd(); rnd(); rnd();
            }
          }

          if (slope > 0.32) {
            if (rnd() < 0.45) {
              const sc = 0.75 + rnd() * 0.95;
              rnd(); rnd();
              pushAabb('w_bldr', x - 1.35 * sc, x + 1.35 * sc, y - 0.5, y + 1.8 * sc, z - 1.35 * sc, z + 1.35 * sc, 'stone');
            } else {
              rnd(); rnd(); rnd();
            }
            continue;
          }

          if (buildClearing) {
            if (biome === 'plains' && rnd() < 0.7) {
              rnd(); rnd(); rnd(); rnd(); rnd(); rnd(); rnd();
            }
            continue;
          }

          const roll = rnd();
          if (biome === 'forest') {
            if (roll < 0.16 && clForest > 0.5) {
              const sc = 0.85 + rnd() * 0.45;
              rnd();
              const sy = sc * (0.9 + rnd() * 0.25);
              pushCyl('w_tree', x, y - 0.5, y + 5.8 * sy, z, 0.36 * sc, 'wood');
            } else if (roll < 0.26 && clForest > 0.42) {
              rnd();
              const sx = 0.7 + rnd() * 0.5;
              const sy = 0.7 + rnd() * 0.5;
              rnd();
              pushCyl('w_ytree', x, y - 0.5, y + 3.4 * sy, z, 0.24 * sx, 'wood');
            } else if (roll < 0.42) {
              rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.6) {
              rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.72) {
              rnd(); rnd(); rnd();
            } else if (roll < 0.83) {
              rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.89 && clForest > 0.48) {
              rnd(); rnd();
            } else if (roll < 0.94 && clForest > 0.5) {
              rnd(); rnd(); rnd();
            } else if (roll < 0.97) {
              rnd(); rnd(); rnd(); rnd();
            } else {
              const sc = 0.7 + rnd() * 0.65;
              rnd();
              pushAabb('w_bldr', x - 1.2 * sc, x + 1.2 * sc, y - 0.4, y + 1.6 * sc, z - 1.2 * sc, z + 1.2 * sc, 'stone');
            }
          } else if (biome === 'plains') {
            if (roll < 0.38) {
              rnd(); rnd(); rnd(); rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.62) {
              rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.74 && clPlains > 0.35 && clForest > 0.42) {
              rnd();
              const sx = 0.85 + rnd() * 0.35;
              const sy = 0.85 + rnd() * 0.35;
              rnd();
              pushCyl('w_tree', x, y - 0.5, y + 5.8 * sy, z, 0.36 * sx, 'wood');
            } else if (roll < 0.86) {
              rnd(); rnd(); rnd(); rnd();
            } else {
              rnd(); rnd(); rnd();
            }
          } else if (biome === 'swamp') {
            if (roll < 0.24) {
              rnd();
              const sx = 0.85 + rnd() * 0.45;
              const sy = 0.8 + rnd() * 0.3;
              rnd();
              pushCyl('w_tree', x, y - 0.5, y + 5.5 * sy, z, 0.36 * sx, 'wood');
            } else if (roll < 0.34) {
              rnd();
              const sx = 0.75 + rnd() * 0.45;
              const sy = 0.75 + rnd() * 0.4;
              rnd();
              pushCyl('w_dtree', x, y - 0.5, y + 4.4 * sy, z, 0.28 * sx, 'wood');
            } else if (roll < 0.56) {
              rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.72) {
              rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.86) {
              rnd(); rnd(); rnd();
            } else {
              rnd(); rnd(); rnd();
            }
          } else if (biome === 'snow') {
            if (roll < 0.22 && clForest > 0.42) {
              rnd();
              const sx = 0.85 + rnd() * 0.45;
              const sy = 0.9 + rnd() * 0.4;
              rnd();
              pushCyl('w_tree', x, y - 0.5, y + 5.8 * sy, z, 0.36 * sx, 'wood');
            } else if (roll < 0.32) {
              rnd();
              const sx = 0.75 + rnd() * 0.35;
              rnd();
              pushCyl('w_dtree', x, y - 0.5, y + 4.4 * 0.8, z, 0.28 * sx, 'wood');
            } else if (roll < 0.54) {
              rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.78) {
              rnd(); rnd(); rnd();
            } else {
              const sc = 0.7 + rnd() * 0.7;
              rnd();
              pushAabb('w_bldr', x - 1.2 * sc, x + 1.2 * sc, y - 0.4, y + 1.5 * sc, z - 1.2 * sc, z + 1.2 * sc, 'stone');
            }
          } else if (biome === 'desert') {
            if (roll < 0.14) {
              rnd();
              const sx = 0.75 + rnd() * 0.35;
              rnd();
              pushCyl('w_dtree', x, y - 0.5, y + 4.4 * 0.75, z, 0.28 * sx, 'wood');
            } else if (roll < 0.45) {
              rnd(); rnd(); rnd(); rnd();
            } else if (roll < 0.74) {
              rnd(); rnd(); rnd(); rnd();
            } else {
              const sc = 0.8 + rnd() * 0.8;
              rnd();
              pushAabb('w_bldr', x - 1.2 * sc, x + 1.2 * sc, y - 0.4, y + 1.6 * sc, z - 1.2 * sc, z + 1.2 * sc, 'stone');
            }
          } else if (biome === 'mountain') {
            if (roll < 0.3) {
              const sc = 0.85 + rnd() * 0.85;
              rnd();
              pushAabb('w_bldr', x - 1.3 * sc, x + 1.3 * sc, y - 0.5, y + 1.7 * sc, z - 1.3 * sc, z + 1.3 * sc, 'stone');
            } else if (roll < 0.7) {
              rnd(); rnd(); rnd();
            } else if (roll < 0.86) {
              rnd();
              pushCyl('w_dtree', x, y - 0.5, y + 4.4 * 0.75, z, 0.28 * 0.75, 'wood');
            } else {
              rnd();
            }
          } else if (biome === 'beach') {
            if (roll < 0.4) {
              rnd(); rnd(); rnd();
            } else if (roll < 0.72) {
              rnd(); rnd(); rnd();
            } else {
              rnd();
            }
          }
        }
      }

      // Fences in chunk
      for (let f = 0; f < 5; f++) {
        const fx = minX + 20 + rnd() * (cellSize - 40);
        const fz = minZ + 20 + rnd() * (cellSize - 40);
        const road = getRoadFactor(fx, fz);
        const y = getTerrainHeight(fx, fz);
        if (y > WATER_LEVEL + 1.2 && road < 0.05 && !isNearMonument(fx, fz, 15) && getTerrainSlope(fx, fz) < 0.2 && rnd() < 0.45) {
          const rot = rnd() * Math.PI;
          const segs = 2 + Math.floor(rnd() * 3);
          for (let s = 0; s < segs; s++) {
            const px = fx + Math.cos(rot) * s * 3.15;
            const pz = fz + Math.sin(rot) * s * 3.15;
            const py = getTerrainHeight(px, pz);
            if (py > WATER_LEVEL + 0.8 && getRoadFactor(px, pz) < 0.1) {
              pushObb('w_fence', px, py - 0.3, py + 1.25, pz, -rot, 1.62, 0.18, 'wood', false);
            }
          }
        }
      }
    }
  }

  // 5. Roadside Abandoned Cars & Trucks
  const vehRnd = seeded(441188);
  for (let sIdx = 0; sIdx < ROAD_SEGMENTS.length; sIdx++) {
    if (vehRnd() > 0.68) continue;
    const [x1, z1, x2, z2] = ROAD_SEGMENTS[sIdx];
    const t = 0.28 + vehRnd() * 0.44;
    const len = Math.hypot(x2 - x1, z2 - z1) || 1;
    const nx = -(z2 - z1) / len;
    const nz = (x2 - x1) / len;
    const side = vehRnd() > 0.5 ? 1 : -1;
    const vx = x1 + (x2 - x1) * t + nx * side * (4.8 + vehRnd() * 2.5);
    const vz = z1 + (z2 - z1) * t + nz * side * (4.8 + vehRnd() * 2.5);
    const vy = getTerrainHeight(vx, vz);
    if (vy < WATER_LEVEL + 1.0 || isNearMonument(vx, vz, 14) || isNearMicroPoi(vx, vz, 8) || getTerrainSlope(vx, vz) > 0.22) {
      continue;
    }
    const isTruck = vehRnd() > 0.55;
    vehRnd(); // color
    const rot = Math.atan2(x2 - x1, z2 - z1) + (vehRnd() - 0.5) * 0.9;
    vehRnd(); // tilt z
    pushObb('w_car', vx, vy - 0.4, vy + 2.0, vz, rot, isTruck ? 1.15 : 0.98, isTruck ? 2.9 : 2.2, 'metal');
  }

  return list;
}

// ============================================================================
// Exact Intersection Primitives
// ============================================================================

export function intersectRayAabb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  c: Pick<AabbCollider, 'minX' | 'maxX' | 'minY' | 'maxY' | 'minZ' | 'maxZ'>,
  maxDist: number,
): number | null {
  const t1x = dx !== 0 ? (c.minX - ox) / dx : ox >= c.minX && ox <= c.maxX ? -1e9 : 1e9;
  const t2x = dx !== 0 ? (c.maxX - ox) / dx : ox >= c.minX && ox <= c.maxX ? 1e9 : -1e9;
  const t1y = dy !== 0 ? (c.minY - oy) / dy : oy >= c.minY && oy <= c.maxY ? -1e9 : 1e9;
  const t2y = dy !== 0 ? (c.maxY - oy) / dy : oy >= c.minY && oy <= c.maxY ? 1e9 : -1e9;
  const t1z = dz !== 0 ? (c.minZ - oz) / dz : oz >= c.minZ && oz <= c.maxZ ? -1e9 : 1e9;
  const t2z = dz !== 0 ? (c.maxZ - oz) / dz : oz >= c.minZ && oz <= c.maxZ ? 1e9 : -1e9;

  const tEnter = Math.max(Math.min(t1x, t2x), Math.min(t1y, t2y), Math.min(t1z, t2z));
  const tExit = Math.min(Math.max(t1x, t2x), Math.max(t1y, t2y), Math.max(t1z, t2z));
  if (tExit < 0 || tEnter > tExit) return null;
  const t = tEnter >= 0 ? tEnter : tExit;
  if (t <= 0.001 || t > maxDist) return null;
  return t;
}

export function intersectRayObb(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  c: Pick<ObbCollider, 'x' | 'yMin' | 'yMax' | 'z' | 'rotY' | 'hx' | 'hz'>,
  maxDist: number,
): number | null {
  const cos = Math.cos(-c.rotY);
  const sin = Math.sin(-c.rotY);
  const rx = ox - c.x;
  const rz = oz - c.z;
  const lox = rx * cos + rz * sin;
  const loz = -rx * sin + rz * cos;
  const ldx = dx * cos + dz * sin;
  const ldz = -dx * sin + dz * cos;

  return intersectRayAabb(
    lox,
    oy,
    loz,
    ldx,
    dy,
    ldz,
    { minX: -c.hx, maxX: c.hx, minY: c.yMin, maxY: c.yMax, minZ: -c.hz, maxZ: c.hz },
    maxDist,
  );
}

export function intersectRayCyl(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  yMin: number,
  yMax: number,
  cz: number,
  r: number,
  maxDist: number,
): number | null {
  const rx = ox - cx;
  const rz = oz - cz;
  const a = dx * dx + dz * dz;
  if (a < 1e-6) {
    if (rx * rx + rz * rz <= r * r && Math.abs(dy) > 1e-6) {
      const t1 = (yMin - oy) / dy;
      const t2 = (yMax - oy) / dy;
      const t = Math.min(t1, t2);
      if (t > 0.001 && t <= maxDist) return t;
    }
    return null;
  }
  const b = 2 * (rx * dx + rz * dz);
  const cc = rx * rx + rz * rz - r * r;
  const disc = b * b - 4 * a * cc;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  for (const t of [(-b - sq) / (2 * a), (-b + sq) / (2 * a)]) {
    if (t <= 0.001 || t > maxDist) continue;
    const hy = oy + dy * t;
    if (hy >= yMin && hy <= yMax) return t;
  }
  return null;
}

export function intersectRayCollider(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  c: AnyWorldCollider,
  maxDist: number,
): number | null {
  if (c.kind === 'aabb') return intersectRayAabb(ox, oy, oz, dx, dy, dz, c, maxDist);
  if (c.kind === 'obb') return intersectRayObb(ox, oy, oz, dx, dy, dz, c, maxDist);
  return intersectRayCyl(ox, oy, oz, dx, dy, dz, c.x, c.yMin, c.yMax, c.z, c.r, maxDist);
}

export function circleOverlapsCollider(
  x: number,
  yFoot: number,
  yHead: number,
  z: number,
  radius: number,
  c: AnyWorldCollider,
): boolean {
  if (!c.blocksMovement) return false;
  if (c.kind === 'aabb') {
    if (yHead <= c.minY || yFoot >= c.maxY) return false;
    const clX = Math.max(c.minX, Math.min(x, c.maxX));
    const clZ = Math.max(c.minZ, Math.min(z, c.maxZ));
    const dx = x - clX;
    const dz = z - clZ;
    return dx * dx + dz * dz < radius * radius;
  }
  if (c.kind === 'cyl') {
    if (yHead <= c.yMin || yFoot >= c.yMax) return false;
    const sumR = c.r + radius;
    const dx = x - c.x;
    const dz = z - c.z;
    return dx * dx + dz * dz < sumR * sumR;
  }
  if (yHead <= c.yMin || yFoot >= c.yMax) return false;
  const cos = Math.cos(-c.rotY);
  const sin = Math.sin(-c.rotY);
  const rx = x - c.x;
  const rz = z - c.z;
  const lx = rx * cos + rz * sin;
  const lz = -rx * sin + rz * cos;
  const clX = Math.max(-c.hx, Math.min(lx, c.hx));
  const clZ = Math.max(-c.hz, Math.min(lz, c.hz));
  const dx = lx - clX;
  const dz = lz - clZ;
  return dx * dx + dz * dz < radius * radius;
}

export function getStructureTileFloorHeight(s: StructureState, x: number, y: number, z: number): number | null {
  const cos = Math.cos(-s.rotY);
  const sin = Math.sin(-s.rotY);
  const dx = x - s.x;
  const dz = z - s.z;
  const lx = dx * cos + dz * sin;
  const lz = -dx * sin + dz * cos;
  if (s.type === 'foundation' || s.type === 'ceiling') {
    if (Math.abs(lx) <= 2.08 && Math.abs(lz) <= 2.08 && y >= s.y - 0.35) {
      return s.type === 'foundation' ? s.y + 0.72 : s.y + 0.3;
    }
  } else if (s.type === 'triangle_foundation' || s.type === 'triangle_ceiling') {
    const insideTri = lz <= GRID_SIZE * 0.289 + 0.12 && lz >= -GRID_SIZE * 0.577 + 1.73205 * Math.abs(lx) - 0.14;
    if (insideTri && y >= s.y - 0.35) {
      return s.type === 'triangle_foundation' ? s.y + 0.72 : s.y + 0.3;
    }
  }
  return null;
}
