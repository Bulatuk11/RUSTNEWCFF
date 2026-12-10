import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  fbm,
  getBiome,
  getForestDensityAt,
  getPlainsFactor,
  getRoadFactor,
  getSwampFactor,
  getTerrainHeight,
  getTerrainSlope,
  getWaterSurfaceAt,
  isBuildableZone,
  POIS,
  ROAD_SEGMENTS,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  WORLD_MICRO_POIS,
  type MicroPoiDef,
} from '../shared/world.ts';
import { ensureUv2, type MaterialBank } from './materials.ts';
import type { VegetationQuality } from './settings.ts';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function mergeSafe(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = geos.map((g) => ensureUv2(g.index ? g.toNonIndexed() : g));
  const merged = mergeGeometries(norm, false);
  norm.forEach((g) => g.dispose());
  geos.forEach((g) => g.dispose());
  return ensureUv2(merged);
}

function displaceGeo(geo: THREE.BufferGeometry, amp: number, freq: number, seedVal: number): THREE.BufferGeometry {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n =
      Math.sin(x * freq + seedVal) * Math.cos(z * freq - seedVal * 0.7) * 0.6 +
      Math.sin((x + y + z) * freq * 1.9 + seedVal * 1.3) * 0.4;
    const len = Math.hypot(x, y, z) || 1;
    pos.setXYZ(i, x + (x / len) * n * amp, y + (y / len) * n * amp * 0.7, z + (z / len) * n * amp);
  }
  geo.computeVertexNormals();
  return geo;
}

interface Placement {
  x: number;
  y: number;
  z: number;
  rotY: number;
  rotX?: number;
  rotZ?: number;
  sx: number;
  sy: number;
  sz: number;
  color?: number;
}

interface CylinderCollider {
  x: number;
  yMin: number;
  yMax: number;
  z: number;
  r: number;
}

interface ObbCollider {
  x: number;
  yMin: number;
  yMax: number;
  z: number;
  rotY: number;
  hx: number;
  hz: number;
}

interface WorldChunk {
  cx: number;
  cz: number;
  centerX: number;
  centerZ: number;
  groupLod0: THREE.Group;
  groupLod1: THREE.Group;
  colliders: THREE.Box3[];
  cylinders: CylinderCollider[];
  obbs: ObbCollider[];
  walkableBoxes: THREE.Box3[];
  foliageMeshes: THREE.InstancedMesh[];
}

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

export class WorldEnvironmentRenderer {
  public readonly root = new THREE.Group();
  public readonly campfirePositions: THREE.Vector3[] = [];
  private readonly gridCols = 8;
  private chunks: WorldChunk[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private swayUniforms = {
    uWindTime: { value: 0 },
    uWindStrength: { value: 0.35 },
  };
  private swayMaterials: THREE.MeshStandardMaterial[] = [];
  private vegQuality: VegetationQuality = 'high';

  // Reusable geometries for instancing
  private largeBushGeo0: THREE.BufferGeometry;
  private largeBushGeo1: THREE.BufferGeometry;
  private smallShrubGeo0: THREE.BufferGeometry;
  private fernGeo0: THREE.BufferGeometry;
  private flowerGeo0: THREE.BufferGeometry;
  private mossGeo0: THREE.BufferGeometry;
  private forestPlantGeo0: THREE.BufferGeometry;
  private reedGeo0: THREE.BufferGeometry;
  private youngTrunkGeo0: THREE.BufferGeometry;
  private youngCanopyGeo0: THREE.BufferGeometry;
  private dryTreeGeo0: THREE.BufferGeometry;
  private fallenTreeGeo0: THREE.BufferGeometry;
  private snagGeo0: THREE.BufferGeometry;
  private rootGeo0: THREE.BufferGeometry;
  private boulderLargeGeo0: THREE.BufferGeometry;
  private boulderSmallGeo0: THREE.BufferGeometry;
  private groveTrunkGeo0: THREE.BufferGeometry;
  private groveCanopyGeo0: THREE.BufferGeometry;
  private groveTrunkGeo1: THREE.BufferGeometry;
  private groveCanopyGeo1: THREE.BufferGeometry;
  private fenceGeo0: THREE.BufferGeometry;

  constructor(private bank: MaterialBank) {
    // 1. Large Bush LOD0 & LOD1
    const lbParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2;
      const lobe = new THREE.DodecahedronGeometry(i === 0 ? 0.85 : 0.62, 1);
      displaceGeo(lobe, 0.16, 2.5, i * 2.1 + 1.3);
      lobe.scale(1.15, 0.82, 1.1);
      lobe.translate(i === 0 ? 0 : Math.cos(ang) * 0.48, i === 0 ? 0.65 : 0.48, i === 0 ? 0 : Math.sin(ang) * 0.48);
      lbParts.push(lobe);
    }
    this.largeBushGeo0 = mergeSafe(lbParts);
    this.largeBushGeo1 = ensureUv2(new THREE.DodecahedronGeometry(0.95, 0));
    this.largeBushGeo1.scale(1.2, 0.78, 1.2);
    this.largeBushGeo1.translate(0, 0.58, 0);

    // 2. Small Shrub
    const sbParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2;
      const lobe = new THREE.DodecahedronGeometry(0.42, 0);
      lobe.scale(1.15, 0.72, 1.08);
      lobe.translate(Math.cos(ang) * 0.22, 0.28 + (i % 2) * 0.08, Math.sin(ang) * 0.22);
      sbParts.push(lobe);
    }
    this.smallShrubGeo0 = mergeSafe(sbParts);

    // 3. Radial Fern Rosette
    const fParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2 + (i % 2) * 0.25;
      const frond = new THREE.ConeGeometry(0.24, 1.05, 4);
      frond.scale(1.0, 1.0, 0.14);
      frond.translate(0, 0.52, 0);
      frond.rotateX(0.72 + (i % 2) * 0.22);
      frond.rotateY(ang);
      frond.translate(0, 0.06, 0);
      fParts.push(frond);
    }
    this.fernGeo0 = mergeSafe(fParts);

    // 4. Wildflower Cluster (stems + blossom heads)
    const flParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2 + i * 0.4;
      const r = 0.12 + (i % 2) * 0.14;
      const head = new THREE.ConeGeometry(0.085, 0.06, 5);
      head.rotateX(Math.PI);
      head.translate(Math.cos(ang) * r, 0.28 + (i % 3) * 0.07, Math.sin(ang) * r);
      flParts.push(head);
    }
    this.flowerGeo0 = mergeSafe(flParts);

    // 5. Moss Cushion
    const mossParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const m = new THREE.DodecahedronGeometry(i === 0 ? 0.52 : 0.34, 1);
      m.scale(1.3, 0.28, 1.18);
      m.translate(i === 0 ? 0 : (i === 1 ? 0.36 : -0.32), 0.06, i === 0 ? 0 : 0.18);
      mossParts.push(m);
    }
    this.mossGeo0 = mergeSafe(mossParts);

    // 6. Broadleaf Forest Plant
    const fpParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const leaf = new THREE.BoxGeometry(0.24, 0.02, 0.56);
      leaf.translate(0, 0, 0.28);
      leaf.rotateX(-0.38);
      leaf.rotateY(ang);
      leaf.translate(0, 0.14, 0);
      fpParts.push(leaf);
    }
    this.forestPlantGeo0 = mergeSafe(fpParts);

    // 7. Reeds / Cattails (tall waterside stalks + seed head)
    const reedParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const ox = Math.sin(i * 2.1) * 0.26;
      const oz = Math.cos(i * 1.7) * 0.26;
      const h = 1.25 + (i % 3) * 0.32;
      const stalk = new THREE.CylinderGeometry(0.015, 0.028, h, 4);
      stalk.rotateZ((i % 2 === 0 ? 1 : -1) * 0.08);
      stalk.translate(ox, h * 0.5, oz);
      reedParts.push(stalk);
      if (i % 2 === 0) {
        const head = new THREE.CylinderGeometry(0.04, 0.04, 0.24, 5);
        head.rotateZ((i % 2 === 0 ? 1 : -1) * 0.08);
        head.translate(ox, h - 0.18, oz);
        reedParts.push(head);
      }
    }
    this.reedGeo0 = mergeSafe(reedParts);

    // 8. Young Sapling Tree
    const yt = new THREE.CylinderGeometry(0.055, 0.11, 2.4, 6);
    yt.translate(0, 1.2, 0);
    this.youngTrunkGeo0 = ensureUv2(yt);
    const ycParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const c = new THREE.DodecahedronGeometry(0.75 - i * 0.14, 0);
      c.scale(1.05, 0.9, 1.05);
      c.translate((i - 1) * 0.14, 2.1 + i * 0.58, (i % 2 - 0.5) * 0.18);
      ycParts.push(c);
    }
    this.youngCanopyGeo0 = mergeSafe(ycParts);

    // 9. Dry / Dead Twisted Tree
    const dtParts: THREE.BufferGeometry[] = [];
    const dtMain = new THREE.CylinderGeometry(0.1, 0.28, 4.4, 7);
    dtMain.rotateZ(0.08);
    dtMain.translate(0, 2.15, 0);
    dtParts.push(dtMain);
    for (let i = 0; i < 4; i++) {
      const ang = i * 1.65 + 0.3;
      const b = new THREE.CylinderGeometry(0.03, 0.09, 1.85, 5);
      b.rotateZ(Math.cos(ang) * 0.85);
      b.rotateX(Math.sin(ang) * 0.85);
      b.translate(Math.sin(ang) * 0.52, 2.3 + i * 0.45, Math.cos(ang) * 0.52);
      dtParts.push(b);
    }
    this.dryTreeGeo0 = mergeSafe(dtParts);

    // 10. Fallen Tree Log (trunk + broken stubs + upturned root disk)
    const ftParts: THREE.BufferGeometry[] = [];
    const log = new THREE.CylinderGeometry(0.22, 0.34, 5.8, 8);
    log.rotateZ(Math.PI * 0.5);
    log.translate(0, 0.24, 0);
    ftParts.push(log);
    for (let i = 0; i < 3; i++) {
      const stub = new THREE.CylinderGeometry(0.05, 0.1, 0.95, 5);
      stub.rotateX((i - 1) * 0.55);
      stub.rotateZ(0.35);
      stub.translate(-1.4 + i * 1.35, 0.48, (i % 2 === 0 ? 1 : -1) * 0.16);
      ftParts.push(stub);
    }
    const rootDisk = new THREE.DodecahedronGeometry(0.56, 0);
    rootDisk.scale(0.55, 1.0, 1.0);
    rootDisk.translate(2.85, 0.42, 0);
    ftParts.push(rootDisk);
    this.fallenTreeGeo0 = mergeSafe(ftParts);

    // 11. Driftwood / Snag (коряга)
    const snParts: THREE.BufferGeometry[] = [];
    const snBase = new THREE.CylinderGeometry(0.11, 0.24, 2.4, 6);
    snBase.rotateZ(1.08);
    snBase.translate(0, 0.42, 0);
    snParts.push(snBase);
    for (let i = 0; i < 3; i++) {
      const prong = new THREE.CylinderGeometry(0.025, 0.08, 1.1, 5);
      prong.rotateZ(0.35 + i * 0.35);
      prong.rotateY(i * 1.4);
      prong.translate(-0.4 + i * 0.42, 0.72 + i * 0.12, (i - 1) * 0.18);
      snParts.push(prong);
    }
    this.snagGeo0 = mergeSafe(snParts);

    // 12. Exposed Tree Root Cluster
    const rtParts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + 0.2;
      const r = new THREE.CylinderGeometry(0.05, 0.16, 1.8, 5);
      r.rotateZ(Math.PI * 0.42);
      r.rotateY(ang);
      r.translate(Math.cos(ang) * 0.65, 0.14, Math.sin(ang) * 0.65);
      rtParts.push(r);
    }
    this.rootGeo0 = mergeSafe(rtParts);

    // 13. Large Decorative Cliff/Field Boulder & Small Stone
    const b1 = new THREE.IcosahedronGeometry(1.75, 1);
    displaceGeo(b1, 0.42, 1.7, 5.4);
    b1.scale(1.25, 0.85, 1.08);
    b1.translate(0, 0.92, 0);
    const b2 = new THREE.DodecahedronGeometry(1.05, 1);
    displaceGeo(b2, 0.22, 2.2, 8.7);
    b2.translate(1.1, 0.56, 0.52);
    this.boulderLargeGeo0 = mergeSafe([b1, b2]);

    const sm1 = new THREE.DodecahedronGeometry(0.48, 0);
    sm1.scale(1.25, 0.68, 1.05);
    sm1.translate(0, 0.22, 0);
    const sm2 = new THREE.DodecahedronGeometry(0.3, 0);
    sm2.translate(0.42, 0.16, 0.2);
    this.boulderSmallGeo0 = mergeSafe([sm1, sm2]);

    // 14. Decorative Grove / Biome Trees (Birch / Deciduous / Alpine) LOD0 & LOD1
    const gt0 = new THREE.CylinderGeometry(0.16, 0.3, 4.8, 7);
    gt0.translate(0, 2.4, 0);
    this.groveTrunkGeo0 = ensureUv2(gt0);

    const gcParts0: THREE.BufferGeometry[] = [];
    const gcSpecs: [number, number, number, number][] = [
      [0, 4.9, 0, 1.65],
      [0.72, 4.5, 0.48, 1.15],
      [-0.68, 4.6, -0.44, 1.18],
      [0.12, 6.1, -0.1, 1.25],
    ];
    for (const [gx, gy, gz, gr] of gcSpecs) {
      const sph = new THREE.DodecahedronGeometry(gr, 1);
      displaceGeo(sph, gr * 0.18, 2.0, gx * 3.1 + gy);
      sph.scale(1.1, 0.82, 1.08);
      sph.translate(gx, gy, gz);
      gcParts0.push(sph);
    }
    this.groveCanopyGeo0 = mergeSafe(gcParts0);

    const gt1 = new THREE.CylinderGeometry(0.14, 0.28, 4.5, 5);
    gt1.translate(0, 2.25, 0);
    this.groveTrunkGeo1 = ensureUv2(gt1);
    const gc1 = new THREE.DodecahedronGeometry(1.85, 0);
    gc1.scale(1.05, 1.1, 1.05);
    gc1.translate(0, 5.1, 0);
    this.groveCanopyGeo1 = ensureUv2(gc1);

    // 15. Old Wooden Fence Segment (3.2m span)
    const fnParts: THREE.BufferGeometry[] = [];
    for (const fx of [-1.45, 0, 1.45]) {
      const post = new THREE.BoxGeometry(0.14, 1.28, 0.14);
      post.translate(fx, 0.6, 0);
      fnParts.push(post);
    }
    for (const fy of [0.42, 0.94]) {
      const rail = new THREE.BoxGeometry(3.05, 0.1, 0.07);
      rail.translate(0, fy, 0.06);
      fnParts.push(rail);
    }
    this.fenceGeo0 = mergeSafe(fnParts);

    this.geos.push(
      this.largeBushGeo0,
      this.largeBushGeo1,
      this.smallShrubGeo0,
      this.fernGeo0,
      this.flowerGeo0,
      this.mossGeo0,
      this.forestPlantGeo0,
      this.reedGeo0,
      this.youngTrunkGeo0,
      this.youngCanopyGeo0,
      this.dryTreeGeo0,
      this.fallenTreeGeo0,
      this.snagGeo0,
      this.rootGeo0,
      this.boulderLargeGeo0,
      this.boulderSmallGeo0,
      this.groveTrunkGeo0,
      this.groveCanopyGeo0,
      this.groveTrunkGeo1,
      this.groveCanopyGeo1,
      this.fenceGeo0,
    );

    this.buildWorldChunks();
  }

  private createSwayMaterial(base: THREE.MeshStandardMaterial, heightScale: number): THREE.MeshStandardMaterial {
    const mat = base.clone();
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.swayUniforms.uWindTime;
      shader.uniforms.uWindStrength = this.swayUniforms.uWindStrength;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
           uniform float uWindTime;
           uniform float uWindStrength;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           float hFrac = clamp(position.y / ${heightScale.toFixed(2)}, 0.0, 1.0);
           vec4 wPosS = instanceMatrix * vec4(position, 1.0);
           float gust = (0.35 + uWindStrength * 1.45);
           transformed.x += sin(uWindTime * 2.1 + wPosS.x * 0.14 + wPosS.z * 0.12) * 0.11 * hFrac * gust;
           transformed.z += cos(uWindTime * 1.65 + wPosS.z * 0.16 - wPosS.x * 0.11) * 0.08 * hFrac * gust;`,
        );
    };
    this.swayMaterials.push(mat);
    return mat;
  }

  private isNearMonument(x: number, z: number, extraPad = 10): boolean {
    for (const poi of POIS) {
      if (Math.hypot(x - poi.x, z - poi.z) < poi.radius + extraPad) return true;
    }
    return false;
  }

  private isNearMicroPoi(x: number, z: number, extraPad = 4): boolean {
    for (const mp of WORLD_MICRO_POIS) {
      if (Math.hypot(x - mp.x, z - mp.z) < mp.radius + extraPad) return true;
    }
    return false;
  }

  private buildWorldChunks() {
    const cellSize = (WORLD_HALF_SIZE * 2) / this.gridCols;
    const totalChunks = this.gridCols * this.gridCols;

    const bushSwayMat = this.createSwayMaterial(this.bank.foliage, 1.2);
    const swampBushMat = this.createSwayMaterial(this.bank.swampFoliage, 1.2);
    const dryBushMat = this.createSwayMaterial(this.bank.dryFoliage, 1.1);
    const snowBushMat = this.createSwayMaterial(this.bank.snowFoliage, 1.2);
    const reedSwayMat = this.createSwayMaterial(this.bank.reed, 1.5);
    const flowerSwayMat = this.createSwayMaterial(this.bank.flower, 0.45);

    for (let cz = 0; cz < this.gridCols; cz++) {
      for (let cx = 0; cx < this.gridCols; cx++) {
        const minX = -WORLD_HALF_SIZE + cx * cellSize;
        const minZ = -WORLD_HALF_SIZE + cz * cellSize;
        const centerX = minX + cellSize * 0.5;
        const centerZ = minZ + cellSize * 0.5;

        const chunk: WorldChunk = {
          cx,
          cz,
          centerX,
          centerZ,
          groupLod0: new THREE.Group(),
          groupLod1: new THREE.Group(),
          colliders: [],
          cylinders: [],
          obbs: [],
          walkableBoxes: [],
          foliageMeshes: [],
        };

        const rnd = seeded(7919 + cx * 313 + cz * 977);
        const largeBushes: Placement[] = [];
        const smallShrubs: Placement[] = [];
        const ferns: Placement[] = [];
        const flowers: Placement[] = [];
        const mosses: Placement[] = [];
        const forestPlants: Placement[] = [];
        const reeds: Placement[] = [];
        const youngTrees: Placement[] = [];
        const dryTrees: Placement[] = [];
        const fallenTrees: Placement[] = [];
        const snags: Placement[] = [];
        const roots: Placement[] = [];
        const largeBoulders: Placement[] = [];
        const smallStones: Placement[] = [];
        const groveTrees: Placement[] = [];
        const groveSnowTrees: Placement[] = [];
        const groveSwampTrees: Placement[] = [];
        const fences: Placement[] = [];

        // Clustered scatter across chunk
        const clusterCount = 14;
        for (let cl = 0; cl < clusterCount; cl++) {
          const clX = minX + 12 + rnd() * (cellSize - 24);
          const clZ = minZ + 12 + rnd() * (cellSize - 24);
          const clBiome = getBiome(clX, clZ);
          if (clBiome === 'ocean') continue;
          const clForest = getForestDensityAt(clX, clZ);
          const clPlains = getPlainsFactor(clX, clZ);
          const clSwamp = getSwampFactor(clX, clZ);

          // Leave scenic open buildable pockets free of dense brush/trees
          const buildClearing = isBuildableZone(clX, clZ) && fbm(clX * 0.014, clZ * 0.014, 2) < 0.44;
          const members = buildClearing ? 4 : clForest > 0.55 || clSwamp > 0.35 ? 14 : 9;

          for (let m = 0; m < members; m++) {
            const ang = rnd() * Math.PI * 2;
            const rad = Math.pow(rnd(), 0.7) * 26;
            const x = clX + Math.cos(ang) * rad;
            const z = clZ + Math.sin(ang) * rad;
            if (Math.abs(x) > WORLD_HALF_SIZE - 25 || Math.abs(z) > WORLD_HALF_SIZE - 25) continue;
            if (getRoadFactor(x, z) > 0.1 || this.isNearMonument(x, z, 10) || this.isNearMicroPoi(x, z, 4)) continue;

            const y = getTerrainHeight(x, z);
            const slope = getTerrainSlope(x, z);
            const water = getWaterSurfaceAt(x, z);
            const biome = getBiome(x, z);

            // Waterside & shallow water flora / driftwood / stones
            if (water.hasWater) {
              if (!water.frozen && water.depth < 0.7 && (water.kind === 'river' || water.kind === 'creek' || water.kind === 'lake' || water.kind === 'swamp')) {
                if (rnd() < 0.65) {
                  reeds.push({ x, y: y - 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.5, sy: 0.8 + rnd() * 0.5, sz: 0.8 + rnd() * 0.5 });
                } else if (rnd() < 0.45) {
                  snags.push({ x, y: y + 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.4, sy: 0.8 + rnd() * 0.4, sz: 0.8 + rnd() * 0.4 });
                }
              }
              continue;
            }

            // Near shore check (within ~5m above water edge)
            const nearShore = y < WATER_LEVEL + 2.4 && (biome === 'beach' || biome === 'swamp' || Math.abs(y - getWaterSurfaceAt(x + 4, z).waterY) < 1.6);
            if (nearShore && rnd() < 0.35) {
              smallStones.push({ x, y: y - 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.8, sy: 0.7 + rnd() * 0.5, sz: 0.9 + rnd() * 0.8 });
              if (rnd() < 0.35 && biome !== 'snow') {
                reeds.push({ x, y: y - 0.04, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.4, sy: 0.85 + rnd() * 0.45, sz: 0.9 + rnd() * 0.4 });
              }
            }

            // Steep slopes -> boulders & small rocks
            if (slope > 0.32) {
              if (rnd() < 0.45) {
                const sc = 0.75 + rnd() * 0.95;
                largeBoulders.push({ x, y: y - 0.35, z, rotY: rnd() * Math.PI * 2, sx: sc, sy: sc * (0.8 + rnd() * 0.4), sz: sc });
                chunk.colliders.push(new THREE.Box3(new THREE.Vector3(x - 1.35 * sc, y - 0.5, z - 1.35 * sc), new THREE.Vector3(x + 1.35 * sc, y + 1.8 * sc, z + 1.35 * sc)));
              } else {
                smallStones.push({ x, y: y - 0.08, z, rotY: rnd() * Math.PI * 2, sx: 1.0 + rnd(), sy: 0.8 + rnd() * 0.6, sz: 1.0 + rnd() });
              }
              continue;
            }

            if (buildClearing) {
              if (biome === 'plains' && rnd() < 0.7) {
                flowers.push({
                  x,
                  y,
                  z,
                  rotY: rnd() * Math.PI * 2,
                  sx: 0.9 + rnd() * 0.5,
                  sy: 0.9 + rnd() * 0.4,
                  sz: 0.9 + rnd() * 0.5,
                  color: rnd() < 0.35 ? 0xfef08a : rnd() < 0.7 ? 0xf8fafc : 0xc084fc,
                });
              }
              continue;
            }

            const roll = rnd();
            if (biome === 'forest') {
              if (roll < 0.16 && clForest > 0.5) {
                const sc = 0.85 + rnd() * 0.45;
                groveTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: sc, sy: sc * (0.9 + rnd() * 0.25), sz: sc });
              } else if (roll < 0.26 && clForest > 0.42) {
                youngTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.7 + rnd() * 0.5, sy: 0.7 + rnd() * 0.5, sz: 0.7 + rnd() * 0.5 });
              } else if (roll < 0.42) {
                largeBushes.push({ x, y: y - 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.6, sy: 0.75 + rnd() * 0.5, sz: 0.8 + rnd() * 0.6, color: 0x3b6e2f });
              } else if (roll < 0.6) {
                ferns.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.85 + rnd() * 0.55, sy: 0.8 + rnd() * 0.5, sz: 0.85 + rnd() * 0.55, color: 0x4b8736 });
              } else if (roll < 0.72) {
                mosses.push({ x, y: y - 0.02, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.8, sy: 0.9, sz: 0.9 + rnd() * 0.8 });
              } else if (roll < 0.83) {
                forestPlants.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.5, sy: 0.9 + rnd() * 0.4, sz: 0.9 + rnd() * 0.5, color: 0x3f7b33 });
              } else if (roll < 0.89 && clForest > 0.48) {
                fallenTrees.push({ x, y: y + 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.35, sy: 0.85, sz: 0.85 });
              } else if (roll < 0.94 && clForest > 0.5) {
                roots.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.85 + rnd() * 0.5, sy: 0.85, sz: 0.85 + rnd() * 0.5 });
              } else if (roll < 0.97) {
                smallShrubs.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.5, sy: 0.85 + rnd() * 0.4, sz: 0.9 + rnd() * 0.5, color: 0x457433 });
              } else {
                const sc = 0.7 + rnd() * 0.65;
                largeBoulders.push({ x, y: y - 0.25, z, rotY: rnd() * Math.PI * 2, sx: sc, sy: sc * 0.85, sz: sc });
                chunk.colliders.push(new THREE.Box3(new THREE.Vector3(x - 1.2 * sc, y - 0.4, z - 1.2 * sc), new THREE.Vector3(x + 1.2 * sc, y + 1.6 * sc, z + 1.2 * sc)));
              }
            } else if (biome === 'plains') {
              if (roll < 0.38) {
                flowers.push({
                  x,
                  y,
                  z,
                  rotY: rnd() * Math.PI * 2,
                  sx: 0.95 + rnd() * 0.6,
                  sy: 0.9 + rnd() * 0.5,
                  sz: 0.95 + rnd() * 0.6,
                  color: rnd() < 0.35 ? 0xfef08a : rnd() < 0.68 ? 0xf8fafc : rnd() < 0.86 ? 0xc084fc : 0xfb7185,
                });
              } else if (roll < 0.62) {
                smallShrubs.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.5, sy: 0.75 + rnd() * 0.4, sz: 0.8 + rnd() * 0.5, color: 0x5c8b39 });
              } else if (roll < 0.74 && clPlains > 0.35 && clForest > 0.42) {
                groveTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.85 + rnd() * 0.35, sy: 0.85 + rnd() * 0.35, sz: 0.85 + rnd() * 0.35 });
              } else if (roll < 0.86) {
                largeBushes.push({ x, y: y - 0.04, z, rotY: rnd() * Math.PI * 2, sx: 0.75 + rnd() * 0.45, sy: 0.75 + rnd() * 0.4, sz: 0.75 + rnd() * 0.45, color: 0x528233 });
              } else {
                smallStones.push({ x, y: y - 0.04, z, rotY: rnd() * Math.PI * 2, sx: 0.75 + rnd() * 0.65, sy: 0.7, sz: 0.75 + rnd() * 0.65 });
              }
            } else if (biome === 'swamp') {
              if (roll < 0.24) {
                groveSwampTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.85 + rnd() * 0.45, sy: 0.8 + rnd() * 0.3, sz: 0.85 + rnd() * 0.45 });
              } else if (roll < 0.34) {
                dryTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.75 + rnd() * 0.45, sy: 0.75 + rnd() * 0.4, sz: 0.75 + rnd() * 0.45 });
              } else if (roll < 0.56) {
                reeds.push({ x, y: y - 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.5, sy: 0.9 + rnd() * 0.5, sz: 0.9 + rnd() * 0.5 });
              } else if (roll < 0.72) {
                ferns.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.5, sy: 0.85 + rnd() * 0.5, sz: 0.9 + rnd() * 0.5, color: 0x4c682c });
              } else if (roll < 0.86) {
                snags.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.5, sy: 0.85, sz: 0.8 + rnd() * 0.5 });
              } else {
                mosses.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 1.0 + rnd() * 0.7, sy: 1.0, sz: 1.0 + rnd() * 0.7 });
              }
            } else if (biome === 'snow') {
              if (roll < 0.22 && clForest > 0.42) {
                groveSnowTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.85 + rnd() * 0.45, sy: 0.9 + rnd() * 0.4, sz: 0.85 + rnd() * 0.45 });
              } else if (roll < 0.32) {
                dryTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.75 + rnd() * 0.35, sy: 0.8, sz: 0.75 + rnd() * 0.35 });
              } else if (roll < 0.54) {
                largeBushes.push({ x, y: y - 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.7 + rnd() * 0.4, sy: 0.7 + rnd() * 0.3, sz: 0.7 + rnd() * 0.4, color: 0xdbeafe });
              } else if (roll < 0.78) {
                smallStones.push({ x, y: y - 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.8, sy: 0.85, sz: 0.9 + rnd() * 0.8 });
              } else {
                const sc = 0.7 + rnd() * 0.7;
                largeBoulders.push({ x, y: y - 0.25, z, rotY: rnd() * Math.PI * 2, sx: sc, sy: sc * 0.85, sz: sc });
                chunk.colliders.push(new THREE.Box3(new THREE.Vector3(x - 1.2 * sc, y - 0.4, z - 1.2 * sc), new THREE.Vector3(x + 1.2 * sc, y + 1.5 * sc, z + 1.2 * sc)));
              }
            } else if (biome === 'desert') {
              if (roll < 0.14) {
                dryTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.75 + rnd() * 0.35, sy: 0.75 + rnd() * 0.3, sz: 0.75 + rnd() * 0.35 });
              } else if (roll < 0.45) {
                smallShrubs.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.5, sy: 0.7 + rnd() * 0.4, sz: 0.8 + rnd() * 0.5, color: 0xb8964c });
              } else if (roll < 0.74) {
                smallStones.push({ x, y: y - 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.9, sy: 0.75 + rnd() * 0.5, sz: 0.8 + rnd() * 0.9 });
              } else {
                const sc = 0.8 + rnd() * 0.8;
                largeBoulders.push({ x, y: y - 0.25, z, rotY: rnd() * Math.PI * 2, sx: sc, sy: sc * 0.9, sz: sc });
                chunk.colliders.push(new THREE.Box3(new THREE.Vector3(x - 1.2 * sc, y - 0.4, z - 1.2 * sc), new THREE.Vector3(x + 1.2 * sc, y + 1.6 * sc, z + 1.2 * sc)));
              }
            } else if (biome === 'mountain') {
              if (roll < 0.3) {
                const sc = 0.85 + rnd() * 0.85;
                largeBoulders.push({ x, y: y - 0.3, z, rotY: rnd() * Math.PI * 2, sx: sc, sy: sc * 0.9, sz: sc });
                chunk.colliders.push(new THREE.Box3(new THREE.Vector3(x - 1.3 * sc, y - 0.5, z - 1.3 * sc), new THREE.Vector3(x + 1.3 * sc, y + 1.7 * sc, z + 1.3 * sc)));
              } else if (roll < 0.7) {
                smallStones.push({ x, y: y - 0.06, z, rotY: rnd() * Math.PI * 2, sx: 1.0 + rnd() * 0.9, sy: 0.85, sz: 1.0 + rnd() * 0.9 });
              } else if (roll < 0.86) {
                dryTrees.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.75, sy: 0.75, sz: 0.75 });
              } else {
                smallShrubs.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.85, sy: 0.8, sz: 0.85, color: 0x728456 });
              }
            } else if (biome === 'beach') {
              if (roll < 0.4) {
                smallStones.push({ x, y: y - 0.05, z, rotY: rnd() * Math.PI * 2, sx: 0.9 + rnd() * 0.7, sy: 0.7, sz: 0.9 + rnd() * 0.7 });
              } else if (roll < 0.72) {
                snags.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.8 + rnd() * 0.4, sy: 0.85, sz: 0.8 + rnd() * 0.4 });
              } else {
                smallShrubs.push({ x, y, z, rotY: rnd() * Math.PI * 2, sx: 0.85, sy: 0.75, sz: 0.85, color: 0x899a4d });
              }
            }
          }
        }

        // Old roadside/settlement fences
        for (let f = 0; f < 5; f++) {
          const fx = minX + 20 + rnd() * (cellSize - 40);
          const fz = minZ + 20 + rnd() * (cellSize - 40);
          const road = getRoadFactor(fx, fz);
          const y = getTerrainHeight(fx, fz);
          if (y > WATER_LEVEL + 1.2 && road < 0.05 && !this.isNearMonument(fx, fz, 15) && getTerrainSlope(fx, fz) < 0.2 && rnd() < 0.45) {
            const rot = rnd() * Math.PI;
            const segs = 2 + Math.floor(rnd() * 3);
            for (let s = 0; s < segs; s++) {
              const px = fx + Math.cos(rot) * s * 3.15;
              const pz = fz + Math.sin(rot) * s * 3.15;
              const py = getTerrainHeight(px, pz);
              if (py > WATER_LEVEL + 0.8 && getRoadFactor(px, pz) < 0.1) {
                fences.push({ x: px, y: py, z: pz, rotY: -rot, sx: 1, sy: 1, sz: 1 });
              }
            }
          }
        }

        // Helper to instantiate meshes
        const makeInst = (
          geo: THREE.BufferGeometry,
          mat: THREE.Material,
          items: Placement[],
          castShadow: boolean,
          receiveShadow: boolean,
          target: THREE.Group,
          trackVeg = false,
        ) => {
          if (items.length === 0) return;
          const im = new THREE.InstancedMesh(geo, mat, items.length);
          im.castShadow = castShadow;
          im.receiveShadow = receiveShadow;
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            _p.set(it.x, it.y, it.z);
            _e.set(it.rotX ?? 0, it.rotY, it.rotZ ?? 0);
            _q.setFromEuler(_e);
            _s.set(it.sx, it.sy, it.sz);
            _m.compose(_p, _q, _s);
            im.setMatrixAt(i, _m);
            if (it.color !== undefined) {
              _c.setHex(it.color);
              im.setColorAt(i, _c);
            }
          }
          im.instanceMatrix.needsUpdate = true;
          if (im.instanceColor) im.instanceColor.needsUpdate = true;
          im.computeBoundingSphere();
          target.add(im);
          if (trackVeg) chunk.foliageMeshes.push(im);
        };

        // LOD0 instanced foliage & props
        makeInst(this.largeBushGeo0, bushSwayMat, largeBushes, true, true, chunk.groupLod0, true);
        makeInst(this.smallShrubGeo0, bushSwayMat, smallShrubs, false, true, chunk.groupLod0, true);
        makeInst(this.fernGeo0, swampBushMat, ferns, false, true, chunk.groupLod0, true);
        makeInst(this.flowerGeo0, flowerSwayMat, flowers, false, false, chunk.groupLod0, true);
        makeInst(this.mossGeo0, this.bank.moss, mosses, false, true, chunk.groupLod0, true);
        makeInst(this.forestPlantGeo0, bushSwayMat, forestPlants, false, true, chunk.groupLod0, true);
        makeInst(this.reedGeo0, reedSwayMat, reeds, false, true, chunk.groupLod0, true);
        makeInst(this.youngTrunkGeo0, this.bank.birchBark, youngTrees, true, true, chunk.groupLod0);
        makeInst(this.youngCanopyGeo0, bushSwayMat, youngTrees, true, true, chunk.groupLod0, true);
        makeInst(this.dryTreeGeo0, this.bank.dryBark, dryTrees, true, true, chunk.groupLod0);
        makeInst(this.fallenTreeGeo0, this.bank.bark, fallenTrees, true, true, chunk.groupLod0);
        makeInst(this.snagGeo0, this.bank.dryBark, snags, false, true, chunk.groupLod0);
        makeInst(this.rootGeo0, this.bank.bark, roots, false, true, chunk.groupLod0);
        makeInst(this.boulderSmallGeo0, this.bank.rock, smallStones, false, true, chunk.groupLod0);
        makeInst(this.fenceGeo0, this.bank.tiers.wood, fences, true, true, chunk.groupLod0);

        // Large boulders in both LOD0 and LOD1
        makeInst(this.boulderLargeGeo0, this.bank.rock, largeBoulders, true, true, chunk.groupLod0);
        makeInst(this.boulderLargeGeo0, this.bank.rock, largeBoulders, false, false, chunk.groupLod1);

        // Grove decorative trees (forest, snow, swamp) with LOD0 + LOD1
        makeInst(this.groveTrunkGeo0, this.bank.birchBark, groveTrees, true, true, chunk.groupLod0);
        makeInst(this.groveCanopyGeo0, bushSwayMat, groveTrees, true, true, chunk.groupLod0);
        makeInst(this.groveTrunkGeo1, this.bank.birchBark, groveTrees, false, false, chunk.groupLod1);
        makeInst(this.groveCanopyGeo1, this.bank.foliage, groveTrees, false, false, chunk.groupLod1);

        makeInst(this.groveTrunkGeo0, this.bank.bark, groveSnowTrees, true, true, chunk.groupLod0);
        makeInst(this.groveCanopyGeo0, snowBushMat, groveSnowTrees, true, true, chunk.groupLod0);
        makeInst(this.groveTrunkGeo1, this.bank.bark, groveSnowTrees, false, false, chunk.groupLod1);
        makeInst(this.groveCanopyGeo1, this.bank.snowFoliage, groveSnowTrees, false, false, chunk.groupLod1);

        makeInst(this.groveTrunkGeo0, this.bank.dryBark, groveSwampTrees, true, true, chunk.groupLod0);
        makeInst(this.groveCanopyGeo0, swampBushMat, groveSwampTrees, true, true, chunk.groupLod0);
        makeInst(this.groveTrunkGeo1, this.bank.dryBark, groveSwampTrees, false, false, chunk.groupLod1);
        makeInst(this.groveCanopyGeo1, this.bank.swampFoliage, groveSwampTrees, false, false, chunk.groupLod1);

        // Also put large bushes in LOD1 as coarse silhouettes
        makeInst(this.largeBushGeo1, this.bank.foliage, largeBushes, false, false, chunk.groupLod1, true);
        makeInst(this.dryTreeGeo0, this.bank.dryBark, dryTrees, false, false, chunk.groupLod1);

        // Populate accurate spatial colliders for all solid world objects in this chunk
        for (const t of groveTrees) {
          chunk.cylinders.push({ x: t.x, yMin: t.y - 0.5, yMax: t.y + 5.8 * t.sy, z: t.z, r: 0.36 * t.sx });
        }
        for (const t of groveSnowTrees) {
          chunk.cylinders.push({ x: t.x, yMin: t.y - 0.5, yMax: t.y + 5.8 * t.sy, z: t.z, r: 0.36 * t.sx });
        }
        for (const t of groveSwampTrees) {
          chunk.cylinders.push({ x: t.x, yMin: t.y - 0.5, yMax: t.y + 5.5 * t.sy, z: t.z, r: 0.36 * t.sx });
        }
        for (const t of youngTrees) {
          chunk.cylinders.push({ x: t.x, yMin: t.y - 0.5, yMax: t.y + 3.4 * t.sy, z: t.z, r: 0.24 * t.sx });
        }
        for (const t of dryTrees) {
          chunk.cylinders.push({ x: t.x, yMin: t.y - 0.5, yMax: t.y + 4.4 * t.sy, z: t.z, r: 0.28 * t.sx });
        }
        for (const t of snags) {
          chunk.cylinders.push({ x: t.x, yMin: t.y - 0.5, yMax: t.y + 2.2 * t.sy, z: t.z, r: 0.28 * t.sx });
        }
        for (const t of fallenTrees) {
          const c = Math.cos(t.rotY);
          const s = Math.sin(t.rotY);
          for (const along of [-1.45, 0, 1.45]) {
            chunk.cylinders.push({
              x: t.x + c * along * t.sx,
              yMin: t.y - 0.35,
              yMax: t.y + 0.72 * t.sy,
              z: t.z - s * along * t.sx,
              r: 0.34 * t.sy,
            });
          }
        }
        // Decorative bushes remain visual-only foliage so terrain/vegetation settings never create invisible walls.
        for (const st of smallStones) {
          if (st.sx >= 0.85) {
            chunk.cylinders.push({ x: st.x, yMin: st.y - 0.3, yMax: st.y + 0.78 * st.sy, z: st.z, r: 0.45 * st.sx });
          }
        }
        for (const f of fences) {
          chunk.obbs.push({ x: f.x, yMin: f.y - 0.3, yMax: f.y + 1.25 * f.sy, z: f.z, rotY: f.rotY, hx: 1.62 * f.sx, hz: 0.18 * f.sz });
        }

        this.chunks.push(chunk);
        this.root.add(chunk.groupLod0, chunk.groupLod1);
      }
    }

    // 2. Roadside Utility Power Lines along major road segments
    this.buildPowerLines(cellSize);

    // 3. Abandoned Cars & Trucks along road shoulders
    this.buildRoadsideVehicles(cellSize);

    // 4. All 23 Micro-POIs (Checkpoints, Camps, Ruins, Shacks, Caves, Ruined Bridges)
    this.buildMicroPois(cellSize);
  }

  private chunkFor(x: number, z: number, cellSize: number): WorldChunk {
    const gx = THREE.MathUtils.clamp(Math.floor((x + WORLD_HALF_SIZE) / cellSize), 0, this.gridCols - 1);
    const gz = THREE.MathUtils.clamp(Math.floor((z + WORLD_HALF_SIZE) / cellSize), 0, this.gridCols - 1);
    return this.chunks[gz * this.gridCols + gx];
  }

  private buildPowerLines(cellSize: number) {
    const poleGeoParts: THREE.BufferGeometry[] = [];
    const mainPole = new THREE.CylinderGeometry(0.12, 0.16, 7.6, 6);
    mainPole.translate(0, 3.8, 0);
    poleGeoParts.push(mainPole);
    const crossArm = new THREE.BoxGeometry(2.4, 0.14, 0.14);
    crossArm.translate(0, 7.1, 0);
    poleGeoParts.push(crossArm);
    const brace = new THREE.BoxGeometry(0.08, 0.9, 0.08);
    brace.rotateZ(0.68);
    brace.translate(0.42, 6.75, 0);
    poleGeoParts.push(brace);
    const braceL = new THREE.BoxGeometry(0.08, 0.9, 0.08);
    braceL.rotateZ(-0.68);
    braceL.translate(-0.42, 6.75, 0);
    poleGeoParts.push(braceL);
    const poleGeo = mergeSafe(poleGeoParts);
    this.geos.push(poleGeo);

    const wireMat = new THREE.LineBasicMaterial({ color: 0x1e2124, transparent: true, opacity: 0.72 });

    // Place poles & wires along main segments (select every 2nd segment to avoid clutter)
    for (let sIdx = 0; sIdx < ROAD_SEGMENTS.length; sIdx++) {
      const [x1, z1, x2, z2] = ROAD_SEGMENTS[sIdx];
      const segLen = Math.hypot(x2 - x1, z2 - z1);
      if (segLen < 90) continue;
      const dx = (x2 - x1) / segLen;
      const dz = (z2 - z1) / segLen;
      const nx = -dz;
      const nz = dx;
      const yaw = Math.atan2(dx, dz);

      const steps = Math.max(2, Math.floor(segLen / 56));
      let prevLeft: THREE.Vector3 | null = null;
      let prevRight: THREE.Vector3 | null = null;

      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const px = x1 + (x2 - x1) * t + nx * 6.8;
        const pz = z1 + (z2 - z1) * t + nz * 6.8;
        const py = getTerrainHeight(px, pz);
        if (py < WATER_LEVEL + 0.8 || this.isNearMonument(px, pz, 12) || this.isNearMicroPoi(px, pz, 6)) {
          prevLeft = null;
          prevRight = null;
          continue;
        }
        const ch = this.chunkFor(px, pz, cellSize);
        const pole = new THREE.Mesh(poleGeo, this.bank.walnutWood);
        pole.position.set(px, py - 0.15, pz);
        pole.rotation.y = yaw;
        pole.castShadow = true;
        ch.groupLod0.add(pole);
        // Simple distant silhouette
        const poleFar = new THREE.Mesh(poleGeo, this.bank.walnutWood);
        poleFar.position.set(px, py - 0.15, pz);
        poleFar.rotation.y = yaw;
        ch.groupLod1.add(poleFar);
        ch.cylinders.push({ x: px, yMin: py - 0.4, yMax: py + 7.4, z: pz, r: 0.22 });

        const curLeft = new THREE.Vector3(px + Math.cos(yaw) * 1.05, py + 7.05, pz - Math.sin(yaw) * 1.05);
        const curRight = new THREE.Vector3(px - Math.cos(yaw) * 1.05, py + 7.05, pz + Math.sin(yaw) * 1.05);
        if (prevLeft && prevRight) {
          for (const [a, b] of [
            [prevLeft, curLeft],
            [prevRight, curRight],
          ]) {
            const pts: THREE.Vector3[] = [];
            for (let k = 0; k <= 6; k++) {
              const u = k / 6;
              const sag = Math.sin(u * Math.PI) * 1.35;
              pts.push(new THREE.Vector3(THREE.MathUtils.lerp(a.x, b.x, u), THREE.MathUtils.lerp(a.y, b.y, u) - sag, THREE.MathUtils.lerp(a.z, b.z, u)));
            }
            const wireGeo = new THREE.BufferGeometry().setFromPoints(pts);
            this.geos.push(wireGeo);
            const line = new THREE.Line(wireGeo, wireMat);
            ch.groupLod0.add(line);
          }
        }
        prevLeft = curLeft;
        prevRight = curRight;
      }
    }
  }

  private createAbandonedVehicle(isTruck: boolean, paintTint: number): THREE.Group {
    const g = new THREE.Group();
    const bodyMat = this.bank.carBody.clone();
    bodyMat.color.setHex(paintTint);
    this.swayMaterials.push(bodyMat);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(isTruck ? 2.15 : 1.85, 0.58, isTruck ? 5.6 : 4.25), bodyMat);
    chassis.position.y = 0.62;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    g.add(chassis);

    const cab = new THREE.Mesh(new THREE.BoxGeometry(isTruck ? 1.98 : 1.66, 0.72, isTruck ? 1.65 : 1.95), bodyMat);
    cab.position.set(0, 1.24, isTruck ? 1.05 : -0.2);
    cab.castShadow = true;
    g.add(cab);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(isTruck ? 1.84 : 1.54, 0.44, isTruck ? 1.48 : 1.72), this.bank.carGlass);
    glass.position.set(0, 1.26, isTruck ? 1.05 : -0.2);
    g.add(glass);

    if (isTruck) {
      // Cargo bed walls
      const bedL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 2.75), this.bank.rustMetal);
      bedL.position.set(-0.98, 1.15, -1.25);
      const bedR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 2.75), this.bank.rustMetal);
      bedR.position.set(0.98, 1.15, -1.25);
      const bedB = new THREE.Mesh(new THREE.BoxGeometry(2.08, 0.62, 0.12), this.bank.rustMetal);
      bedB.position.set(0, 1.15, -2.56);
      g.add(bedL, bedR, bedB);
    }

    const bumperF = new THREE.Mesh(new THREE.BoxGeometry(isTruck ? 2.22 : 1.9, 0.18, 0.2), this.bank.darkSteel);
    bumperF.position.set(0, 0.44, isTruck ? 2.84 : 2.16);
    const bumperR = new THREE.Mesh(new THREE.BoxGeometry(isTruck ? 2.22 : 1.9, 0.18, 0.2), this.bank.darkSteel);
    bumperR.position.set(0, 0.44, isTruck ? -2.84 : -2.16);
    g.add(bumperF, bumperR);

    const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.28, 10);
    wheelGeo.rotateZ(Math.PI * 0.5);
    this.geos.push(wheelGeo);
    const wz = isTruck ? [-1.75, 1.75] : [-1.32, 1.32];
    const wx = isTruck ? [-1.02, 1.02] : [-0.88, 0.88];
    for (const x of wx) {
      for (const z of wz) {
        const w = new THREE.Mesh(wheelGeo, this.bank.tireRubber);
        w.position.set(x, 0.36, z);
        w.castShadow = true;
        g.add(w);
      }
    }
    return g;
  }

  private buildRoadsideVehicles(cellSize: number) {
    const rnd = seeded(441188);
    const colors = [0x6e4236, 0x4b5c49, 0x5c6873, 0x8b6e3c, 0x733a3a];
    for (let sIdx = 0; sIdx < ROAD_SEGMENTS.length; sIdx++) {
      if (rnd() > 0.68) continue;
      const [x1, z1, x2, z2] = ROAD_SEGMENTS[sIdx];
      const t = 0.28 + rnd() * 0.44;
      const len = Math.hypot(x2 - x1, z2 - z1) || 1;
      const nx = -(z2 - z1) / len;
      const nz = (x2 - x1) / len;
      const side = rnd() > 0.5 ? 1 : -1;
      const vx = x1 + (x2 - x1) * t + nx * side * (4.8 + rnd() * 2.5);
      const vz = z1 + (z2 - z1) * t + nz * side * (4.8 + rnd() * 2.5);
      const vy = getTerrainHeight(vx, vz);
      if (vy < WATER_LEVEL + 1.0 || this.isNearMonument(vx, vz, 14) || this.isNearMicroPoi(vx, vz, 8) || getTerrainSlope(vx, vz) > 0.22) {
        continue;
      }

      const isTruck = rnd() > 0.55;
      const veh = this.createAbandonedVehicle(isTruck, colors[Math.floor(rnd() * colors.length)]);
      const rot = Math.atan2(x2 - x1, z2 - z1) + (rnd() - 0.5) * 0.9;
      veh.position.set(vx, vy - 0.08, vz);
      veh.rotation.y = rot;
      veh.rotation.z = (rnd() - 0.5) * 0.14;
      const ch = this.chunkFor(vx, vz, cellSize);
      ch.groupLod0.add(veh);

      const farVeh = veh.clone();
      ch.groupLod1.add(farVeh);

      const hx = isTruck ? 1.15 : 0.98;
      const hz = isTruck ? 2.9 : 2.2;
      ch.obbs.push({ x: vx, yMin: vy - 0.4, yMax: vy + 2.0, z: vz, rotY: rot, hx, hz });
    }
  }

  private buildMicroPois(cellSize: number) {
    for (const mp of WORLD_MICRO_POIS) {
      const ch = this.chunkFor(mp.x, mp.z, cellSize);
      const group = this.createMicroPoiGroup(mp, ch);
      ch.groupLod0.add(group);
      // Lightweight LOD1 version
      const far = group.clone();
      ch.groupLod1.add(far);
    }
  }

  private createMicroPoiGroup(mp: MicroPoiDef, chunk: WorldChunk): THREE.Group {
    const g = new THREE.Group();
    const y = getTerrainHeight(mp.x, mp.z);
    g.position.set(mp.x, y, mp.z);
    g.rotation.y = mp.rotY;

    const addWorldBox = (lx: number, ly: number, lz: number, hx: number, hy: number, hz: number, walkable = false) => {
      const cos = Math.cos(mp.rotY);
      const sin = Math.sin(mp.rotY);
      const wx = mp.x + lx * cos + lz * sin;
      const wz = mp.z - lx * sin + lz * cos;
      if (walkable) {
        const box = new THREE.Box3(new THREE.Vector3(wx - hx, y + ly - hy, wz - hz), new THREE.Vector3(wx + hx, y + ly + hy, wz + hz));
        chunk.colliders.push(box);
        chunk.walkableBoxes.push(box);
      } else {
        chunk.obbs.push({ x: wx, yMin: y + ly - hy, yMax: y + ly + hy, z: wz, rotY: mp.rotY, hx, hz });
      }
    };

    if (mp.kind === 'checkpoint') {
      // Concrete Jersey Barriers + Sandbag Bunkers + Guard Booth + Barrier Arm
      for (const bx of [-3.6, 3.6]) {
        const barrier = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.05, 0.72), this.bank.concrete);
        barrier.position.set(bx, 0.5, 2.2);
        barrier.castShadow = true;
        barrier.receiveShadow = true;
        g.add(barrier);
        addWorldBox(bx, 0.5, 2.2, 1.4, 0.55, 0.5);
      }
      // Guard booth
      const boothBody = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.5, 2.4), this.bank.tiers.metal);
      boothBody.position.set(-4.2, 1.25, -1.6);
      boothBody.castShadow = true;
      boothBody.receiveShadow = true;
      const boothRoof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.16, 2.7), this.bank.rustMetal);
      boothRoof.position.set(-4.2, 2.56, -1.6);
      g.add(boothBody, boothRoof);
      addWorldBox(-4.2, 1.25, -1.6, 1.35, 1.35, 1.25, true);

      // Roadblock pole + red-yellow boom arm
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.35, 8), this.bank.darkSteel);
      post.position.set(3.2, 0.65, -0.8);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.2, 6), this.bank.hazardYellow);
      arm.rotation.z = Math.PI * 0.44;
      arm.position.set(0.8, 1.45, -0.8);
      g.add(post, arm);
    } else if (mp.kind === 'camp') {
      // Sloped Canvas Tarp Tent + Stone Fire Ring + Glowing Embers + Sitting Logs
      const tentRoof = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 2.8), this.bank.tarpCanvas);
      tentRoof.position.set(-2.2, 1.35, -1.4);
      tentRoof.rotation.x = 0.34;
      tentRoof.castShadow = true;
      g.add(tentRoof);
      for (const px of [-3.6, -0.8]) {
        const pF = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.85, 6), this.bank.bark);
        pF.position.set(px, 0.9, -0.1);
        const pB = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.95, 6), this.bank.bark);
        pB.position.set(px, 0.45, -2.6);
        g.add(pF, pB);
      }

      // Stone fire ring
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const st = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), this.bank.rock);
        st.position.set(Math.cos(ang) * 0.72, 0.12, Math.sin(ang) * 0.72);
        g.add(st);
      }
      const ember = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff6b1a }));
      ember.scale.set(1.2, 0.45, 1.2);
      ember.position.set(0, 0.1, 0);
      g.add(ember);
      this.campfirePositions.push(new THREE.Vector3(mp.x, y + 0.6, mp.z));

      // Sitting logs
      for (const lz of [1.8, -1.8]) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.24, 2.2, 7), this.bank.bark);
        log.rotation.z = Math.PI * 0.5;
        log.position.set(1.6, 0.2, lz);
        log.castShadow = true;
        g.add(log);
      }
    } else if (mp.kind === 'ruin') {
      // Crumbling Stone Walls & Broken Pillars
      const wallA = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.6, 0.65), this.bank.tiers.stone);
      wallA.position.set(0, 1.2, -3.2);
      wallA.castShadow = true;
      wallA.receiveShadow = true;
      addWorldBox(0, 1.2, -3.2, 2.7, 1.35, 0.4);

      const wallB = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.8, 4.4), this.bank.tiers.stone);
      wallB.position.set(-2.5, 0.85, -1.1);
      wallB.castShadow = true;
      wallB.receiveShadow = true;
      addWorldBox(-2.5, 0.85, -1.1, 0.4, 0.95, 2.2);

      const wallC = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.25, 2.8), this.bank.tiers.stone);
      wallC.position.set(2.5, 0.58, -1.8);
      wallC.castShadow = true;
      addWorldBox(2.5, 0.58, -1.8, 0.4, 0.7, 1.4);

      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.75, 3.1, 0.75), this.bank.concrete);
      pillar.position.set(2.4, 1.45, 2.1);
      pillar.castShadow = true;
      addWorldBox(2.4, 1.45, 2.1, 0.45, 1.55, 0.45);
      g.add(wallA, wallB, wallC, pillar);
    } else if (mp.kind === 'shack') {
      // Abandoned Wooden Plank Cabin with open front doorway & tin roof
      const floor = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.28, 4.4), this.bank.tiers.wood);
      floor.position.set(0, 0.14, 0);
      floor.receiveShadow = true;
      addWorldBox(0, 0.14, 0, 2.2, 0.2, 2.2, true);

      const wBack = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.6, 0.22), this.bank.tiers.wood);
      wBack.position.set(0, 1.5, -2.1);
      wBack.castShadow = true;
      addWorldBox(0, 1.5, -2.1, 2.2, 1.3, 0.2);

      const wLeft = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.6, 4.4), this.bank.tiers.wood);
      wLeft.position.set(-2.1, 1.5, 0);
      wLeft.castShadow = true;
      addWorldBox(-2.1, 1.5, 0, 0.2, 1.3, 2.2);

      const wRight = new THREE.Mesh(new THREE.BoxGeometry(0.22, 2.6, 4.4), this.bank.tiers.wood);
      wRight.position.set(2.1, 1.5, 0);
      wRight.castShadow = true;
      addWorldBox(2.1, 1.5, 0, 0.2, 1.3, 2.2);

      const fLeft = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.6, 0.22), this.bank.tiers.wood);
      fLeft.position.set(-1.5, 1.5, 2.1);
      const fRight = new THREE.Mesh(new THREE.BoxGeometry(1.4, 2.6, 0.22), this.bank.tiers.wood);
      fRight.position.set(1.5, 1.5, 2.1);
      addWorldBox(-1.5, 1.5, 2.1, 0.72, 1.3, 0.2);
      addWorldBox(1.5, 1.5, 2.1, 0.72, 1.3, 0.2);

      const roof = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.14, 4.9), this.bank.rustMetal);
      roof.position.set(0, 2.95, 0);
      roof.rotation.x = 0.14;
      roof.castShadow = true;
      g.add(floor, wBack, wLeft, wRight, fLeft, fRight, roof);
    } else if (mp.kind === 'cave') {
      // Walk-in Rocky Hillside Cavern Arch built from massive boulders
      const pillarL = new THREE.Mesh(this.boulderLargeGeo0, this.bank.rock);
      pillarL.scale.set(1.6, 2.1, 2.2);
      pillarL.position.set(-3.2, -0.3, 0);
      pillarL.castShadow = true;
      pillarL.receiveShadow = true;
      addWorldBox(-3.2, 1.4, 0, 1.8, 2.5, 2.8);

      const pillarR = new THREE.Mesh(this.boulderLargeGeo0, this.bank.rock);
      pillarR.scale.set(1.6, 2.1, 2.2);
      pillarR.position.set(3.2, -0.3, 0);
      pillarR.castShadow = true;
      pillarR.receiveShadow = true;
      addWorldBox(3.2, 1.4, 0, 1.8, 2.5, 2.8);

      const backWall = new THREE.Mesh(this.boulderLargeGeo0, this.bank.rock);
      backWall.scale.set(2.5, 2.2, 1.5);
      backWall.position.set(0, -0.2, -4.4);
      backWall.castShadow = true;
      addWorldBox(0, 1.4, -4.4, 3.6, 2.5, 1.8);

      const cap = new THREE.Mesh(this.boulderLargeGeo0, this.bank.rock);
      cap.scale.set(2.8, 1.15, 2.6);
      cap.position.set(0, 2.55, -1.5);
      cap.castShadow = true;
      cap.receiveShadow = true;
      g.add(pillarL, pillarR, backWall, cap);
    } else if (mp.kind === 'ruined_bridge') {
      // Broken Concrete/Timber Bridge Abutments + Collapsed Tilted Spans over stream/river
      const abutA = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.4, 3.2), this.bank.concrete);
      abutA.position.set(0, 0.8, -5.2);
      abutA.castShadow = true;
      abutA.receiveShadow = true;
      addWorldBox(0, 0.8, -5.2, 2.2, 1.2, 1.6, true);

      const abutB = new THREE.Mesh(new THREE.BoxGeometry(4.4, 2.4, 3.2), this.bank.concrete);
      abutB.position.set(0, 0.8, 5.2);
      abutB.castShadow = true;
      abutB.receiveShadow = true;
      addWorldBox(0, 0.8, 5.2, 2.2, 1.2, 1.6, true);

      const spanA = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.35, 5.2), this.bank.tiers.wood);
      spanA.position.set(0, 1.45, -1.8);
      spanA.rotation.x = 0.26;
      spanA.castShadow = true;
      addWorldBox(0, 1.45, -1.8, 2.0, 0.4, 2.4, true);

      const spanB = new THREE.Mesh(new THREE.BoxGeometry(4.0, 0.35, 4.4), this.bank.tiers.wood);
      spanB.position.set(0.2, 1.2, 2.2);
      spanB.rotation.x = -0.32;
      spanB.rotation.z = 0.08;
      spanB.castShadow = true;
      addWorldBox(0.2, 1.2, 2.2, 2.0, 0.4, 2.1, true);
      g.add(abutA, abutB, spanA, spanB);
    }

    return g;
  }

  public update(elapsed: number, windStrength: number) {
    this.swayUniforms.uWindTime.value = elapsed;
    this.swayUniforms.uWindStrength.value = windStrength;
  }

  private cullSphere = new THREE.Sphere();

  public updateVisibility(playerX: number, playerZ: number, drawDistance: number, frustum?: THREE.Frustum) {
    const chunkHalfDiag = (WORLD_HALF_SIZE / this.gridCols) * 1.45;
    const maxDist = drawDistance + chunkHalfDiag;
    const lodSwitch = Math.min(drawDistance * 0.56, 240);
    const sphereRad = chunkHalfDiag + 20;

    for (const ch of this.chunks) {
      const dist = Math.hypot(ch.centerX - playerX, ch.centerZ - playerZ);
      if (dist > maxDist) {
        ch.groupLod0.visible = false;
        ch.groupLod1.visible = false;
        continue;
      }
      if (frustum && dist > 110) {
        this.cullSphere.center.set(ch.centerX, 12, ch.centerZ);
        this.cullSphere.radius = sphereRad;
        if (!frustum.intersectsSphere(this.cullSphere)) {
          ch.groupLod0.visible = false;
          ch.groupLod1.visible = false;
          continue;
        }
      }
      if (dist > lodSwitch + chunkHalfDiag * 0.35) {
        ch.groupLod0.visible = false;
        ch.groupLod1.visible = true;
      } else {
        ch.groupLod0.visible = true;
        ch.groupLod1.visible = false;
      }
    }
  }

  public applyQuality(q: VegetationQuality) {
    this.vegQuality = q;
    const frac = q === 'off' ? 0 : q === 'low' ? 0.25 : q === 'medium' ? 0.6 : 1.0;
    for (const ch of this.chunks) {
      for (const im of ch.foliageMeshes) {
        const baseCount = im.instanceMatrix.count;
        im.count = Math.floor(baseCount * frac);
        im.visible = q !== 'off' && im.count > 0;
      }
    }
  }

  public collidesHorizontally(x: number, y: number, z: number, radius = 0.42): boolean {
    const cellSize = (WORLD_HALF_SIZE * 2) / this.gridCols;
    const gx = THREE.MathUtils.clamp(Math.floor((x + WORLD_HALF_SIZE) / cellSize), 0, this.gridCols - 1);
    const gz = THREE.MathUtils.clamp(Math.floor((z + WORLD_HALF_SIZE) / cellSize), 0, this.gridCols - 1);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const cx = gx + ox;
        const cz = gz + oz;
        if (cx < 0 || cx >= this.gridCols || cz < 0 || cz >= this.gridCols) continue;
        const ch = this.chunks[cz * this.gridCols + cx];
        for (const box of ch.colliders) {
          if (y + 1.5 > box.min.y && y + 0.42 < box.max.y) {
            if (x + radius > box.min.x && x - radius < box.max.x && z + radius > box.min.z && z - radius < box.max.z) {
              return true;
            }
          }
        }
        for (const cyl of ch.cylinders) {
          if (y + 1.5 > cyl.yMin && y + 0.42 < cyl.yMax) {
            const sumR = cyl.r + radius;
            const dx = x - cyl.x;
            const dz = z - cyl.z;
            if (dx * dx + dz * dz < sumR * sumR) {
              return true;
            }
          }
        }
        for (const obb of ch.obbs) {
          if (y + 1.5 > obb.yMin && y + 0.42 < obb.yMax) {
            const cos = Math.cos(-obb.rotY);
            const sin = Math.sin(-obb.rotY);
            const rx = x - obb.x;
            const rz = z - obb.z;
            const lx = rx * cos + rz * sin;
            const lz = -rx * sin + rz * cos;
            if (Math.abs(lx) < obb.hx + radius && Math.abs(lz) < obb.hz + radius) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  public getFloorHeightAt(x: number, y: number, z: number): number | null {
    const cellSize = (WORLD_HALF_SIZE * 2) / this.gridCols;
    const gx = THREE.MathUtils.clamp(Math.floor((x + WORLD_HALF_SIZE) / cellSize), 0, this.gridCols - 1);
    const gz = THREE.MathUtils.clamp(Math.floor((z + WORLD_HALF_SIZE) / cellSize), 0, this.gridCols - 1);
    let best: number | null = null;
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const cx = gx + ox;
        const cz = gz + oz;
        if (cx < 0 || cx >= this.gridCols || cz < 0 || cz >= this.gridCols) continue;
        const ch = this.chunks[cz * this.gridCols + cx];
        for (const box of ch.walkableBoxes) {
          if (x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z && y >= box.max.y - 0.85) {
            if (best === null || box.max.y > best) best = box.max.y;
          }
        }
      }
    }
    return best;
  }

  public getNearestCampfireDist(x: number, z: number): number {
    let best = 999;
    for (const p of this.campfirePositions) {
      const d = Math.hypot(x - p.x, z - p.z);
      if (d < best) best = d;
    }
    return best;
  }

  public updateMaterials(bank: MaterialBank) {
    this.bank = bank;
    this.applyQuality(this.vegQuality);
  }

  public dispose() {
    for (const ch of this.chunks) {
      ch.groupLod0.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      });
      ch.groupLod1.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      });
      this.root.remove(ch.groupLod0, ch.groupLod1);
    }
    this.chunks = [];
    this.geos.forEach((g) => g.dispose());
    this.swayMaterials.forEach((m) => m.dispose());
  }
}
