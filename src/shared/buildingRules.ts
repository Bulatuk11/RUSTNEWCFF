import { BUILDING_CONFIG } from './items.ts';
import type { StructureState, StructureType } from './types.ts';
import { GRID_SIZE, WALL_HEIGHT, WATER_LEVEL } from './world.ts';

export const TRI_SIDE = GRID_SIZE; // 4.0m
export const TRI_HEIGHT = TRI_SIDE * (Math.sqrt(3) / 2); // 3.4641m
export const TRI_INRADIUS = TRI_HEIGHT / 3; // 1.1547m (centroid to edge midpoint)
export const TRI_CIRCUMRADIUS = (TRI_HEIGHT * 2) / 3; // 2.3094m (centroid to vertex)

export interface EdgeSocket {
  x: number;
  z: number;
  rotY: number; // outward normal angle (Three.js rotation.y where local +Z points along normal)
  topY: number;
  sourceId: string;
}

export interface CornerSocket {
  x: number;
  z: number;
  topY: number;
  sourceId: string;
}

export function getFloorTopY(s: Pick<StructureState, 'type' | 'y'>): number {
  if (s.type === 'foundation' || s.type === 'triangle_foundation') return s.y + 0.7;
  if (s.type === 'ceiling' || s.type === 'triangle_ceiling' || s.type === 'balcony') return s.y + 0.28;
  if (s.type === 'hatch') return s.y + 0.25;
  if (s.type === 'pillar') return s.y + WALL_HEIGHT;
  return s.y;
}

export function isFoundationType(t: StructureType): boolean {
  return t === 'foundation' || t === 'triangle_foundation';
}

export function isFloorTileType(t: StructureType): boolean {
  return t === 'foundation' || t === 'triangle_foundation' || t === 'ceiling' || t === 'triangle_ceiling';
}

export function isWallLikeType(t: StructureType): boolean {
  return (
    t === 'wall' ||
    t === 'low_wall' ||
    t === 'high_wall' ||
    t === 'triangle_wall' ||
    t === 'doorway' ||
    t === 'window_wall'
  );
}

export function isVerticalSupportType(t: StructureType): boolean {
  return t === 'wall' || t === 'doorway' || t === 'window_wall' || t === 'pillar';
}

export function isDoorwayAttachType(t: StructureType): boolean {
  return t === 'door' || t === 'double_door';
}

export function isRoofType(t: StructureType): boolean {
  return t === 'roof' || t === 'triangle_roof';
}

export function isStairType(t: StructureType): boolean {
  return t === 'stairs' || t === 'stairs_frame';
}

function rotateXZ(lx: number, lz: number, rotY: number): { x: number; z: number } {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return {
    x: lx * c + lz * s,
    z: -lx * s + lz * c,
  };
}

export function getTileEdges(s: Pick<StructureState, 'id' | 'type' | 'x' | 'y' | 'z' | 'rotY'>): EdgeSocket[] {
  const topY = getFloorTopY(s);
  if (s.type === 'foundation' || s.type === 'ceiling') {
    const half = GRID_SIZE * 0.5;
    const localEdges = [
      { lx: 0, lz: half, nRot: 0 },
      { lx: 0, lz: -half, nRot: Math.PI },
      { lx: half, lz: 0, nRot: Math.PI * 0.5 },
      { lx: -half, lz: 0, nRot: -Math.PI * 0.5 },
    ];
    return localEdges.map((e) => {
      const p = rotateXZ(e.lx, e.lz, s.rotY);
      return {
        x: s.x + p.x,
        z: s.z + p.z,
        rotY: s.rotY + e.nRot,
        topY,
        sourceId: s.id,
      };
    });
  }
  if (s.type === 'triangle_foundation' || s.type === 'triangle_ceiling') {
    const localEdges = [
      { lx: 0, lz: TRI_INRADIUS, nRot: 0 },
      { lx: 1.0, lz: -TRI_INRADIUS * 0.5, nRot: (2 * Math.PI) / 3 },
      { lx: -1.0, lz: -TRI_INRADIUS * 0.5, nRot: -(2 * Math.PI) / 3 },
    ];
    return localEdges.map((e) => {
      const p = rotateXZ(e.lx, e.lz, s.rotY);
      return {
        x: s.x + p.x,
        z: s.z + p.z,
        rotY: s.rotY + e.nRot,
        topY,
        sourceId: s.id,
      };
    });
  }
  return [];
}

export function getTileCorners(s: Pick<StructureState, 'id' | 'type' | 'x' | 'y' | 'z' | 'rotY'>): CornerSocket[] {
  const topY = getFloorTopY(s);
  if (s.type === 'foundation' || s.type === 'ceiling') {
    const half = GRID_SIZE * 0.5;
    const pts = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
      [0, 0],
    ];
    return pts.map(([lx, lz]) => {
      const p = rotateXZ(lx, lz, s.rotY);
      return { x: s.x + p.x, z: s.z + p.z, topY, sourceId: s.id };
    });
  }
  if (s.type === 'triangle_foundation' || s.type === 'triangle_ceiling') {
    const pts = [
      [-2.0, TRI_INRADIUS],
      [2.0, TRI_INRADIUS],
      [0, -TRI_CIRCUMRADIUS],
      [0, 0],
    ];
    return pts.map(([lx, lz]) => {
      const p = rotateXZ(lx, lz, s.rotY);
      return { x: s.x + p.x, z: s.z + p.z, topY, sourceId: s.id };
    });
  }
  if (s.type === 'pillar') {
    return [{ x: s.x, z: s.z, topY, sourceId: s.id }];
  }
  return [];
}

export function getWallHeight(t: StructureType): number {
  if (t === 'low_wall') return WALL_HEIGHT * 0.5;
  if (t === 'high_wall') return WALL_HEIGHT * 1.45;
  return WALL_HEIGHT;
}

export interface WorldQueryFns {
  getTerrainHeight: (x: number, z: number) => number;
  getTerrainSlope: (x: number, z: number) => number;
  getWaterSurfaceAt: (x: number, z: number) => { hasWater: boolean; frozen?: boolean; depth: number };
  getRoadFactor: (x: number, z: number) => number;
  getFloorHeightAt?: (x: number, refY: number, z: number) => number;
}

export interface PlacementResult {
  x: number;
  y: number;
  z: number;
  rotY: number;
  valid: boolean;
  reason?: string;
}

function angleDiff(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

function hasWallOverlap(
  x: number,
  y: number,
  z: number,
  structures: Iterable<StructureState>,
): boolean {
  for (const s of structures) {
    if (!isWallLikeType(s.type)) continue;
    if (Math.hypot(x - s.x, z - s.z) < 0.78 && Math.abs(y - s.y) < 0.85) {
      return true;
    }
  }
  return false;
}

function hasTileOverlap(
  x: number,
  y: number,
  z: number,
  type: StructureType,
  structures: Iterable<StructureState>,
): boolean {
  for (const s of structures) {
    const horiz = Math.hypot(x - s.x, z - s.z);
    const vert = Math.abs(y - s.y);
    if (isFloorTileType(type) && isFloorTileType(s.type)) {
      const minGap = type === 'foundation' && s.type === 'foundation' ? 2.4 : 1.7;
      if (horiz < minGap && vert < 1.35) return true;
    } else if (type === 'hatch' && (s.type === 'ceiling' || s.type === 'triangle_ceiling' || s.type === 'hatch')) {
      if (horiz < 1.9 && vert < 0.9) return true;
    } else if ((type === 'ceiling' || type === 'triangle_ceiling') && s.type === 'hatch') {
      if (horiz < 1.9 && vert < 0.9) return true;
    } else if (isRoofType(type) && isRoofType(s.type)) {
      if (horiz < 1.7 && vert < 0.9) return true;
    } else if (isStairType(type) && isStairType(s.type)) {
      if (horiz < 1.8 && vert < 1.2) return true;
    } else if (type === 'balcony' && s.type === 'balcony') {
      if (horiz < 1.8 && vert < 0.9) return true;
    } else if (s.type === type && horiz < 0.8 && vert < 0.8) {
      return true;
    }
  }
  return false;
}

function countCeilingSupports(
  cx: number,
  cy: number,
  cz: number,
  structures: Iterable<StructureState>,
  maxRadius = 2.65,
): { walls: number; pillars: number; adjCeilings: number; floorBelow: boolean } {
  let walls = 0;
  let pillars = 0;
  let adjCeilings = 0;
  let floorBelow = false;
  for (const s of structures) {
    const d = Math.hypot(cx - s.x, cz - s.z);
    if (s.type === 'wall' || s.type === 'doorway' || s.type === 'window_wall') {
      const wTop = s.y + WALL_HEIGHT;
      if (d <= maxRadius && Math.abs(wTop - cy) <= 0.55) walls++;
    } else if (s.type === 'pillar') {
      const pTop = s.y + WALL_HEIGHT;
      if (d <= maxRadius + 0.35 && Math.abs(pTop - cy) <= 0.55) pillars++;
    } else if (s.type === 'ceiling' || s.type === 'triangle_ceiling') {
      if (d >= 1.7 && d <= 4.35 && Math.abs(s.y - cy) <= 0.45) adjCeilings++;
    } else if (s.type === 'foundation' || s.type === 'triangle_foundation') {
      if (d <= 0.85 && Math.abs(s.y + 0.7 + WALL_HEIGHT - cy) <= 0.65) floorBelow = true;
    }
  }
  return { walls, pillars, adjCeilings, floorBelow };
}

/**
 * Computes ghost snap target + validity for the client HUD & Building Plan.
 */
export function computeBuildPlacement(
  buildType: StructureType,
  aimX: number,
  aimY: number,
  aimZ: number,
  rotIndex: number,
  structuresIterable: Iterable<StructureState>,
  world: WorldQueryFns,
  buildingAuthorized: boolean,
): PlacementResult {
  const structures: StructureState[] = Array.isArray(structuresIterable)
    ? structuresIterable
    : Array.from(structuresIterable);
  const cfg = BUILDING_CONFIG[buildType];

  let gx = aimX;
  let gy = world.getTerrainHeight(aimX, aimZ);
  let gz = aimZ;
  let rotY = rotIndex * (Math.PI * 0.5);
  let hasSupport = false;
  let missingReason: string | undefined;

  if (!cfg?.isStructural) {
    // Deployables (TC, sleeping bag, chest, workbenches, furnace, refinery, research table)
    gy = world.getFloorHeightAt
      ? world.getFloorHeightAt(gx, aimY, gz)
      : world.getTerrainHeight(gx, gz);
    hasSupport = true;
    for (const s of structures) {
      if (!BUILDING_CONFIG[s.type]?.isStructural) {
        if (Math.hypot(gx - s.x, gz - s.z) < 0.95 && Math.abs(gy - s.y) < 1.2) {
          hasSupport = false;
          missingReason = 'Слишком близко к другому объекту';
          break;
        }
      } else if (isWallLikeType(s.type) || isDoorwayAttachType(s.type)) {
        if (Math.hypot(gx - s.x, gz - s.z) < 0.7 && Math.abs(gy - s.y) < 2.2) {
          hasSupport = false;
          missingReason = 'Пересекается со стеной или дверью';
          break;
        }
      }
    }
  } else if (buildType === 'foundation' || buildType === 'triangle_foundation') {
    // Try snapping to any existing foundation edge first
    let bestEdge: EdgeSocket | null = null;
    let bestDist = 3.4;
    for (const s of structures) {
      if (!isFoundationType(s.type)) continue;
      for (const edge of getTileEdges(s)) {
        const d = Math.hypot(aimX - edge.x, aimZ - edge.z);
        if (d < bestDist) {
          bestDist = d;
          bestEdge = edge;
        }
      }
    }

    if (bestEdge) {
      const nX = Math.sin(bestEdge.rotY);
      const nZ = Math.cos(bestEdge.rotY);
      const distOut = buildType === 'foundation' ? GRID_SIZE * 0.5 : TRI_INRADIUS;
      gx = bestEdge.x + nX * distOut;
      gz = bestEdge.z + nZ * distOut;
      // Match parent foundation Y (find parent s.y = topY - 0.7)
      gy = bestEdge.topY - 0.7;
      rotY = buildType === 'triangle_foundation' ? bestEdge.rotY + Math.PI : bestEdge.rotY;
      const terY = world.getTerrainHeight(gx, gz);
      if (gy - terY > 2.1) {
        hasSupport = false;
        missingReason = 'Слишком высоко над землёй для фундамента';
      } else if (terY - gy > 1.35) {
        hasSupport = false;
        missingReason = 'Фундамент проваливается глубоко в склон';
      } else {
        hasSupport = true;
      }
    } else {
      if (buildType === 'foundation') {
        gx = Math.round(aimX / GRID_SIZE) * GRID_SIZE;
        gz = Math.round(aimZ / GRID_SIZE) * GRID_SIZE;
        rotY = (rotIndex % 4) * (Math.PI * 0.5);
      } else {
        rotY = rotIndex * (Math.PI / 3);
      }
      gy = world.getTerrainHeight(gx, gz) - 0.15;
      hasSupport = true;
    }

    if (hasSupport && hasTileOverlap(gx, gy, gz, buildType, structures)) {
      hasSupport = false;
      missingReason = 'Место занято другим фундаментом';
    }
  } else if (isWallLikeType(buildType)) {
    // Must snap onto a foundation/ceiling edge OR directly on top of an existing full wall
    let bestScore = 3.4;
    let snapped: { x: number; y: number; z: number; rotY: number } | null = null;

    for (const s of structures) {
      if (isFloorTileType(s.type)) {
        for (const edge of getTileEdges(s)) {
          const d = Math.hypot(aimX - edge.x, aimZ - edge.z) + Math.abs(aimY - edge.topY) * 0.35;
          if (d < bestScore) {
            bestScore = d;
            snapped = { x: edge.x, y: edge.topY, z: edge.z, rotY: edge.rotY };
          }
        }
      } else if (s.type === 'wall' || s.type === 'doorway' || s.type === 'window_wall') {
        // Allow stacking second/third floor wall ONLY if there's an adjacent ceiling or pillar supporting that level
        const upperY = s.y + WALL_HEIGHT;
        const d = Math.hypot(aimX - s.x, aimZ - s.z) + Math.abs(aimY - upperY) * 0.45;
        if (d < bestScore && Math.abs(aimY - s.y) > 1.25) {
          const sup = countCeilingSupports(s.x, upperY, s.z, structures, 2.8);
          if (sup.adjCeilings > 0 || sup.walls > 0 || sup.pillars > 0) {
            bestScore = d;
            snapped = { x: s.x, y: upperY, z: s.z, rotY: s.rotY };
          }
        }
      }
    }

    if (snapped) {
      gx = snapped.x;
      gy = snapped.y;
      gz = snapped.z;
      rotY = snapped.rotY;
      if (hasWallOverlap(gx, gy, gz, structures)) {
        hasSupport = false;
        missingReason = 'Эта грань уже занята стеной';
      } else {
        hasSupport = true;
      }
    } else {
      hasSupport = false;
      missingReason = 'Требуется фундамент или перекрытие для установки стены';
    }
  } else if (buildType === 'door' || buildType === 'double_door') {
    let bestDoorway: StructureState | null = null;
    let bestD = 3.6;
    for (const s of structures) {
      if (s.type === 'doorway') {
        const d = Math.hypot(aimX - s.x, aimZ - s.z) + Math.abs(aimY - (s.y + 1.2)) * 0.4;
        if (d < bestD) {
          bestD = d;
          bestDoorway = s;
        }
      }
    }
    if (bestDoorway) {
      gx = bestDoorway.x;
      gy = bestDoorway.y;
      gz = bestDoorway.z;
      rotY = bestDoorway.rotY;
      const occupied = structures.some(
        (s) =>
          (s.type === 'door' || s.type === 'double_door') &&
          Math.hypot(s.x - gx, s.z - gz) < 0.85 &&
          Math.abs(s.y - gy) < 0.6,
      );
      if (occupied) {
        hasSupport = false;
        missingReason = 'В этом проёме уже установлена дверь';
      } else {
        hasSupport = true;
      }
    } else {
      hasSupport = false;
      missingReason = 'Дверь устанавливается только в дверной проём';
    }
  } else if (buildType === 'shutter') {
    let bestWin: StructureState | null = null;
    let bestD = 3.6;
    for (const s of structures) {
      if (s.type === 'window_wall') {
        const d = Math.hypot(aimX - s.x, aimZ - s.z) + Math.abs(aimY - (s.y + 1.5)) * 0.4;
        if (d < bestD) {
          bestD = d;
          bestWin = s;
        }
      }
    }
    if (bestWin) {
      gx = bestWin.x;
      gy = bestWin.y;
      gz = bestWin.z;
      rotY = bestWin.rotY;
      const occupied = structures.some(
        (s) => s.type === 'shutter' && Math.hypot(s.x - gx, s.z - gz) < 0.85 && Math.abs(s.y - gy) < 0.6,
      );
      if (occupied) {
        hasSupport = false;
        missingReason = 'На это окно уже установлены ставни';
      } else {
        hasSupport = true;
      }
    } else {
      hasSupport = false;
      missingReason = 'Ставни крепятся только на оконную стену';
    }
  } else if (isStairType(buildType)) {
    let bestFloor: StructureState | null = null;
    let bestD = 3.6;
    for (const s of structures) {
      if (isFloorTileType(s.type)) {
        const topY = getFloorTopY(s);
        const d = Math.hypot(aimX - s.x, aimZ - s.z) + Math.abs(aimY - topY) * 0.5;
        if (d < bestD) {
          bestD = d;
          bestFloor = s;
        }
      }
    }
    if (bestFloor) {
      gx = bestFloor.x;
      gy = getFloorTopY(bestFloor);
      gz = bestFloor.z;
      rotY = rotIndex * (Math.PI * 0.5);
      const blocked = structures.some(
        (s) =>
          (isStairType(s.type) || s.type === 'hatch') &&
          Math.hypot(s.x - gx, s.z - gz) < 1.8 &&
          Math.abs(s.y - gy) < 1.2,
      );
      if (blocked) {
        hasSupport = false;
        missingReason = 'На этом перекрытии уже установлена лестница';
      } else {
        hasSupport = true;
      }
    } else {
      hasSupport = false;
      missingReason = 'Лестница требует фундамент или перекрытие снизу';
    }
  } else if (buildType === 'pillar') {
    let bestCorner: CornerSocket | null = null;
    let bestD = 3.0;
    for (const s of structures) {
      if (!isFloorTileType(s.type) && s.type !== 'pillar') continue;
      for (const c of getTileCorners(s)) {
        const d = Math.hypot(aimX - c.x, aimZ - c.z) + Math.abs(aimY - c.topY) * 0.45;
        if (d < bestD) {
          bestD = d;
          bestCorner = c;
        }
      }
    }
    if (bestCorner) {
      gx = bestCorner.x;
      gy = bestCorner.topY;
      gz = bestCorner.z;
      if (structures.some((s) => s.type === 'pillar' && Math.hypot(s.x - gx, s.z - gz) < 0.6 && Math.abs(s.y - gy) < 1.2)) {
        hasSupport = false;
        missingReason = 'На этой точке уже стоит опора';
      } else {
        hasSupport = true;
      }
    } else {
      hasSupport = false;
      missingReason = 'Колонна ставится только на углы или центр фундамента/пола';
    }
  } else if (buildType === 'ceiling' || buildType === 'triangle_ceiling' || buildType === 'hatch') {
    // Candidate positions: directly over a floor tile at +WALL_HEIGHT OR adjacent to an existing ceiling edge
    interface Cand {
      x: number;
      y: number;
      z: number;
      rotY: number;
      score: number;
    }
    const cands: Cand[] = [];

    for (const s of structures) {
      if (s.type === 'foundation' || s.type === 'ceiling') {
        if (buildType !== 'triangle_ceiling') {
          const cy = getFloorTopY(s) + WALL_HEIGHT;
          const d = Math.hypot(aimX - s.x, aimZ - s.z) + Math.abs(aimY - cy) * 0.45;
          if (d < 4.0) cands.push({ x: s.x, y: cy, z: s.z, rotY: s.rotY, score: d });
        }
      } else if (s.type === 'triangle_foundation' || s.type === 'triangle_ceiling') {
        if (buildType === 'triangle_ceiling') {
          const cy = getFloorTopY(s) + WALL_HEIGHT;
          const d = Math.hypot(aimX - s.x, aimZ - s.z) + Math.abs(aimY - cy) * 0.45;
          if (d < 4.0) cands.push({ x: s.x, y: cy, z: s.z, rotY: s.rotY, score: d });
        }
      }

      if (s.type === 'ceiling' || s.type === 'triangle_ceiling') {
        for (const edge of getTileEdges(s)) {
          const nX = Math.sin(edge.rotY);
          const nZ = Math.cos(edge.rotY);
          const distOut = buildType === 'triangle_ceiling' ? TRI_INRADIUS : GRID_SIZE * 0.5;
          const nx = edge.x + nX * distOut;
          const nz = edge.z + nZ * distOut;
          const ny = s.y;
          const d = Math.hypot(aimX - nx, aimZ - nz) + Math.abs(aimY - ny) * 0.45;
          if (d < 4.0) {
            cands.push({
              x: nx,
              y: ny,
              z: nz,
              rotY: buildType === 'triangle_ceiling' ? edge.rotY + Math.PI : edge.rotY,
              score: d,
            });
          }
        }
      }
    }

    cands.sort((a, b) => a.score - b.score);
    let chosen: Cand | null = null;
    for (const c of cands) {
      if (hasTileOverlap(c.x, c.y, c.z, buildType, structures)) continue;
      const sup = countCeilingSupports(c.x, c.y, c.z, structures);
      const ok =
        buildType === 'hatch'
          ? sup.walls >= 1 || sup.pillars >= 1 || sup.adjCeilings >= 2
          : sup.walls >= 1 || sup.pillars >= 1 || (sup.adjCeilings >= 1 && (sup.floorBelow || sup.adjCeilings >= 2));
      if (ok) {
        chosen = c;
        break;
      }
    }

    if (chosen) {
      gx = chosen.x;
      gy = chosen.y;
      gz = chosen.z;
      rotY = chosen.rotY;
      hasSupport = true;
    } else if (cands.length > 0) {
      // Show snapped ghost in red with helpful message
      gx = cands[0].x;
      gy = cands[0].y;
      gz = cands[0].z;
      rotY = cands[0].rotY;
      hasSupport = false;
      missingReason = hasTileOverlap(gx, gy, gz, buildType, structures)
        ? 'Этот проём уже перекрыт'
        : buildType === 'hatch'
          ? 'Люк устанавливается в проём между стенами или потолками'
          : 'Потолок требует опору (стену, колонну или соседнее перекрытие)';
    } else {
      hasSupport = false;
      missingReason =
        buildType === 'hatch'
          ? 'Люк крепится на проём перекрытия (требуются стены снизу)'
          : 'Перекрытие требует фундамент и опорные стены';
    }
  } else if (buildType === 'balcony') {
    let bestEdge: EdgeSocket | null = null;
    let bestScore = 3.5;
    for (const s of structures) {
      if (s.type !== 'ceiling' && s.type !== 'triangle_ceiling' && s.type !== 'foundation') continue;
      for (const edge of getTileEdges(s)) {
        const d = Math.hypot(aimX - edge.x, aimZ - edge.z) + Math.abs(aimY - edge.topY) * 0.45;
        if (d < bestScore) {
          bestScore = d;
          bestEdge = edge;
        }
      }
    }
    if (bestEdge) {
      gx = bestEdge.x + Math.sin(bestEdge.rotY) * 1.05;
      gz = bestEdge.z + Math.cos(bestEdge.rotY) * 1.05;
      gy = bestEdge.topY - 0.28;
      rotY = bestEdge.rotY;
      if (hasTileOverlap(gx, gy, gz, 'balcony', structures)) {
        hasSupport = false;
        missingReason = 'На этой грани уже установлен балкон';
      } else {
        hasSupport = true;
      }
    } else {
      hasSupport = false;
      missingReason = 'Балкон крепится к краю потолка или фундамента';
    }
  } else if (isRoofType(buildType)) {
    let bestTile: StructureState | null = null;
    let bestD = 3.8;
    for (const s of structures) {
      const targetMatch =
        buildType === 'triangle_roof'
          ? s.type === 'triangle_ceiling' || s.type === 'triangle_foundation'
          : s.type === 'ceiling' || s.type === 'foundation';
      if (!targetMatch) continue;
      const ry =
        s.type === 'foundation' || s.type === 'triangle_foundation'
          ? s.y + 0.7 + WALL_HEIGHT
          : s.y + 0.28;
      const d = Math.hypot(aimX - s.x, aimZ - s.z) + Math.abs(aimY - ry) * 0.45;
      if (d < bestD) {
        bestD = d;
        bestTile = s;
      }
    }
    if (bestTile) {
      const ry =
        bestTile.type === 'foundation' || bestTile.type === 'triangle_foundation'
          ? bestTile.y + 0.7 + WALL_HEIGHT
          : bestTile.y + 0.28;
      gx = bestTile.x;
      gy = ry;
      gz = bestTile.z;
      rotY =
        buildType === 'triangle_roof'
          ? bestTile.rotY
          : rotIndex * (Math.PI * 0.5);
      const sup = countCeilingSupports(gx, gy, gz, structures);
      const hasCeilingUnder = bestTile.type === 'ceiling' || bestTile.type === 'triangle_ceiling';
      if (hasTileOverlap(gx, gy, gz, buildType, structures)) {
        hasSupport = false;
        missingReason = 'Здесь уже установлена крыша';
      } else if (!hasCeilingUnder && sup.walls < 2 && sup.pillars < 2) {
        hasSupport = false;
        missingReason = 'Крыша требует стены или потолок для крепления';
      } else {
        hasSupport = true;
      }
    } else {
      hasSupport = false;
      missingReason = 'Крыша крепится на стены или верхнее перекрытие';
    }
  }

  // Global environment & permission checks
  const water = world.getWaterSurfaceAt(gx, gz);
  const tooDeepWater = water.hasWater && !water.frozen && water.depth > 0.75;
  const tooSteepFoundation = isFoundationType(buildType) && world.getTerrainSlope(gx, gz) > 0.48;
  const onRoad = world.getRoadFactor(gx, gz) > 0.45;

  let valid = hasSupport;
  let reason = missingReason;

  if (!buildingAuthorized) {
    valid = false;
    reason = 'Строительство запрещено (зона чужого шкафа или монумент)';
  } else if (gy < WATER_LEVEL - 0.35 || tooDeepWater) {
    valid = false;
    reason = 'Нельзя строить в глубокой воде';
  } else if (tooSteepFoundation) {
    valid = false;
    reason = 'Слишком крутой склон для фундамента';
  } else if (onRoad) {
    valid = false;
    reason = 'Нельзя строить на дороге';
  }

  return { x: gx, y: gy, z: gz, rotY, valid, reason };
}

/**
 * Authoritative Server Validation of structural placement coordinates + dependencies.
 * Rejects floating structures, unattached walls/doors/stairs/ceilings/roofs/hatches, and overlaps.
 */
export function validateBuildPlacementServer(
  buildType: StructureType,
  x: number,
  y: number,
  z: number,
  rotY: number,
  structuresIterable: Iterable<StructureState>,
  world: WorldQueryFns,
): { ok: boolean; reason?: string } {
  const structures: StructureState[] = Array.isArray(structuresIterable)
    ? structuresIterable
    : Array.from(structuresIterable);
  const cfg = BUILDING_CONFIG[buildType];
  if (!cfg) return { ok: false, reason: 'Неизвестный тип постройки!' };

  const terY = world.getTerrainHeight(x, z);
  const water = world.getWaterSurfaceAt(x, z);
  if (water.hasWater && !water.frozen && water.depth > 0.75) {
    return { ok: false, reason: 'Нельзя строить в глубокой воде!' };
  }
  if (y < WATER_LEVEL - 0.45) {
    return { ok: false, reason: 'Позиция ниже уровня воды!' };
  }
  if (world.getRoadFactor(x, z) > 0.45) {
    return { ok: false, reason: 'Строительство на дороге запрещено!' };
  }

  if (!cfg.isStructural) {
    // Deployables: cannot overlap another deployable, wall, or float in air above floor/terrain
    for (const s of structures) {
      if (!BUILDING_CONFIG[s.type]?.isStructural) {
        if (Math.hypot(x - s.x, z - s.z) < 0.85 && Math.abs(y - s.y) < 1.1) {
          return { ok: false, reason: 'Слишком близко к другому объекту!' };
        }
      } else if (isWallLikeType(s.type) || isDoorwayAttachType(s.type)) {
        if (Math.hypot(x - s.x, z - s.z) < 0.65 && Math.abs(y - s.y) < 2.2) {
          return { ok: false, reason: 'Объект пересекается со стеной!' };
        }
      }
    }
    const supportedOnFloor = structures.some(
      (s) =>
        (isFloorTileType(s.type) || s.type === 'balcony') &&
        Math.hypot(x - s.x, z - s.z) <= 2.3 &&
        Math.abs(y - getFloorTopY(s)) <= 0.55,
    );
    if (!supportedOnFloor && Math.abs(y - terY) > 1.35) {
      return { ok: false, reason: 'Объект должен стоять на земле или на фундаменте/полу!' };
    }
    return { ok: true };
  }

  if (buildType === 'foundation' || buildType === 'triangle_foundation') {
    if (world.getTerrainSlope(x, z) > 0.48) {
      return { ok: false, reason: 'Слишком крутой склон для фундамента!' };
    }
    if (hasTileOverlap(x, y, z, buildType, structures)) {
      return { ok: false, reason: 'Место занято другим фундаментом!' };
    }
    // Check if adjacent to another foundation; if not, must rest on terrain
    const hasAdjFoundation = structures.some((s) => {
      if (!isFoundationType(s.type)) return false;
      return getTileEdges(s).some((e) => {
        const distOut = buildType === 'foundation' ? GRID_SIZE * 0.5 : TRI_INRADIUS;
        const ex = e.x + Math.sin(e.rotY) * distOut;
        const ez = e.z + Math.cos(e.rotY) * distOut;
        return Math.hypot(x - ex, z - ez) < 0.7 && Math.abs(y - s.y) < 0.45;
      });
    });
    if (hasAdjFoundation) {
      if (y - terY > 2.2 || terY - y > 1.45) {
        return { ok: false, reason: 'Слишком большой перепад рельефа для стыковки фундамента!' };
      }
    } else if (Math.abs(y - (terY - 0.15)) > 0.85) {
      return { ok: false, reason: 'Фундамент должен опираться на землю!' };
    }
    return { ok: true };
  }

  if (isWallLikeType(buildType)) {
    if (hasWallOverlap(x, y, z, structures)) {
      return { ok: false, reason: 'На этой грани уже установлена стена!' };
    }
    const onEdge = structures.some((s) => {
      if (!isFloorTileType(s.type)) return false;
      return getTileEdges(s).some(
        (e) =>
          Math.hypot(x - e.x, z - e.z) < 0.7 &&
          Math.abs(y - e.topY) < 0.55 &&
          (angleDiff(rotY, e.rotY) < 0.35 || angleDiff(rotY, e.rotY + Math.PI) < 0.35),
      );
    });
    if (onEdge) return { ok: true };

    const stackedOnWall = structures.some((s) => {
      if (s.type !== 'wall' && s.type !== 'doorway' && s.type !== 'window_wall') return false;
      if (Math.hypot(x - s.x, z - s.z) >= 0.7 || Math.abs(y - (s.y + WALL_HEIGHT)) >= 0.55) return false;
      const sup = countCeilingSupports(s.x, y, s.z, structures, 2.8);
      return sup.adjCeilings > 0 || sup.pillars > 0;
    });
    if (!stackedOnWall) {
      return { ok: false, reason: 'Стена должна устанавливаться на фундамент или перекрытие!' };
    }
    return { ok: true };
  }

  if (buildType === 'door' || buildType === 'double_door') {
    const doorway = structures.find(
      (s) => s.type === 'doorway' && Math.hypot(x - s.x, z - s.z) < 0.85 && Math.abs(y - s.y) < 0.65,
    );
    if (!doorway) {
      return { ok: false, reason: 'Дверь можно установить только в дверной проём!' };
    }
    const occupied = structures.some(
      (s) =>
        (s.type === 'door' || s.type === 'double_door') &&
        Math.hypot(s.x - doorway.x, s.z - doorway.z) < 0.85 &&
        Math.abs(s.y - doorway.y) < 0.65,
    );
    if (occupied) {
      return { ok: false, reason: 'В этом дверном проёме уже установлена дверь!' };
    }
    return { ok: true };
  }

  if (buildType === 'shutter') {
    const win = structures.find(
      (s) => s.type === 'window_wall' && Math.hypot(x - s.x, z - s.z) < 0.85 && Math.abs(y - s.y) < 0.65,
    );
    if (!win) {
      return { ok: false, reason: 'Ставни устанавливаются только на оконную стену!' };
    }
    const occupied = structures.some(
      (s) => s.type === 'shutter' && Math.hypot(s.x - win.x, s.z - win.z) < 0.85 && Math.abs(s.y - win.y) < 0.65,
    );
    if (occupied) {
      return { ok: false, reason: 'На этом окне уже установлены ставни!' };
    }
    return { ok: true };
  }

  if (isStairType(buildType)) {
    const floor = structures.find(
      (s) =>
        isFloorTileType(s.type) &&
        Math.hypot(x - s.x, z - s.z) < 0.9 &&
        Math.abs(y - getFloorTopY(s)) < 0.55,
    );
    if (!floor) {
      return { ok: false, reason: 'Лестницу можно установить только на фундамент или перекрытие!' };
    }
    const blocked = structures.some(
      (s) =>
        (isStairType(s.type) || s.type === 'hatch') &&
        Math.hypot(x - s.x, z - s.z) < 1.75 &&
        Math.abs(y - s.y) < 1.2,
    );
    if (blocked) {
      return { ok: false, reason: 'Место уже занято лестницей или люком!' };
    }
    return { ok: true };
  }

  if (buildType === 'pillar') {
    const hasAnchor = structures.some((s) => {
      if (!isFloorTileType(s.type) && s.type !== 'pillar') return false;
      return getTileCorners(s).some(
        (c) => Math.hypot(x - c.x, z - c.z) < 0.7 && Math.abs(y - c.topY) < 0.55,
      );
    });
    if (!hasAnchor) {
      return { ok: false, reason: 'Опора устанавливается на угол или центр фундамента/пола!' };
    }
    if (structures.some((s) => s.type === 'pillar' && Math.hypot(x - s.x, z - s.z) < 0.65 && Math.abs(y - s.y) < 1.2)) {
      return { ok: false, reason: 'Здесь уже установлена опора!' };
    }
    return { ok: true };
  }

  if (buildType === 'ceiling' || buildType === 'triangle_ceiling' || buildType === 'hatch') {
    if (hasTileOverlap(x, y, z, buildType, structures)) {
      return { ok: false, reason: 'Этот проём уже перекрыт!' };
    }
    const sup = countCeilingSupports(x, y, z, structures);
    if (buildType === 'hatch') {
      if (sup.walls < 1 && sup.pillars < 1 && sup.adjCeilings < 2) {
        return { ok: false, reason: 'Люк должен крепиться в проёме со стенами или перекрытиями!' };
      }
      return { ok: true };
    }
    if (sup.walls < 1 && sup.pillars < 1 && !(sup.adjCeilings >= 1 && (sup.floorBelow || sup.adjCeilings >= 2))) {
      return { ok: false, reason: 'Потолок требует стену, колонну или смежное перекрытие!' };
    }
    return { ok: true };
  }

  if (buildType === 'balcony') {
    if (hasTileOverlap(x, y, z, 'balcony', structures)) {
      return { ok: false, reason: 'Здесь уже установлен балкон!' };
    }
    const attached = structures.some((s) => {
      if (s.type !== 'ceiling' && s.type !== 'triangle_ceiling' && s.type !== 'foundation') return false;
      return getTileEdges(s).some((e) => {
        const bx = e.x + Math.sin(e.rotY) * 1.05;
        const bz = e.z + Math.cos(e.rotY) * 1.05;
        return Math.hypot(x - bx, z - bz) < 0.85 && Math.abs(y - (e.topY - 0.28)) < 0.55;
      });
    });
    if (!attached) {
      return { ok: false, reason: 'Балкон должен крепиться к краю перекрытия или фундамента!' };
    }
    return { ok: true };
  }

  if (isRoofType(buildType)) {
    if (hasTileOverlap(x, y, z, buildType, structures)) {
      return { ok: false, reason: 'Здесь уже установлена крыша!' };
    }
    const hasBase = structures.some((s) => {
      const matchType =
        buildType === 'triangle_roof'
          ? s.type === 'triangle_ceiling' || s.type === 'triangle_foundation'
          : s.type === 'ceiling' || s.type === 'foundation';
      if (!matchType) return false;
      const ry =
        s.type === 'foundation' || s.type === 'triangle_foundation'
          ? s.y + 0.7 + WALL_HEIGHT
          : s.y + 0.28;
      if (Math.hypot(x - s.x, z - s.z) >= 0.9 || Math.abs(y - ry) >= 0.6) return false;
      if (s.type === 'ceiling' || s.type === 'triangle_ceiling') return true;
      const sup = countCeilingSupports(x, y, z, structures);
      return sup.walls >= 2 || sup.pillars >= 2;
    });
    if (!hasBase) {
      return { ok: false, reason: 'Крыша требует стены или перекрытие под ней!' };
    }
    return { ok: true };
  }

  return { ok: true };
}
