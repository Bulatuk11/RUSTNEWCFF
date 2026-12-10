import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type {
  BuildingTier,
  ContainerType,
  NpcType,
  ResourceNodeState,
  ResourceNodeType,
  StructureType,
} from '../shared/types.ts';
import { TRI_CIRCUMRADIUS, TRI_INRADIUS } from '../shared/buildingRules.ts';
import {
  getBiome,
  getRiverCenterX,
  getRoadFactor,
  getSwampFactor,
  getTerrainHeight,
  getTerrainSlope,
  getWaterSurfaceAt,
  getWaterfallSites,
  WALL_HEIGHT,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
} from '../shared/world.ts';
import { ensureUv2, type MaterialBank } from './materials.ts';
import { getSkinnedMaterial } from './skinTextures.ts';
import type { SkinFinishConfig } from '../shared/skins.ts';
import type { VegetationQuality } from './settings.ts';

function normalizeForMerge(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  ensureUv2(g);
  return g;
}

function mergeSafe(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = geos.map((g) => normalizeForMerge(g));
  const merged = mergeGeometries(norm, false);
  norm.forEach((g) => g.dispose());
  geos.forEach((g) => g.dispose());
  return ensureUv2(merged);
}

function displaceVertices(geo: THREE.BufferGeometry, amp: number, freq: number, seedVal: number): THREE.BufferGeometry {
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

function computeTerrainColor(x: number, z: number, y: number, c: THREE.Color) {
  const biome = getBiome(x, z);
  const road = getRoadFactor(x, z);
  const slope = getTerrainSlope(x, z);
  const swamp = getSwampFactor(x, z);
  const patch = Math.sin(x * 0.065) * Math.cos(z * 0.065) * 0.09 + Math.sin(x * 0.19 + z * 0.14) * 0.04;

  if (biome === 'ocean') {
    c.setHex(0x6d6148);
  } else if (biome === 'beach') {
    c.setHex(0xcab580);
    if (y < WATER_LEVEL + 0.75) c.lerp(_wetSandColor, 0.65);
  } else if (biome === 'swamp') {
    const swShade = 0.9 + patch * 0.8;
    if (y < 0.35) {
      c.setRGB(0.18 * swShade, 0.21 * swShade, 0.14 * swShade);
    } else {
      c.setRGB(0.24 * swShade, 0.31 * swShade, 0.16 * swShade);
    }
  } else if (biome === 'snow') {
    const sShade = 0.94 + patch * 0.35;
    c.setRGB(0.84 * sShade, 0.89 * sShade, 0.94 * sShade);
  } else if (biome === 'desert') {
    const dShade = 0.95 + patch * 0.55;
    c.setRGB(0.75 * dShade, 0.61 * dShade, 0.38 * dShade);
  } else if (biome === 'mountain') {
    const mShade = 0.94 + patch * 0.65;
    c.setRGB(0.41 * mShade, 0.43 * mShade, 0.45 * mShade);
  } else if (biome === 'plains') {
    const pShade = 0.94 + patch * 0.65;
    c.setRGB(0.31 * pShade, 0.47 * pShade, 0.19 * pShade);
  } else {
    const fShade = 0.92 + patch * 0.75;
    c.setRGB(0.23 * fShade, 0.38 * fShade, 0.16 * fShade);
  }

  // Blend exposed cliff granite on steep slopes
  if (slope > 0.32 && biome !== 'ocean') {
    const rockFactor = Math.min(1, (slope - 0.32) / 0.24);
    c.lerp(_cliffRockColor, rockFactor * (biome === 'snow' ? 0.65 : 0.88));
  }

  // Dampen riverbanks & creek banks slightly
  if (swamp < 0.2 && y > WATER_LEVEL - 0.15 && y < WATER_LEVEL + 0.9 && biome !== 'snow') {
    c.lerp(_wetSoilColor, 0.35);
  }

  if (road > 0.05 && y > WATER_LEVEL + 0.3) {
    c.lerp(_roadColor, road * 0.88);
  }
}

const _roadColor = new THREE.Color(0x46433e);
const _wetSandColor = new THREE.Color(0x948058);
const _wetSoilColor = new THREE.Color(0x433b2e);
const _cliffRockColor = new THREE.Color(0x63676d);

interface TerrainChunk {
  centerX: number;
  centerZ: number;
  mesh0: THREE.Mesh;
  mesh1: THREE.Mesh;
}

export class TerrainChunkManager {
  public readonly root = new THREE.Group();
  private chunks: TerrainChunk[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private readonly gridCols = 8;
  private nextBuildIdx = 0;

  constructor(private bank: MaterialBank, deferBuild = false) {
    if (!deferBuild) {
      this.buildNextBatch(this.gridCols * this.gridCols);
    }
  }

  public get totalChunks(): number {
    return this.gridCols * this.gridCols;
  }

  public buildNextBatch(count: number): { built: number; total: number; done: boolean } {
    const total = this.totalChunks;
    if (this.nextBuildIdx >= total) {
      return { built: total, total, done: true };
    }
    const totalSize = WORLD_HALF_SIZE * 2 + 260;
    const chunkSize = totalSize / this.gridCols;
    const halfTotal = totalSize * 0.5;
    const c = new THREE.Color();

    const buildChunkMesh = (
      cx: number,
      cz: number,
      segs: number,
      receiveShadow: boolean,
      dropBorderY = 0,
    ): THREE.Mesh => {
      const geo = new THREE.PlaneGeometry(chunkSize, chunkSize, segs, segs);
      geo.rotateX(-Math.PI / 2);
      ensureUv2(geo);

      const centerX = -halfTotal + (cx + 0.5) * chunkSize;
      const centerZ = -halfTotal + (cz + 0.5) * chunkSize;
      const pos = geo.attributes.position;
      const uv = geo.attributes.uv;
      const colors = new Float32Array(pos.count * 3);

      for (let i = 0; i < pos.count; i++) {
        const lx = pos.getX(i);
        const lz = pos.getZ(i);
        const wx = centerX + lx;
        const wz = centerZ + lz;
        let y = getTerrainHeight(wx, wz);
        if (
          dropBorderY !== 0 &&
          (Math.abs(Math.abs(lx) - chunkSize * 0.5) < 0.01 || Math.abs(Math.abs(lz) - chunkSize * 0.5) < 0.01)
        ) {
          y -= dropBorderY;
        }
        pos.setY(i, y);
        uv.setXY(i, (wx + halfTotal) / totalSize, (wz + halfTotal) / totalSize);

        computeTerrainColor(wx, wz, y, c);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }

      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      this.geos.push(geo);

      const mesh = new THREE.Mesh(geo, this.bank.terrain);
      mesh.position.set(centerX, 0, centerZ);
      mesh.receiveShadow = receiveShadow;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      return mesh;
    };

    const end = Math.min(total, this.nextBuildIdx + count);
    while (this.nextBuildIdx < end) {
      const idx = this.nextBuildIdx++;
      const cz = Math.floor(idx / this.gridCols);
      const cx = idx % this.gridCols;
      const centerX = -halfTotal + (cx + 0.5) * chunkSize;
      const centerZ = -halfTotal + (cz + 0.5) * chunkSize;
      const mesh0 = buildChunkMesh(cx, cz, 60, true, 0);
      const mesh1 = buildChunkMesh(cx, cz, 20, false, 0.12);
      mesh1.visible = false;
      this.chunks.push({ centerX, centerZ, mesh0, mesh1 });
      this.root.add(mesh0, mesh1);
    }

    return { built: this.nextBuildIdx, total, done: this.nextBuildIdx >= total };
  }

  private cullSphere = new THREE.Sphere();

  public updateVisibility(playerX: number, playerZ: number, drawDistance: number, frustum?: THREE.Frustum) {
    const chunkHalfDiag = ((WORLD_HALF_SIZE * 2 + 260) / this.gridCols) * 0.72;
    const maxDist = drawDistance + chunkHalfDiag + 180;
    const lodSwitch = Math.min(drawDistance * 0.72, 420);
    const sphereRad = chunkHalfDiag * 1.45;

    for (const ch of this.chunks) {
      const dist = Math.hypot(ch.centerX - playerX, ch.centerZ - playerZ);
      if (dist > maxDist) {
        ch.mesh0.visible = false;
        ch.mesh1.visible = false;
        continue;
      }
      if (frustum && dist > 130) {
        this.cullSphere.set(new THREE.Vector3(ch.centerX, 14, ch.centerZ), sphereRad);
        if (!frustum.intersectsSphere(this.cullSphere)) {
          ch.mesh0.visible = false;
          ch.mesh1.visible = false;
          continue;
        }
      }
      if (dist > lodSwitch) {
        ch.mesh0.visible = false;
        ch.mesh1.visible = true;
      } else {
        ch.mesh0.visible = true;
        ch.mesh1.visible = false;
      }
    }
  }

  public updateMaterial(mat: THREE.MeshStandardMaterial) {
    for (const ch of this.chunks) {
      ch.mesh0.material = mat;
      ch.mesh1.material = mat;
    }
  }

  public dispose() {
    this.geos.forEach((g) => g.dispose());
    this.chunks = [];
  }
}

export function createTerrainMesh(bank: MaterialBank): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(1, 1);
  return new THREE.Mesh(geo, bank.terrain);
}

export class WaterSystem {
  public readonly root = new THREE.Group();
  private geos: THREE.BufferGeometry[] = [];
  private waterMeshes: THREE.Mesh[] = [];
  private mistPoints: THREE.Points;
  private mistGeo: THREE.BufferGeometry;
  private mistOrigin: { x: number; y: number; z: number }[] = [];

  constructor(private bank: MaterialBank) {
    // 1. Main sea-level Ocean, River & Southern Lake surface
    const seaGeo = new THREE.PlaneGeometry(WORLD_HALF_SIZE * 4, WORLD_HALF_SIZE * 4, 140, 140);
    seaGeo.rotateX(-Math.PI / 2);
    ensureUv2(seaGeo);
    this.geos.push(seaGeo);
    const seaMesh = new THREE.Mesh(seaGeo, this.bank.water);
    seaMesh.position.y = WATER_LEVEL;
    seaMesh.receiveShadow = true;
    seaMesh.matrixAutoUpdate = false;
    seaMesh.updateMatrix();
    this.waterMeshes.push(seaMesh);
    this.root.add(seaMesh);

    // 2. Elevated Eastern Alpine Tarn & Upper Creek + Lower Creek
    const tarnGeo = new THREE.CircleGeometry(37, 28);
    tarnGeo.rotateX(-Math.PI / 2);
    ensureUv2(tarnGeo);
    this.geos.push(tarnGeo);
    const tarnMesh = new THREE.Mesh(tarnGeo, this.bank.water);
    tarnMesh.position.set(392, 11.2, -18);
    tarnMesh.receiveShadow = true;
    this.waterMeshes.push(tarnMesh);
    this.root.add(tarnMesh);

    const addStreamPatch = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, width: number) => {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      const geo = new THREE.PlaneGeometry(width, len + 2.5, 4, 16);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const pz = pos.getZ(i);
        const t = 0.5 - pz / (len + 2.5);
        pos.setY(i, THREE.MathUtils.lerp(y1, y2, Math.max(0, Math.min(1, t))));
      }
      geo.computeVertexNormals();
      ensureUv2(geo);
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, this.bank.water);
      m.position.set((x1 + x2) * 0.5, 0, (z1 + z2) * 0.5);
      m.rotation.y = Math.atan2(dx, dz);
      m.receiveShadow = true;
      this.waterMeshes.push(m);
      this.root.add(m);
      void dy;
    };

    // Upper East Creek -> Waterfall rim
    addStreamPatch(382, 11.1, -15, 256, 10.6, 15, 13);
    // Lower East Creek (below waterfall -> main river)
    addStreamPatch(242, 2.0, 20, 62, 0.05, 30, 14);
    // Western Forest Creek -> main river
    addStreamPatch(-412, 2.1, -24, -40, 0.05, 22, 13);

    // 3. Northern Forest Pond (fed by north gorge waterfall)
    const pondGeo = new THREE.CircleGeometry(31, 24);
    pondGeo.rotateX(-Math.PI / 2);
    ensureUv2(pondGeo);
    this.geos.push(pondGeo);
    const pondMesh = new THREE.Mesh(pondGeo, this.bank.water);
    pondMesh.position.set(-215, 2.1, -315);
    pondMesh.receiveShadow = true;
    this.waterMeshes.push(pondMesh);
    this.root.add(pondMesh);

    // 4. Swamp Shallow Water Pools
    const swampMainGeo = new THREE.CircleGeometry(155, 28);
    swampMainGeo.rotateX(-Math.PI / 2);
    ensureUv2(swampMainGeo);
    this.geos.push(swampMainGeo);
    const swampMain = new THREE.Mesh(swampMainGeo, this.bank.water);
    swampMain.position.set(-455, 0.22, 455);
    swampMain.receiveShadow = true;
    this.waterMeshes.push(swampMain);
    this.root.add(swampMain);

    const swampPocketGeo = new THREE.CircleGeometry(96, 20);
    swampPocketGeo.rotateX(-Math.PI / 2);
    ensureUv2(swampPocketGeo);
    this.geos.push(swampPocketGeo);
    const swampPocket = new THREE.Mesh(swampPocketGeo, this.bank.water);
    swampPocket.position.set(360, 0.22, 660);
    swampPocket.receiveShadow = true;
    this.waterMeshes.push(swampPocket);
    this.root.add(swampPocket);

    // 5. Frozen Northern River Ice Sheet (z from -420 to -1080)
    const icePts: THREE.BufferGeometry[] = [];
    const iceSegs = 28;
    const zStart = -420;
    const zEnd = -1080;
    const stepZ = (zEnd - zStart) / iceSegs;
    for (let i = 0; i < iceSegs; i++) {
      const z0 = zStart + i * stepZ;
      const z1 = z0 + stepZ;
      const x0 = getRiverCenterX(z0);
      const x1 = getRiverCenterX(z1);
      const midX = (x0 + x1) * 0.5;
      const midZ = (z0 + z1) * 0.5;
      const len = Math.hypot(x1 - x0, z1 - z0) + 1.5;
      const slab = new THREE.BoxGeometry(32, 0.22, len);
      slab.rotateY(Math.atan2(x1 - x0, z1 - z0));
      slab.translate(midX, WATER_LEVEL + 0.04, midZ);
      icePts.push(slab);
    }
    const iceGeo = mergeSafe(icePts);
    this.geos.push(iceGeo);
    const iceMesh = new THREE.Mesh(iceGeo, this.bank.ice);
    iceMesh.receiveShadow = true;
    this.root.add(iceMesh);

    // 6. Animated Waterfalls & Splash Mist Particles
    const wfSites = getWaterfallSites();
    const mistPerSite = 55;
    const totalMist = wfSites.length * mistPerSite;
    const mistArr = new Float32Array(totalMist * 3);
    let mIdx = 0;

    for (const wf of wfSites) {
      const height = Math.max(2, wf.topY - wf.botY);
      const wfGeo = new THREE.PlaneGeometry(wf.width, height * 1.12, 8, 12);
      ensureUv2(wfGeo);
      this.geos.push(wfGeo);
      const wfMesh = new THREE.Mesh(wfGeo, this.bank.waterfall);
      wfMesh.position.set(wf.x, wf.botY + height * 0.48, wf.z);
      wfMesh.rotation.y = Math.atan2(wf.dirX, wf.dirZ);
      wfMesh.rotation.order = 'YXZ';
      wfMesh.rotation.x = 0.22;
      this.root.add(wfMesh);

      for (let i = 0; i < mistPerSite; i++) {
        const spread = (Math.random() - 0.5) * wf.width * 1.1;
        const perpX = -wf.dirZ;
        const perpZ = wf.dirX;
        const ox = wf.x + wf.dirX * 1.6 + perpX * spread;
        const oz = wf.z + wf.dirZ * 1.6 + perpZ * spread;
        const oy = wf.botY + Math.random() * 2.4;
        this.mistOrigin.push({ x: ox, y: wf.botY, z: oz });
        mistArr[mIdx * 3] = ox;
        mistArr[mIdx * 3 + 1] = oy;
        mistArr[mIdx * 3 + 2] = oz;
        mIdx++;
      }
    }

    this.mistGeo = new THREE.BufferGeometry();
    this.mistGeo.setAttribute('position', new THREE.BufferAttribute(mistArr, 3));
    const mistMat = new THREE.PointsMaterial({
      color: 0xe6f5ff,
      size: 0.72,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.mistPoints = new THREE.Points(this.mistGeo, mistMat);
    this.root.add(this.mistPoints);
  }

  public update(elapsed: number, sunDir: THREE.Vector3, skyColor: THREE.Color) {
    this.bank.waterNormal.offset.x = (elapsed * 0.03) % 1;
    this.bank.waterNormal.offset.y = (elapsed * 0.02) % 1;
    this.bank.waterUniforms.uWaterTime.value = elapsed;
    this.bank.waterUniforms.uSunDir.value.copy(sunDir);
    this.bank.waterUniforms.uSkyColor.value.copy(skyColor);

    const attr = this.mistGeo.attributes.position as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < this.mistOrigin.length; i++) {
      const o = this.mistOrigin[i];
      const phase = (elapsed * 1.2 + i * 0.37) % 1;
      arr[i * 3] = o.x + Math.sin(elapsed * 2 + i) * 0.45;
      arr[i * 3 + 1] = o.y + phase * 2.8;
      arr[i * 3 + 2] = o.z + Math.cos(elapsed * 1.7 + i) * 0.45;
    }
    attr.needsUpdate = true;
  }

  public setQuality(quality: 'low' | 'medium' | 'high') {
    this.mistPoints.visible = quality !== 'low';
    this.bank.water.roughness = quality === 'high' ? 0.08 : quality === 'medium' ? 0.22 : 0.48;
    this.bank.water.envMapIntensity = quality === 'high' ? 1.25 : quality === 'medium' ? 0.8 : 0.25;
  }

  public updateMaterials(bank: MaterialBank) {
    this.bank = bank;
    for (const m of this.waterMeshes) m.material = bank.water;
  }

  public dispose() {
    this.geos.forEach((g) => g.dispose());
    this.mistGeo.dispose();
    (this.mistPoints.material as THREE.Material).dispose();
  }
}

export function createWaterMesh(bank: MaterialBank): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(1, 1);
  return new THREE.Mesh(geo, bank.water);
}

// =====================================================================
// Instanced + Spatial-Chunked + LOD Resource Node Renderer (Rust-Grade Sculpted Models)
// =====================================================================

interface NodeSlotRef {
  chunkIdx: number;
  instanceIdx: number;
  state: ResourceNodeState;
}

interface ResourceChunk {
  centerX: number;
  centerZ: number;
  groupLod0: THREE.Group;
  groupLod1: THREE.Group;
  treeTrunks0?: THREE.InstancedMesh;
  treeCanopy0?: THREE.InstancedMesh;
  treeTrunks1?: THREE.InstancedMesh;
  treeCanopy1?: THREE.InstancedMesh;
  stoneRocks0?: THREE.InstancedMesh;
  stoneRocks1?: THREE.InstancedMesh;
  metalRocks0?: THREE.InstancedMesh;
  metalVeins0?: THREE.InstancedMesh;
  metalRocks1?: THREE.InstancedMesh;
  hqmRocks0?: THREE.InstancedMesh;
  hqmVeins0?: THREE.InstancedMesh;
  hqmRocks1?: THREE.InstancedMesh;
  sulfurRocks0?: THREE.InstancedMesh;
  sulfurVeins0?: THREE.InstancedMesh;
  sulfurRocks1?: THREE.InstancedMesh;
  hemp0?: THREE.InstancedMesh;
  nodesByKind: Record<ResourceNodeType, ResourceNodeState[]>;
}

const _instMat = new THREE.Matrix4();
const _instPos = new THREE.Vector3();
const _instQuat = new THREE.Quaternion();
const _instScale = new THREE.Vector3();
const _instEuler = new THREE.Euler();

export class ResourceNodeRenderer {
  public readonly root = new THREE.Group();
  private chunks: ResourceChunk[] = [];
  private nodeMap = new Map<string, NodeSlotRef>();
  private geos: THREE.BufferGeometry[] = [];
  private readonly gridCols = 8;

  private treeTrunkGeo0: THREE.BufferGeometry;
  private treeCanopyGeo0: THREE.BufferGeometry;
  private treeTrunkGeo1: THREE.BufferGeometry;
  private treeCanopyGeo1: THREE.BufferGeometry;
  private boulderGeo0: THREE.BufferGeometry;
  private boulderGeo1: THREE.BufferGeometry;
  private veinGeo0: THREE.BufferGeometry;
  private hempGeo0: THREE.BufferGeometry;

  constructor(private bank: MaterialBank) {
    // 1. Sculpted Tree Trunk LOD0 (root flares + exact tapered bark cylinder + angled branches)
    // Radius near y=0.9..2.2 matches ~0.36*(1 - 0.12*y) so the X-Mark decal sits flush on the bark!
    const trunkParts: THREE.BufferGeometry[] = [];
    const lowerTrunk = new THREE.CylinderGeometry(0.28, 0.36, 2.35, 10, 4);
    lowerTrunk.translate(0, 1.175, 0);
    trunkParts.push(lowerTrunk);

    const upperTrunk = new THREE.CylinderGeometry(0.11, 0.28, 2.9, 9, 3);
    upperTrunk.translate(0.05, 3.7, -0.04);
    trunkParts.push(upperTrunk);

    // Flared buttress roots at ground contact
    for (let r = 0; r < 4; r++) {
      const ang = (r / 4) * Math.PI * 2 + 0.35;
      const root = new THREE.CylinderGeometry(0.11, 0.24, 0.72, 6);
      root.rotateZ(Math.cos(ang) * 0.55);
      root.rotateX(Math.sin(ang) * 0.55);
      root.translate(Math.sin(ang) * 0.26, 0.28, Math.cos(ang) * 0.26);
      trunkParts.push(root);
    }

    // Angled secondary limbs reaching into foliage boughs
    for (let b = 0; b < 5; b++) {
      const ang = b * 2.39996;
      const by = 2.6 + b * 0.5;
      const branch = new THREE.CylinderGeometry(0.045, 0.1, 1.55, 6);
      branch.rotateZ(Math.cos(ang) * 0.92);
      branch.rotateX(Math.sin(ang) * 0.92);
      branch.translate(Math.sin(ang) * 0.58, by, Math.cos(ang) * 0.58);
      trunkParts.push(branch);
    }
    this.treeTrunkGeo0 = mergeSafe(trunkParts);

    // 2. Sculpted Asymmetrical Evergreen Foliage Boughs LOD0
    const canopyParts0: THREE.BufferGeometry[] = [];
    const boughs: [number, number, number, number, number, number][] = [
      // [x, y, z, radius, yScale, seed]
      [0, 3.35, 0, 1.65, 0.65, 1.1],
      [0.75, 3.25, 0.55, 1.15, 0.6, 2.3],
      [-0.78, 3.4, -0.45, 1.18, 0.62, 3.7],
      [-0.45, 3.55, 0.72, 1.05, 0.58, 4.9],
      [0.52, 4.35, -0.58, 1.25, 0.68, 5.5],
      [-0.58, 4.5, 0.35, 1.15, 0.68, 6.2],
      [0.12, 4.65, 0.55, 1.08, 0.7, 7.4],
      [0.25, 5.55, -0.25, 0.96, 0.78, 8.8],
      [-0.28, 5.75, 0.22, 0.88, 0.8, 9.4],
      [0.04, 6.65, -0.02, 0.72, 1.05, 10.7],
    ];
    for (const [bx, by, bz, br, bsy, bseed] of boughs) {
      const bough = new THREE.DodecahedronGeometry(br, 1);
      displaceVertices(bough, br * 0.22, 2.2, bseed);
      bough.scale(1.12, bsy, 1.08);
      bough.translate(bx, by, bz);
      canopyParts0.push(bough);
    }
    this.treeCanopyGeo0 = mergeSafe(canopyParts0);

    // 3. Tree LOD1 (Distant organic silhouette)
    const trunk1 = new THREE.CylinderGeometry(0.18, 0.36, 3.8, 5);
    trunk1.translate(0, 1.9, 0);
    this.treeTrunkGeo1 = ensureUv2(trunk1);

    const c1a = new THREE.DodecahedronGeometry(1.75, 0);
    c1a.scale(1.15, 0.95, 1.15);
    c1a.translate(0, 4.2, 0);
    const c1b = new THREE.DodecahedronGeometry(1.18, 0);
    c1b.scale(1.0, 1.15, 1.0);
    c1b.translate(0.05, 5.9, -0.05);
    this.treeCanopyGeo1 = mergeSafe([c1a, c1b]);

    // 4. Boulder LOD0 (Organic faceted fractured strata cluster)
    const rockA = new THREE.IcosahedronGeometry(1.18, 1);
    displaceVertices(rockA, 0.26, 2.1, 4.2);
    rockA.scale(1.22, 0.84, 1.05);
    rockA.translate(-0.08, 0.68, 0.04);

    const rockB = new THREE.DodecahedronGeometry(0.78, 1);
    displaceVertices(rockB, 0.16, 2.7, 9.1);
    rockB.scale(1.05, 0.78, 0.96);
    rockB.translate(0.68, 0.44, 0.36);

    const rockC = new THREE.DodecahedronGeometry(0.56, 0);
    rockC.translate(-0.66, 0.36, -0.34);
    this.boulderGeo0 = mergeSafe([rockA, rockB, rockC]);

    // Boulder LOD1
    this.boulderGeo1 = ensureUv2(new THREE.DodecahedronGeometry(1.22, 0));
    this.boulderGeo1.scale(1.2, 0.85, 1.02);
    this.boulderGeo1.translate(0.12, 0.68, 0.06);

    // 5. Protruding Ore / Sulfur Crystal Veins (6 angled prism shards)
    const veins: THREE.BufferGeometry[] = [];
    const shardSpecs: [number, number, number, number, number, number][] = [
      [-0.45, 0.86, 0.42, 0.26, 0.65, 0.3],
      [0.05, 1.06, 0.32, 0.3, 0.75, -0.2],
      [0.48, 0.78, 0.18, 0.22, 0.56, 0.45],
      [-0.22, 1.04, -0.36, 0.24, 0.6, -0.35],
      [0.32, 0.94, -0.28, 0.2, 0.52, 0.2],
    ];
    for (const [vx, vy, vz, vr, vh, tilt] of shardSpecs) {
      const shard = new THREE.CylinderGeometry(0.03, vr, vh, 5);
      shard.rotateZ(tilt);
      shard.rotateX(tilt * 0.7);
      shard.translate(vx, vy, vz);
      veins.push(shard);
    }
    this.veinGeo0 = mergeSafe(veins);

    // 6. Detailed Hemp Bush (branching leafy stems + serrated silhouette)
    const stalks: THREE.BufferGeometry[] = [];
    const centralStem = new THREE.CylinderGeometry(0.025, 0.045, 1.15, 5);
    centralStem.translate(0, 0.56, 0);
    stalks.push(centralStem);
    for (let i = 0; i < 7; i++) {
      const ang = (i / 7) * Math.PI * 2;
      const frond = new THREE.ConeGeometry(0.28, 0.92, 5);
      frond.scale(1.0, 1.0, 0.55);
      frond.rotateZ(Math.cos(ang) * 0.42);
      frond.rotateX(Math.sin(ang) * 0.42);
      frond.translate(Math.sin(ang) * 0.24, 0.58 + (i % 2) * 0.16, Math.cos(ang) * 0.24);
      stalks.push(frond);
    }
    this.hempGeo0 = mergeSafe(stalks);

    this.geos.push(
      this.treeTrunkGeo0,
      this.treeCanopyGeo0,
      this.treeTrunkGeo1,
      this.treeCanopyGeo1,
      this.boulderGeo0,
      this.boulderGeo1,
      this.veinGeo0,
      this.hempGeo0,
    );
  }

  public buildFromNodes(nodes: ResourceNodeState[]) {
    this.clearChunks();

    const cellSize = (WORLD_HALF_SIZE * 2) / this.gridCols;
    const totalChunks = this.gridCols * this.gridCols;
    for (let cz = 0; cz < this.gridCols; cz++) {
      for (let cx = 0; cx < this.gridCols; cx++) {
        const centerX = -WORLD_HALF_SIZE + (cx + 0.5) * cellSize;
        const centerZ = -WORLD_HALF_SIZE + (cz + 0.5) * cellSize;
        this.chunks.push({
          centerX,
          centerZ,
          groupLod0: new THREE.Group(),
          groupLod1: new THREE.Group(),
          nodesByKind: {
            tree: [],
            stone_node: [],
            metal_node: [],
            sulfur_node: [],
            hqm_node: [],
            hemp: [],
          },
        });
      }
    }

    for (const n of nodes) {
      const gx = THREE.MathUtils.clamp(Math.floor((n.x + WORLD_HALF_SIZE) / cellSize), 0, this.gridCols - 1);
      const gz = THREE.MathUtils.clamp(Math.floor((n.z + WORLD_HALF_SIZE) / cellSize), 0, this.gridCols - 1);
      const chunkIdx = gz * this.gridCols + gx;
      const chunk = this.chunks[chunkIdx];
      const list = chunk.nodesByKind[n.type];
      const instanceIdx = list.length;
      list.push(n);
      this.nodeMap.set(n.id, { chunkIdx, instanceIdx, state: n });
    }

    for (let i = 0; i < totalChunks; i++) {
      const ch = this.chunks[i];
      const makeInst = (
        geo: THREE.BufferGeometry,
        mat: THREE.Material,
        list: ResourceNodeState[],
        castShadow: boolean,
        receiveShadow: boolean,
        target: THREE.Group,
      ) => {
        if (list.length === 0) return undefined;
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        im.castShadow = castShadow;
        im.receiveShadow = receiveShadow;
        const col = new THREE.Color();
        const isCanopy = geo === this.treeCanopyGeo0 || geo === this.treeCanopyGeo1;
        for (let k = 0; k < list.length; k++) {
          const item = list[k];
          this.writeMatrix(im, k, item);
          if (isCanopy) {
            const b = getBiome(item.x, item.z);
            if (b === 'snow') col.setHex(0xd4e4e2);
            else if (b === 'swamp') col.setHex(0x889968);
            else if (b === 'plains') col.setHex(0xb8d49c);
            else col.setHex(k % 3 === 0 ? 0xa3be93 : 0xffffff);
            im.setColorAt(k, col);
          }
        }
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.computeBoundingSphere();
        target.add(im);
        return im;
      };

      ch.treeTrunks0 = makeInst(this.treeTrunkGeo0, this.bank.bark, ch.nodesByKind.tree, true, true, ch.groupLod0);
      ch.treeCanopy0 = makeInst(this.treeCanopyGeo0, this.bank.foliage, ch.nodesByKind.tree, true, true, ch.groupLod0);
      ch.treeTrunks1 = makeInst(this.treeTrunkGeo1, this.bank.bark, ch.nodesByKind.tree, false, false, ch.groupLod1);
      ch.treeCanopy1 = makeInst(this.treeCanopyGeo1, this.bank.foliage, ch.nodesByKind.tree, false, false, ch.groupLod1);

      ch.stoneRocks0 = makeInst(this.boulderGeo0, this.bank.rock, ch.nodesByKind.stone_node, true, true, ch.groupLod0);
      ch.stoneRocks1 = makeInst(this.boulderGeo1, this.bank.rock, ch.nodesByKind.stone_node, false, false, ch.groupLod1);

      ch.metalRocks0 = makeInst(this.boulderGeo0, this.bank.rock, ch.nodesByKind.metal_node, true, true, ch.groupLod0);
      ch.metalVeins0 = makeInst(this.veinGeo0, this.bank.metalOre, ch.nodesByKind.metal_node, false, true, ch.groupLod0);
      ch.metalRocks1 = makeInst(this.boulderGeo1, this.bank.rock, ch.nodesByKind.metal_node, false, false, ch.groupLod1);

      ch.hqmRocks0 = makeInst(this.boulderGeo0, this.bank.rock, ch.nodesByKind.hqm_node, true, true, ch.groupLod0);
      ch.hqmVeins0 = makeInst(this.veinGeo0, this.bank.hqmOre, ch.nodesByKind.hqm_node, false, true, ch.groupLod0);
      ch.hqmRocks1 = makeInst(this.boulderGeo1, this.bank.hqmOre, ch.nodesByKind.hqm_node, false, false, ch.groupLod1);

      ch.sulfurRocks0 = makeInst(this.boulderGeo0, this.bank.rock, ch.nodesByKind.sulfur_node, true, true, ch.groupLod0);
      ch.sulfurVeins0 = makeInst(this.veinGeo0, this.bank.sulfurOre, ch.nodesByKind.sulfur_node, false, true, ch.groupLod0);
      ch.sulfurRocks1 = makeInst(this.boulderGeo1, this.bank.rock, ch.nodesByKind.sulfur_node, false, false, ch.groupLod1);

      ch.hemp0 = makeInst(this.hempGeo0, this.bank.hempLeaf, ch.nodesByKind.hemp, false, true, ch.groupLod0);

      this.root.add(ch.groupLod0, ch.groupLod1);
    }
  }

  private writeMatrix(im: THREE.InstancedMesh | undefined, idx: number, n: ResourceNodeState) {
    if (!im) return;
    _instPos.set(n.x, n.y, n.z);
    const v = n.variant ?? 0;
    _instEuler.set((v % 3 - 1) * 0.06, n.rotY, ((v + 1) % 3 - 1) * 0.05);
    _instQuat.setFromEuler(_instEuler);
    const hpRatio = n.maxHp > 0 ? Math.max(0.25, n.hp / n.maxHp) : 1;
    const dmgShrink = n.type === 'tree' || n.type === 'hemp' ? 1 : 0.72 + 0.28 * hpRatio;
    const s = n.alive ? n.scale * dmgShrink : 0.0001;
    _instScale.set(s * (v === 1 ? 1.12 : 1), s * (v === 2 ? 0.9 : 1), s);
    _instMat.compose(_instPos, _instQuat, _instScale);
    im.setMatrixAt(idx, _instMat);
  }

  public updateNode(n: ResourceNodeState) {
    const ref = this.nodeMap.get(n.id);
    if (!ref) return;
    ref.state = n;
    const ch = this.chunks[ref.chunkIdx];
    ch.nodesByKind[n.type][ref.instanceIdx] = n;
    const idx = ref.instanceIdx;

    if (n.type === 'tree') {
      this.writeMatrix(ch.treeTrunks0, idx, n);
      this.writeMatrix(ch.treeCanopy0, idx, n);
      this.writeMatrix(ch.treeTrunks1, idx, n);
      this.writeMatrix(ch.treeCanopy1, idx, n);
      if (ch.treeTrunks0) ch.treeTrunks0.instanceMatrix.needsUpdate = true;
      if (ch.treeCanopy0) ch.treeCanopy0.instanceMatrix.needsUpdate = true;
      if (ch.treeTrunks1) ch.treeTrunks1.instanceMatrix.needsUpdate = true;
      if (ch.treeCanopy1) ch.treeCanopy1.instanceMatrix.needsUpdate = true;
    } else if (n.type === 'stone_node') {
      this.writeMatrix(ch.stoneRocks0, idx, n);
      this.writeMatrix(ch.stoneRocks1, idx, n);
      if (ch.stoneRocks0) ch.stoneRocks0.instanceMatrix.needsUpdate = true;
      if (ch.stoneRocks1) ch.stoneRocks1.instanceMatrix.needsUpdate = true;
    } else if (n.type === 'metal_node') {
      this.writeMatrix(ch.metalRocks0, idx, n);
      this.writeMatrix(ch.metalVeins0, idx, n);
      this.writeMatrix(ch.metalRocks1, idx, n);
      if (ch.metalRocks0) ch.metalRocks0.instanceMatrix.needsUpdate = true;
      if (ch.metalVeins0) ch.metalVeins0.instanceMatrix.needsUpdate = true;
      if (ch.metalRocks1) ch.metalRocks1.instanceMatrix.needsUpdate = true;
    } else if (n.type === 'hqm_node') {
      this.writeMatrix(ch.hqmRocks0, idx, n);
      this.writeMatrix(ch.hqmVeins0, idx, n);
      this.writeMatrix(ch.hqmRocks1, idx, n);
      if (ch.hqmRocks0) ch.hqmRocks0.instanceMatrix.needsUpdate = true;
      if (ch.hqmVeins0) ch.hqmVeins0.instanceMatrix.needsUpdate = true;
      if (ch.hqmRocks1) ch.hqmRocks1.instanceMatrix.needsUpdate = true;
    } else if (n.type === 'sulfur_node') {
      this.writeMatrix(ch.sulfurRocks0, idx, n);
      this.writeMatrix(ch.sulfurVeins0, idx, n);
      this.writeMatrix(ch.sulfurRocks1, idx, n);
      if (ch.sulfurRocks0) ch.sulfurRocks0.instanceMatrix.needsUpdate = true;
      if (ch.sulfurVeins0) ch.sulfurVeins0.instanceMatrix.needsUpdate = true;
      if (ch.sulfurRocks1) ch.sulfurRocks1.instanceMatrix.needsUpdate = true;
    } else if (n.type === 'hemp') {
      this.writeMatrix(ch.hemp0, idx, n);
      if (ch.hemp0) ch.hemp0.instanceMatrix.needsUpdate = true;
    }
  }

  private cullSphere = new THREE.Sphere();

  public updateLodVisibility(playerX: number, playerZ: number, drawDistance: number, frustum?: THREE.Frustum) {
    const chunkHalfDiag = (WORLD_HALF_SIZE / this.gridCols) * 1.45;
    const maxChunkDist = drawDistance + chunkHalfDiag;
    const lodSwitchDist = Math.min(drawDistance * 0.52, 230);
    const sphereRad = chunkHalfDiag + 20;

    for (const ch of this.chunks) {
      const dist = Math.hypot(ch.centerX - playerX, ch.centerZ - playerZ);
      if (dist > maxChunkDist) {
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
      if (dist > lodSwitchDist + chunkHalfDiag * 0.4) {
        ch.groupLod0.visible = false;
        ch.groupLod1.visible = true;
      } else {
        ch.groupLod0.visible = true;
        ch.groupLod1.visible = false;
      }
    }
  }

  public updateMaterials(bank: MaterialBank) {
    this.bank = bank;
    for (const ch of this.chunks) {
      if (ch.treeTrunks0) ch.treeTrunks0.material = bank.bark;
      if (ch.treeCanopy0) ch.treeCanopy0.material = bank.foliage;
      if (ch.treeTrunks1) ch.treeTrunks1.material = bank.bark;
      if (ch.treeCanopy1) ch.treeCanopy1.material = bank.foliage;
      if (ch.stoneRocks0) ch.stoneRocks0.material = bank.rock;
      if (ch.stoneRocks1) ch.stoneRocks1.material = bank.rock;
      if (ch.metalRocks0) ch.metalRocks0.material = bank.rock;
      if (ch.metalVeins0) ch.metalVeins0.material = bank.metalOre;
      if (ch.metalRocks1) ch.metalRocks1.material = bank.rock;
      if (ch.hqmRocks0) ch.hqmRocks0.material = bank.rock;
      if (ch.hqmVeins0) ch.hqmVeins0.material = bank.hqmOre;
      if (ch.hqmRocks1) ch.hqmRocks1.material = bank.hqmOre;
      if (ch.sulfurRocks0) ch.sulfurRocks0.material = bank.rock;
      if (ch.sulfurVeins0) ch.sulfurVeins0.material = bank.sulfurOre;
      if (ch.sulfurRocks1) ch.sulfurRocks1.material = bank.rock;
      if (ch.hemp0) ch.hemp0.material = bank.hempLeaf;
    }
  }

  private clearChunks() {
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
    this.nodeMap.clear();
  }

  public dispose() {
    this.clearChunks();
    this.geos.forEach((g) => g.dispose());
  }
}

// =====================================================================
// Instanced Wind-Swaying Ground Grass & Shrub Vegetation Field
// =====================================================================

export class GrassFieldRenderer {
  public readonly root = new THREE.Group();
  private mesh: THREE.InstancedMesh | null = null;
  private geo: THREE.BufferGeometry;
  private mat: THREE.MeshStandardMaterial;
  private windUniform = { value: 0 };
  private windStrengthUniform = { value: 0.35 };
  private maxInstances = 4600;
  private readonly patchSize = 160;
  private lastCenterX = 99999;
  private lastCenterZ = 99999;
  private offsets: { ox: number; oz: number; s: number; tall: number; r: number; shade: number }[] = [];

  constructor() {
    const blades: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI + (i % 2) * 0.3;
      const blade = new THREE.ConeGeometry(0.11, 0.58, 3);
      blade.scale(1.0, 1.0, 0.25);
      blade.rotateY(ang);
      blade.rotateZ((i - 1.5) * 0.14);
      blade.translate(Math.cos(ang) * 0.07, 0.27, Math.sin(ang) * 0.07);
      blades.push(blade);
    }
    this.geo = mergeSafe(blades);

    this.mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    this.mat.onBeforeCompile = (shader) => {
      shader.uniforms.uWindTime = this.windUniform;
      shader.uniforms.uWindStrength = this.windStrengthUniform;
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
           float swayFactor = clamp(position.y / 0.55, 0.0, 1.0);
           vec4 wPos = instanceMatrix * vec4(position, 1.0);
           float gust = 0.4 + uWindStrength * 1.6;
           transformed.x += sin(uWindTime * 2.0 + wPos.x * 0.16 + wPos.z * 0.11) * 0.095 * swayFactor * gust;
           transformed.z += cos(uWindTime * 1.55 + wPos.z * 0.18 - wPos.x * 0.09) * 0.07 * swayFactor * gust;`,
        );
    };

    let seed = 7717;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < this.maxInstances; i++) {
      this.offsets.push({
        ox: (rnd() - 0.5) * this.patchSize,
        oz: (rnd() - 0.5) * this.patchSize,
        s: 0.7 + rnd() * 0.85,
        tall: rnd() < 0.28 ? 1.45 + rnd() * 0.4 : 0.72 + rnd() * 0.48,
        r: rnd() * Math.PI * 2,
        shade: 0.76 + rnd() * 0.46,
      });
    }

    const im = new THREE.InstancedMesh(this.geo, this.mat, this.offsets.length);
    im.receiveShadow = true;
    im.castShadow = false;
    im.frustumCulled = false;
    this.mesh = im;
    this.root.add(im);
    this.updateCenter(0, 0);
  }

  public updateCenter(px: number, pz: number) {
    if (!this.mesh) return;
    if (Math.hypot(px - this.lastCenterX, pz - this.lastCenterZ) < 10) return;
    this.lastCenterX = px;
    this.lastCenterZ = pz;

    const half = this.patchSize * 0.5;
    const snapX = Math.floor(px / 10) * 10;
    const snapZ = Math.floor(pz / 10) * 10;

    const m = _grassM;
    const pos = _grassPos;
    const quat = _grassQuat;
    const sc = _grassSc;
    const euler = _grassEuler;
    const col = _grassCol;

    for (let i = 0; i < this.offsets.length; i++) {
      const pt = this.offsets[i];
      const gx = (((pt.ox - snapX) % this.patchSize) + this.patchSize + half) % this.patchSize - half + snapX;
      const gz = (((pt.oz - snapZ) % this.patchSize) + this.patchSize + half) % this.patchSize - half + snapZ;
      const gy = getTerrainHeight(gx, gz);
      const biome = getBiome(gx, gz);
      const water = getWaterSurfaceAt(gx, gz);
      const slope = getTerrainSlope(gx, gz);
      const visible =
        !water.hasWater &&
        gy > WATER_LEVEL + 0.35 &&
        slope < 0.42 &&
        getRoadFactor(gx, gz) <= 0.16 &&
        (biome === 'forest' || biome === 'plains' || biome === 'swamp' || biome === 'desert' || biome === 'beach');

      if (!visible) {
        pos.set(gx, gy - 2, gz);
        sc.set(0.0001, 0.0001, 0.0001);
        quat.identity();
        m.compose(pos, quat, sc);
        this.mesh.setMatrixAt(i, m);
        continue;
      }

      if (biome === 'plains') col.setRGB(0.28 * pt.shade, 0.52 * pt.shade, 0.16 * pt.shade);
      else if (biome === 'forest') col.setRGB(0.21 * pt.shade, 0.42 * pt.shade, 0.15 * pt.shade);
      else if (biome === 'swamp') col.setRGB(0.22 * pt.shade, 0.33 * pt.shade, 0.15 * pt.shade);
      else if (biome === 'desert') col.setRGB(0.62 * pt.shade, 0.53 * pt.shade, 0.27);
      else col.setRGB(0.45 * pt.shade, 0.5 * pt.shade, 0.24);

      pos.set(gx, gy - 0.04, gz);
      euler.set(0, pt.r, 0);
      quat.setFromEuler(euler);
      const hScale = biome === 'plains' || biome === 'swamp' ? pt.tall : pt.s;
      sc.set(pt.s, hScale, pt.s);
      m.compose(pos, quat, sc);
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, col);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public applyQuality(q: VegetationQuality) {
    if (!this.mesh) return;
    if (q === 'off') {
      this.mesh.visible = false;
      this.mesh.count = 0;
      return;
    }
    this.mesh.visible = true;
    const frac = q === 'low' ? 0.22 : q === 'medium' ? 0.55 : 1.0;
    this.mesh.count = Math.floor(this.offsets.length * frac);
  }

  public update(elapsed: number, windStrength = 0.35) {
    this.windUniform.value = elapsed;
    this.windStrengthUniform.value = windStrength;
  }

  public dispose() {
    this.mesh?.dispose();
    this.geo.dispose();
    this.mat.dispose();
  }
}

interface BirdAgent {
  group: THREE.Group;
  leftWing: THREE.Mesh;
  rightWing: THREE.Mesh;
  centerX: number;
  centerZ: number;
  radius: number;
  baseY: number;
  speed: number;
  phase: number;
  scatterBoost: number;
}

export class BirdFlockSystem {
  public readonly root = new THREE.Group();
  private birds: BirdAgent[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private mat: THREE.MeshStandardMaterial;

  constructor() {
    this.mat = new THREE.MeshStandardMaterial({ color: 0x2b2d33, roughness: 0.78, metalness: 0.05 });
    const bodyGeo = new THREE.ConeGeometry(0.08, 0.42, 5);
    bodyGeo.rotateX(Math.PI * 0.5);
    const wingGeo = new THREE.BoxGeometry(0.42, 0.025, 0.14);
    wingGeo.translate(0.21, 0, 0);
    const wingGeoL = new THREE.BoxGeometry(0.42, 0.025, 0.14);
    wingGeoL.translate(-0.21, 0, 0);
    this.geos.push(bodyGeo, wingGeo, wingGeoL);

    const flockCenters: [number, number, number][] = [
      [-150, 32, 160],
      [210, 38, -40],
      [-430, 28, 410],
      [90, 42, -310],
      [-50, 34, 510],
    ];

    let seed = 33441;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (const [fx, fy, fz] of flockCenters) {
      const count = 5;
      for (let i = 0; i < count; i++) {
        const g = new THREE.Group();
        const body = new THREE.Mesh(bodyGeo, this.mat);
        const rw = new THREE.Mesh(wingGeo, this.mat);
        const lw = new THREE.Mesh(wingGeoL, this.mat);
        g.add(body, rw, lw);
        this.root.add(g);
        this.birds.push({
          group: g,
          leftWing: lw,
          rightWing: rw,
          centerX: fx + (rnd() - 0.5) * 28,
          centerZ: fz + (rnd() - 0.5) * 28,
          radius: 34 + rnd() * 48,
          baseY: fy + rnd() * 14,
          speed: 0.18 + rnd() * 0.12,
          phase: rnd() * Math.PI * 2,
          scatterBoost: 0,
        });
      }
    }
  }

  public scatterNear(x: number, z: number) {
    for (const b of this.birds) {
      if (Math.hypot(b.group.position.x - x, b.group.position.z - z) < 110) {
        b.scatterBoost = 1.0;
      }
    }
  }

  public update(dt: number, elapsed: number, playerX: number, playerZ: number, drawDist: number) {
    for (const b of this.birds) {
      if (b.scatterBoost > 0) b.scatterBoost = Math.max(0, b.scatterBoost - dt * 0.25);
      const ang = elapsed * b.speed * (1 + b.scatterBoost * 1.1) + b.phase;
      const bx = b.centerX + Math.cos(ang) * b.radius;
      const bz = b.centerZ + Math.sin(ang) * b.radius;
      const by = b.baseY + Math.sin(elapsed * 0.6 + b.phase) * 2.5 + b.scatterBoost * 14;
      b.group.position.set(bx, by, bz);
      b.group.rotation.y = -ang;
      const visible = Math.hypot(bx - playerX, bz - playerZ) <= drawDist;
      b.group.visible = visible;
      if (visible) {
        const flap = Math.sin(elapsed * (9 + b.scatterBoost * 6) + b.phase * 3) * 0.65;
        b.rightWing.rotation.z = flap;
        b.leftWing.rotation.z = -flap;
      }
    }
  }

  public dispose() {
    this.geos.forEach((g) => g.dispose());
    this.mat.dispose();
  }
}

// =====================================================================
// Shared Geometry Pool + Rust-Style Detailed Structures & Props
// =====================================================================

const sharedGeoCache = new Map<string, THREE.BufferGeometry>();

function getBoxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `box:${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}`;
  let g = sharedGeoCache.get(key);
  if (!g) {
    g = ensureUv2(new THREE.BoxGeometry(w, h, d));
    sharedGeoCache.set(key, g);
  }
  return g;
}

function getCylGeo(rt: number, rb: number, h: number, segs: number): THREE.BufferGeometry {
  const key = `cyl:${rt.toFixed(3)}:${rb.toFixed(3)}:${h.toFixed(3)}:${segs}`;
  let g = sharedGeoCache.get(key);
  if (!g) {
    g = ensureUv2(new THREE.CylinderGeometry(rt, rb, h, segs));
    sharedGeoCache.set(key, g);
  }
  return g;
}

function getTriangleSlabGeo(height: number): THREE.BufferGeometry {
  const key = `trislab:${height.toFixed(3)}`;
  let g = sharedGeoCache.get(key);
  if (!g) {
    const shape = new THREE.Shape();
    shape.moveTo(-2.0, TRI_INRADIUS);
    shape.lineTo(2.0, TRI_INRADIUS);
    shape.lineTo(0, -TRI_CIRCUMRADIUS);
    shape.closePath();
    g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
    g.rotateX(Math.PI * 0.5);
    g.translate(0, height, 0);
    g.computeVertexNormals();
    ensureUv2(g);
    sharedGeoCache.set(key, g);
  }
  return g;
}

function getTriangleWallGeo(depth: number, height: number): THREE.BufferGeometry {
  const key = `triwall:${depth.toFixed(3)}:${height.toFixed(3)}`;
  let g = sharedGeoCache.get(key);
  if (!g) {
    const shape = new THREE.Shape();
    shape.moveTo(-2.0, 0);
    shape.lineTo(2.0, 0);
    shape.lineTo(0, height);
    shape.closePath();
    g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
    g.translate(0, 0, -depth * 0.5);
    g.computeVertexNormals();
    ensureUv2(g);
    sharedGeoCache.set(key, g);
  }
  return g;
}

export function createStructureMesh(
  type: StructureType,
  tier: BuildingTier,
  bank: MaterialBank,
  opts?: { isOpen?: boolean; hasCodeLock?: boolean; isLocked?: boolean; skinFinish?: SkinFinishConfig | null },
): THREE.Group {
  const g = new THREE.Group();
  const skinMat = opts?.skinFinish ? getSkinnedMaterial(opts.skinFinish, 'primary') : null;
  const skinAccentMat = opts?.skinFinish ? getSkinnedMaterial(opts.skinFinish, 'accent') : null;
  const mat = skinMat || bank.tiers[tier];
  const frameMat = skinAccentMat || (tier === 'twig' || tier === 'wood' ? bank.walnutWood : bank.darkSteel);

  if (type === 'foundation') {
    const slab = new THREE.Mesh(getBoxGeo(4.0, 0.68, 4.0), mat);
    slab.position.y = 0.34;
    slab.castShadow = true;
    slab.receiveShadow = true;
    g.add(slab);
    // Joist framing rim + corner anchor posts
    const rim = new THREE.Mesh(getBoxGeo(4.08, 0.14, 4.08), frameMat);
    rim.position.y = 0.65;
    rim.receiveShadow = true;
    g.add(rim);
    const postGeo = getBoxGeo(0.24, 0.76, 0.24);
    for (const px of [-1.92, 1.92]) {
      for (const pz of [-1.92, 1.92]) {
        const post = new THREE.Mesh(postGeo, frameMat);
        post.position.set(px, 0.38, pz);
        g.add(post);
      }
    }
  } else if (type === 'triangle_foundation') {
    const slab = new THREE.Mesh(getTriangleSlabGeo(0.68), mat);
    slab.castShadow = true;
    slab.receiveShadow = true;
    g.add(slab);
    const postGeo = getBoxGeo(0.24, 0.76, 0.24);
    for (const [px, pz] of [
      [-1.9, TRI_INRADIUS - 0.08],
      [1.9, TRI_INRADIUS - 0.08],
      [0, -TRI_CIRCUMRADIUS + 0.14],
    ]) {
      const post = new THREE.Mesh(postGeo, frameMat);
      post.position.set(px, 0.38, pz);
      g.add(post);
    }
    const edgeRim = new THREE.Mesh(getBoxGeo(4.02, 0.12, 0.16), frameMat);
    edgeRim.position.set(0, 0.66, TRI_INRADIUS - 0.04);
    g.add(edgeRim);
  } else if (type === 'ceiling') {
    const slab = new THREE.Mesh(getBoxGeo(4.0, 0.28, 4.0), mat);
    slab.position.y = 0.14;
    slab.castShadow = true;
    slab.receiveShadow = true;
    g.add(slab);
    for (const jz of [-1.3, 0, 1.3]) {
      const joist = new THREE.Mesh(getBoxGeo(3.96, 0.14, 0.18), frameMat);
      joist.position.set(0, 0.04, jz);
      g.add(joist);
    }
  } else if (type === 'triangle_ceiling') {
    const slab = new THREE.Mesh(getTriangleSlabGeo(0.28), mat);
    slab.castShadow = true;
    slab.receiveShadow = true;
    g.add(slab);
    const joist = new THREE.Mesh(getBoxGeo(3.8, 0.12, 0.16), frameMat);
    joist.position.set(0, 0.04, TRI_INRADIUS - 0.12);
    g.add(joist);
  } else if (type === 'balcony') {
    const deck = new THREE.Mesh(getBoxGeo(4.0, 0.24, 2.05), mat);
    deck.position.y = 0.12;
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck);
    const railTopF = new THREE.Mesh(getBoxGeo(4.02, 0.12, 0.14), frameMat);
    railTopF.position.set(0, 1.02, 0.96);
    const railMidF = new THREE.Mesh(getBoxGeo(4.0, 0.08, 0.1), mat);
    railMidF.position.set(0, 0.56, 0.96);
    g.add(railTopF, railMidF);
    for (const px of [-1.92, -0.65, 0.65, 1.92]) {
      const post = new THREE.Mesh(getBoxGeo(0.12, 1.0, 0.12), frameMat);
      post.position.set(px, 0.54, 0.96);
      g.add(post);
    }
    for (const sx of [-1.94, 1.94]) {
      const sideRail = new THREE.Mesh(getBoxGeo(0.12, 0.1, 2.02), frameMat);
      sideRail.position.set(sx, 1.02, 0);
      const brace = new THREE.Mesh(getBoxGeo(0.16, 0.16, 1.85), frameMat);
      brace.position.set(sx * 0.9, -0.45, -0.1);
      brace.rotation.x = -0.58;
      g.add(sideRail, brace);
    }
  } else if (type === 'roof') {
    const roofGroup = new THREE.Group();
    roofGroup.position.y = 0.68;
    roofGroup.rotation.x = 0.36;
    const deck = new THREE.Mesh(getBoxGeo(4.08, 0.18, 4.25), mat);
    deck.castShadow = true;
    deck.receiveShadow = true;
    roofGroup.add(deck);
    for (const rx of [-1.6, 0, 1.6]) {
      const rafter = new THREE.Mesh(getBoxGeo(0.16, 0.22, 4.3), frameMat);
      rafter.position.set(rx, -0.14, 0);
      roofGroup.add(rafter);
    }
    const ridge = new THREE.Mesh(getBoxGeo(4.12, 0.12, 0.24), bank.darkSteel);
    ridge.position.set(0, 0.1, -2.05);
    roofGroup.add(ridge);
    g.add(roofGroup);
  } else if (type === 'triangle_roof') {
    const roofGroup = new THREE.Group();
    roofGroup.position.y = 0.22;
    roofGroup.rotation.x = 0.34;
    const deck = new THREE.Mesh(getTriangleSlabGeo(0.2), mat);
    deck.castShadow = true;
    deck.receiveShadow = true;
    const ridge = new THREE.Mesh(getBoxGeo(4.0, 0.12, 0.22), bank.darkSteel);
    ridge.position.set(0, 0.16, TRI_INRADIUS - 0.1);
    roofGroup.add(deck, ridge);
    g.add(roofGroup);
  } else if (type === 'hatch') {
    // Frame around central stairwell opening
    const sTop = new THREE.Mesh(getBoxGeo(4.0, 0.25, 1.12), mat);
    sTop.position.set(0, 0.125, -1.44);
    const sBot = new THREE.Mesh(getBoxGeo(4.0, 0.25, 1.12), mat);
    sBot.position.set(0, 0.125, 1.44);
    const sLeft = new THREE.Mesh(getBoxGeo(1.12, 0.25, 1.76), mat);
    sLeft.position.set(-1.44, 0.125, 0);
    const sRight = new THREE.Mesh(getBoxGeo(1.12, 0.25, 1.76), mat);
    sRight.position.set(1.44, 0.125, 0);
    [sTop, sBot, sLeft, sRight].forEach((m) => {
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    });
    const collar = new THREE.Mesh(getBoxGeo(1.82, 0.14, 0.14), bank.darkSteel);
    collar.position.set(0, 0.26, -0.88);
    g.add(collar);

    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.26, -0.84);
    lidPivot.rotation.x = opts?.isOpen ? -1.32 : 0;
    const lid = new THREE.Mesh(getBoxGeo(1.66, 0.14, 1.68), bank.rustMetal);
    lid.position.set(0, 0.05, 0.84);
    lid.castShadow = true;
    lidPivot.add(lid);
    g.userData.lidPivot = lidPivot;
    g.add(lidPivot);
  } else if (type === 'wall') {
    const wall = new THREE.Mesh(getBoxGeo(4.0, WALL_HEIGHT, 0.3), mat);
    wall.position.y = WALL_HEIGHT * 0.5;
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);
    const topBeam = new THREE.Mesh(getBoxGeo(4.06, 0.18, 0.36), frameMat);
    topBeam.position.y = WALL_HEIGHT - 0.09;
    const botPlate = new THREE.Mesh(getBoxGeo(4.06, 0.14, 0.36), frameMat);
    botPlate.position.y = 0.07;
    g.add(topBeam, botPlate);
    for (const sx of [-1.9, 0, 1.9]) {
      const stud = new THREE.Mesh(getBoxGeo(0.18, WALL_HEIGHT, 0.36), frameMat);
      stud.position.set(sx, WALL_HEIGHT * 0.5, 0);
      g.add(stud);
    }
  } else if (type === 'low_wall') {
    const h = WALL_HEIGHT * 0.5;
    const wall = new THREE.Mesh(getBoxGeo(4.0, h, 0.3), mat);
    wall.position.y = h * 0.5;
    wall.castShadow = true;
    wall.receiveShadow = true;
    const topBeam = new THREE.Mesh(getBoxGeo(4.06, 0.16, 0.36), frameMat);
    topBeam.position.y = h - 0.08;
    const botPlate = new THREE.Mesh(getBoxGeo(4.06, 0.12, 0.36), frameMat);
    botPlate.position.y = 0.06;
    g.add(wall, topBeam, botPlate);
    for (const sx of [-1.9, 0, 1.9]) {
      const stud = new THREE.Mesh(getBoxGeo(0.16, h, 0.34), frameMat);
      stud.position.set(sx, h * 0.5, 0);
      g.add(stud);
    }
  } else if (type === 'high_wall') {
    const h = WALL_HEIGHT * 1.45;
    const wall = new THREE.Mesh(getBoxGeo(4.0, h, 0.36), mat);
    wall.position.y = h * 0.5;
    wall.castShadow = true;
    wall.receiveShadow = true;
    const topCap = new THREE.Mesh(getBoxGeo(4.08, 0.22, 0.48), frameMat);
    topCap.position.y = h - 0.11;
    g.add(wall, topCap);
    for (const sx of [-1.9, -0.65, 0.65, 1.9]) {
      const post = new THREE.Mesh(getBoxGeo(0.2, h + 0.16, 0.42), frameMat);
      post.position.set(sx, (h + 0.16) * 0.5, 0);
      g.add(post);
    }
  } else if (type === 'triangle_wall') {
    const tri = new THREE.Mesh(getTriangleWallGeo(0.3, WALL_HEIGHT), mat);
    tri.castShadow = true;
    tri.receiveShadow = true;
    const botBeam = new THREE.Mesh(getBoxGeo(4.06, 0.14, 0.36), frameMat);
    botBeam.position.y = 0.07;
    g.add(tri, botBeam);
  } else if (type === 'pillar') {
    const col = new THREE.Mesh(getBoxGeo(0.36, WALL_HEIGHT, 0.36), mat);
    col.position.y = WALL_HEIGHT * 0.5;
    col.castShadow = true;
    col.receiveShadow = true;
    const capTop = new THREE.Mesh(getBoxGeo(0.56, 0.22, 0.56), frameMat);
    capTop.position.y = WALL_HEIGHT - 0.11;
    const capBot = new THREE.Mesh(getBoxGeo(0.56, 0.22, 0.56), frameMat);
    capBot.position.y = 0.11;
    g.add(col, capTop, capBot);
  } else if (type === 'doorway') {
    const left = new THREE.Mesh(getBoxGeo(1.28, WALL_HEIGHT, 0.3), mat);
    left.position.set(-1.36, WALL_HEIGHT * 0.5, 0);
    const right = new THREE.Mesh(getBoxGeo(1.28, WALL_HEIGHT, 0.3), mat);
    right.position.set(1.36, WALL_HEIGHT * 0.5, 0);
    const top = new THREE.Mesh(getBoxGeo(1.44, 0.68, 0.3), mat);
    top.position.set(0, WALL_HEIGHT - 0.34, 0);
    [left, right, top].forEach((m) => {
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    });
    const jambGeo = getBoxGeo(0.12, 2.52, 0.38);
    for (const jx of [-0.72, 0.72]) {
      const j = new THREE.Mesh(jambGeo, frameMat);
      j.position.set(jx, 1.26, 0);
      g.add(j);
    }
    const lintel = new THREE.Mesh(getBoxGeo(1.56, 0.14, 0.38), frameMat);
    lintel.position.set(0, 2.52, 0);
    g.add(lintel);
  } else if (type === 'window_wall') {
    const bottom = new THREE.Mesh(getBoxGeo(4.0, 1.15, 0.3), mat);
    bottom.position.y = 0.575;
    const top = new THREE.Mesh(getBoxGeo(4.0, 0.85, 0.3), mat);
    top.position.y = WALL_HEIGHT - 0.425;
    const left = new THREE.Mesh(getBoxGeo(1.15, 1.2, 0.3), mat);
    left.position.set(-1.425, 1.75, 0);
    const right = new THREE.Mesh(getBoxGeo(1.15, 1.2, 0.3), mat);
    right.position.set(1.425, 1.75, 0);
    [bottom, top, left, right].forEach((m) => {
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
    });
    const sill = new THREE.Mesh(getBoxGeo(1.78, 0.12, 0.4), frameMat);
    sill.position.set(0, 1.15, 0);
    g.add(sill);
    const barGeo = getCylGeo(0.024, 0.024, 1.18, 6);
    for (const bx of [-0.52, -0.17, 0.17, 0.52]) {
      const bar = new THREE.Mesh(barGeo, bank.darkSteel);
      bar.position.set(bx, 1.75, 0);
      g.add(bar);
    }
  } else if (type === 'door') {
    const pivot = new THREE.Group();
    const width = 1.38;
    pivot.position.set(-width * 0.5, 0, 0);
    if (opts?.isOpen) pivot.rotation.y = Math.PI * 0.48;
    const panel = new THREE.Mesh(getBoxGeo(width, 2.48, 0.14), mat);
    panel.position.set(width * 0.5, 1.24, 0);
    panel.castShadow = true;
    panel.receiveShadow = true;
    pivot.add(panel);

    const braceTop = new THREE.Mesh(getBoxGeo(width - 0.1, 0.1, 0.18), frameMat);
    braceTop.position.set(width * 0.5, 2.08, 0);
    const braceBot = new THREE.Mesh(getBoxGeo(width - 0.1, 0.1, 0.18), frameMat);
    braceBot.position.set(width * 0.5, 0.44, 0);
    pivot.add(braceTop, braceBot);
    for (const hy of [0.45, 1.25, 2.05]) {
      const hinge = new THREE.Mesh(getCylGeo(0.04, 0.04, 0.18, 6), bank.rustMetal);
      hinge.position.set(0.03, hy, 0.08);
      pivot.add(hinge);
    }

    const handle = new THREE.Mesh(getBoxGeo(0.14, 0.24, 0.24), bank.darkSteel);
    handle.position.set(width - 0.22, 1.15, 0);
    pivot.add(handle);

    if (opts?.hasCodeLock) {
      const lockBox = new THREE.Mesh(getBoxGeo(0.16, 0.24, 0.22), bank.darkSteel);
      lockBox.position.set(width - 0.22, 1.44, 0);
      pivot.add(lockBox);
      const led = new THREE.Mesh(
        getBoxGeo(0.06, 0.06, 0.24),
        new THREE.MeshBasicMaterial({ color: opts.isLocked ? 0xef4444 : 0x22c55e }),
      );
      led.position.set(width - 0.22, 1.5, 0);
      pivot.add(led);
    }
    g.userData.pivot = pivot;
    g.add(pivot);
  } else if (type === 'double_door') {
    const leafW = 1.14;
    const leftPivot = new THREE.Group();
    leftPivot.position.set(-leafW, 0, 0);
    if (opts?.isOpen) leftPivot.rotation.y = Math.PI * 0.48;
    const lPanel = new THREE.Mesh(getBoxGeo(leafW, 2.48, 0.14), mat);
    lPanel.position.set(leafW * 0.5, 1.24, 0);
    lPanel.castShadow = true;
    lPanel.receiveShadow = true;
    const lBrace = new THREE.Mesh(getBoxGeo(leafW - 0.08, 0.1, 0.18), frameMat);
    lBrace.position.set(leafW * 0.5, 1.9, 0);
    const lHandle = new THREE.Mesh(getBoxGeo(0.12, 0.22, 0.22), bank.darkSteel);
    lHandle.position.set(leafW - 0.16, 1.15, 0);
    leftPivot.add(lPanel, lBrace, lHandle);

    const rightPivot = new THREE.Group();
    rightPivot.position.set(leafW, 0, 0);
    if (opts?.isOpen) rightPivot.rotation.y = -Math.PI * 0.48;
    const rPanel = new THREE.Mesh(getBoxGeo(leafW, 2.48, 0.14), mat);
    rPanel.position.set(-leafW * 0.5, 1.24, 0);
    rPanel.castShadow = true;
    rPanel.receiveShadow = true;
    const rBrace = new THREE.Mesh(getBoxGeo(leafW - 0.08, 0.1, 0.18), frameMat);
    rBrace.position.set(-leafW * 0.5, 1.9, 0);
    const rHandle = new THREE.Mesh(getBoxGeo(0.12, 0.22, 0.22), bank.darkSteel);
    rHandle.position.set(-leafW + 0.16, 1.15, 0);
    rightPivot.add(rPanel, rBrace, rHandle);

    if (opts?.hasCodeLock) {
      const lockBox = new THREE.Mesh(getBoxGeo(0.16, 0.24, 0.22), bank.darkSteel);
      lockBox.position.set(-leafW + 0.16, 1.44, 0);
      const led = new THREE.Mesh(
        getBoxGeo(0.06, 0.06, 0.24),
        new THREE.MeshBasicMaterial({ color: opts.isLocked ? 0xef4444 : 0x22c55e }),
      );
      led.position.set(-leafW + 0.16, 1.5, 0);
      rightPivot.add(lockBox, led);
    }

    g.userData.leftPivot = leftPivot;
    g.userData.rightPivot = rightPivot;
    g.add(leftPivot, rightPivot);
  } else if (type === 'shutter') {
    const leftPivot = new THREE.Group();
    leftPivot.position.set(-0.82, 1.75, 0.14);
    if (opts?.isOpen) leftPivot.rotation.y = -Math.PI * 0.65;
    const shL = new THREE.Mesh(getBoxGeo(0.82, 1.15, 0.12), mat);
    shL.position.set(0.41, 0, 0);
    shL.castShadow = true;
    leftPivot.add(shL);

    const rightPivot = new THREE.Group();
    rightPivot.position.set(0.82, 1.75, 0.14);
    if (opts?.isOpen) rightPivot.rotation.y = Math.PI * 0.65;
    const shR = new THREE.Mesh(getBoxGeo(0.82, 1.15, 0.12), mat);
    shR.position.set(-0.41, 0, 0);
    shR.castShadow = true;
    rightPivot.add(shR);

    g.userData.leftPivot = leftPivot;
    g.userData.rightPivot = rightPivot;
    g.add(leftPivot, rightPivot);
  } else if (type === 'stairs' || type === 'stairs_frame') {
    const steps = type === 'stairs_frame' ? 10 : 8;
    const stepW = type === 'stairs_frame' ? 2.4 : 3.6;
    const stepGeo = getBoxGeo(stepW, 0.18, 0.44);
    for (let i = 0; i < steps; i++) {
      const step = new THREE.Mesh(stepGeo, mat);
      step.position.set(0, 0.2 + i * (WALL_HEIGHT / steps), -1.7 + i * (3.4 / steps));
      step.castShadow = true;
      step.receiveShadow = true;
      g.add(step);
    }
    const railX = type === 'stairs_frame' ? 1.24 : 1.82;
    for (const sx of [-railX, railX]) {
      const stringer = new THREE.Mesh(getBoxGeo(0.16, 0.26, 4.9), frameMat);
      stringer.position.set(sx, WALL_HEIGHT * 0.52, 0);
      stringer.rotation.x = -Math.atan2(WALL_HEIGHT, 3.8);
      g.add(stringer);
      if (type === 'stairs_frame') {
        const rail = new THREE.Mesh(getBoxGeo(0.1, 0.1, 4.9), frameMat);
        rail.position.set(sx, WALL_HEIGHT * 0.52 + 0.78, 0);
        rail.rotation.x = -Math.atan2(WALL_HEIGHT, 3.8);
        g.add(rail);
      }
    }
  } else if (type === 'tool_cupboard') {
    const body = new THREE.Mesh(getBoxGeo(0.95, 1.85, 0.72), skinMat || bank.crateWood);
    body.position.y = 0.925;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const trimTop = new THREE.Mesh(getBoxGeo(1.02, 0.1, 0.78), skinAccentMat || bank.walnutWood);
    trimTop.position.y = 1.86;
    const doorLine = new THREE.Mesh(getBoxGeo(0.05, 1.72, 0.75), bank.darkSteel);
    doorLine.position.y = 0.92;
    const lock = new THREE.Mesh(getBoxGeo(0.18, 0.22, 0.78), bank.rustMetal);
    lock.position.set(0.14, 1.0, 0);
    g.add(trimTop, doorLine, lock);
  } else if (type === 'sleeping_bag') {
    const pad = new THREE.Mesh(getBoxGeo(1.05, 0.16, 2.05), skinAccentMat || bank.tacticalFabric);
    pad.position.y = 0.08;
    pad.receiveShadow = true;
    g.add(pad);
    const bolster = new THREE.Mesh(getCylGeo(0.14, 0.14, 0.98, 8), skinMat || bank.traderCloth);
    bolster.rotation.z = Math.PI * 0.5;
    bolster.position.set(0, 0.18, -0.78);
    const quilt = new THREE.Mesh(getBoxGeo(1.02, 0.06, 1.35), skinMat || bank.traderCloth);
    quilt.position.set(0, 0.18, 0.22);
    g.add(bolster, quilt);
  } else if (type === 'wood_chest') {
    const box = new THREE.Mesh(getBoxGeo(1.32, 0.68, 0.8), skinMat || bank.crateWood);
    box.position.y = 0.34;
    box.castShadow = true;
    box.receiveShadow = true;
    const lid = new THREE.Mesh(getBoxGeo(1.36, 0.14, 0.84), skinAccentMat || bank.walnutWood);
    lid.position.y = 0.72;
    lid.castShadow = true;
    const strapL = new THREE.Mesh(getBoxGeo(0.09, 0.78, 0.86), bank.darkSteel);
    strapL.position.set(-0.46, 0.42, 0);
    const strapR = new THREE.Mesh(getBoxGeo(0.09, 0.78, 0.86), bank.darkSteel);
    strapR.position.set(0.46, 0.42, 0);
    const clasp = new THREE.Mesh(getBoxGeo(0.16, 0.2, 0.08), bank.rustMetal);
    clasp.position.set(0, 0.66, 0.42);
    g.add(box, lid, strapL, strapR, clasp);
  } else if (type === 'workbench_1' || type === 'workbench_2' || type === 'research_table') {
    const topMat =
      skinMat ||
      (type === 'workbench_2' ? bank.darkSteel : type === 'research_table' ? bank.scientistSuit : bank.crateWood);
    const top = new THREE.Mesh(getBoxGeo(1.9, 0.12, 0.98), topMat);
    top.position.y = 0.94;
    top.castShadow = true;
    top.receiveShadow = true;
    g.add(top);
    const shelf = new THREE.Mesh(getBoxGeo(1.65, 0.08, 0.82), skinAccentMat || bank.walnutWood);
    shelf.position.y = 0.28;
    g.add(shelf);
    const legGeo = getBoxGeo(0.11, 0.92, 0.11);
    for (const lx of [-0.82, 0.82]) {
      for (const lz of [-0.4, 0.4]) {
        const leg = new THREE.Mesh(legGeo, bank.tiers.wood);
        leg.position.set(lx, 0.46, lz);
        leg.castShadow = true;
        g.add(leg);
      }
    }
    const vise = new THREE.Mesh(getBoxGeo(0.28, 0.22, 0.28), bank.rustMetal);
    vise.position.set(-0.62, 1.1, 0.2);
    const grinder = new THREE.Mesh(getCylGeo(0.16, 0.16, 0.08, 12), bank.tiers.stone);
    grinder.rotation.z = Math.PI * 0.5;
    grinder.position.set(0.55, 1.14, -0.15);
    g.add(vise, grinder);
  } else if (type === 'furnace') {
    const plinth = new THREE.Mesh(getCylGeo(0.68, 0.78, 0.24, 10), skinAccentMat || bank.tiers.stone);
    plinth.position.y = 0.12;
    const body = new THREE.Mesh(getCylGeo(0.54, 0.68, 1.05, 10), skinMat || bank.tiers.stone);
    body.position.y = 0.72;
    body.castShadow = true;
    body.receiveShadow = true;
    const chimney = new THREE.Mesh(getCylGeo(0.22, 0.36, 0.72, 10), bank.rustMetal);
    chimney.position.y = 1.54;
    const band = new THREE.Mesh(getCylGeo(0.57, 0.57, 0.1, 10), bank.darkSteel);
    band.position.y = 1.14;
    const fireboxArch = new THREE.Mesh(getBoxGeo(0.42, 0.44, 0.22), bank.darkSteel);
    fireboxArch.position.set(0, 0.38, 0.56);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff7722 }),
    );
    glow.position.set(0, 0.35, 0.54);
    glow.name = 'emberGlow';
    g.add(plinth, body, chimney, band, fireboxArch, glow);
  } else if (type === 'refinery') {
    const base = new THREE.Mesh(getBoxGeo(2.2, 0.22, 1.6), bank.concrete);
    base.position.y = 0.11;
    const drumL = new THREE.Mesh(getCylGeo(0.46, 0.46, 1.45, 12), skinMat || bank.rustMetal);
    drumL.position.set(-0.52, 0.95, 0);
    drumL.castShadow = true;
    const drumR = new THREE.Mesh(getCylGeo(0.42, 0.42, 1.2, 12), skinAccentMat || bank.barrelRed);
    drumR.position.set(0.52, 0.82, 0.1);
    drumR.castShadow = true;
    const stack = new THREE.Mesh(getCylGeo(0.16, 0.2, 1.15, 10), bank.darkSteel);
    stack.position.set(-0.52, 2.05, 0);
    const pipe = new THREE.Mesh(getCylGeo(0.08, 0.08, 1.1, 8), bank.darkSteel);
    pipe.rotation.z = Math.PI * 0.5;
    pipe.position.set(0, 1.38, 0.05);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xff6b1a }),
    );
    glow.position.set(-0.52, 0.38, 0.46);
    glow.name = 'emberGlow';
    g.add(base, drumL, drumR, stack, pipe, glow);
  }

  return g;
}

export function createContainerMesh(type: ContainerType, bank: MaterialBank): THREE.Group {
  const g = new THREE.Group();
  if (type === 'barrel') {
    const mat = Math.random() > 0.45 ? bank.barrelRed : bank.barrelBlue;
    const body = new THREE.Mesh(getCylGeo(0.45, 0.45, 1.12, 14), mat);
    body.position.y = 0.56;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const ribGeo = getCylGeo(0.47, 0.47, 0.055, 14);
    for (const ry of [0.04, 0.32, 0.82, 1.08]) {
      const rib = new THREE.Mesh(ribGeo, bank.darkSteel);
      rib.position.y = ry;
      g.add(rib);
    }
    const bung = new THREE.Mesh(getCylGeo(0.05, 0.05, 0.06, 8), bank.rustMetal);
    bung.position.set(0.2, 1.13, 0.14);
    g.add(bung);
  } else if (type === 'crate_military') {
    const box = new THREE.Mesh(getBoxGeo(1.18, 0.64, 0.8), bank.crateMilitary);
    box.position.y = 0.32;
    box.castShadow = true;
    box.receiveShadow = true;
    const lid = new THREE.Mesh(getBoxGeo(1.22, 0.12, 0.84), bank.darkSteel);
    lid.position.y = 0.66;
    const handleGeo = getBoxGeo(0.08, 0.14, 0.28);
    for (const hx of [-0.62, 0.62]) {
      const h = new THREE.Mesh(handleGeo, bank.rustMetal);
      h.position.set(hx, 0.44, 0);
      g.add(h);
    }
    g.add(box, lid);
  } else if (type === 'crate_elite') {
    const box = new THREE.Mesh(getBoxGeo(1.36, 0.78, 0.92), bank.crateElite);
    box.position.y = 0.39;
    box.castShadow = true;
    box.receiveShadow = true;
    const lid = new THREE.Mesh(getBoxGeo(1.42, 0.14, 0.98), bank.hazardYellow);
    lid.position.y = 0.82;
    const clasp = new THREE.Mesh(getBoxGeo(0.26, 0.24, 0.12), bank.darkSteel);
    clasp.position.set(0, 0.74, 0.48);
    const beacon = new THREE.Mesh(
      getBoxGeo(0.2, 0.06, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
    );
    beacon.position.set(0.45, 0.9, 0.44);
    g.add(box, lid, clasp, beacon);
  } else if (type === 'crate_medical') {
    const box = new THREE.Mesh(getBoxGeo(0.92, 0.48, 0.64), bank.crateMedical);
    box.position.y = 0.24;
    box.castShadow = true;
    const crossV = new THREE.Mesh(getBoxGeo(0.1, 0.04, 0.36), bank.barrelRed);
    crossV.position.set(0, 0.5, 0);
    const crossH = new THREE.Mesh(getBoxGeo(0.36, 0.04, 0.1), bank.barrelRed);
    crossH.position.set(0, 0.5, 0);
    g.add(box, crossV, crossH);
  } else if (type === 'crate_component') {
    const box = new THREE.Mesh(getBoxGeo(1.08, 0.66, 0.78), bank.crateComponent);
    box.position.y = 0.33;
    box.castShadow = true;
    const rim = new THREE.Mesh(getBoxGeo(1.14, 0.1, 0.84), bank.darkSteel);
    rim.position.y = 0.66;
    g.add(box, rim);
  } else if (type === 'crate_secret') {
    const box = new THREE.Mesh(getBoxGeo(1.15, 0.62, 0.78), bank.crateSecret);
    box.position.y = 0.31;
    box.castShadow = true;
    const strip = new THREE.Mesh(getBoxGeo(1.18, 0.09, 0.81), bank.barrelRed);
    strip.position.y = 0.58;
    const led = new THREE.Mesh(
      getBoxGeo(0.18, 0.07, 0.06),
      new THREE.MeshBasicMaterial({ color: 0xef4444 }),
    );
    led.position.set(0, 0.48, 0.4);
    g.add(box, strip, led);
  } else if (type === 'airdrop') {
    const box = new THREE.Mesh(getBoxGeo(1.75, 1.5, 1.75), bank.airdropCrate);
    box.position.y = 0.75;
    box.castShadow = true;
    const frame = new THREE.Mesh(getBoxGeo(1.82, 0.16, 1.82), bank.darkSteel);
    frame.position.y = 1.46;
    const beacon = new THREE.Mesh(
      getCylGeo(0.12, 0.12, 24, 8),
      new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.42 }),
    );
    beacon.position.y = 12.5;
    g.add(box, frame, beacon);
  } else if (type === 'loot_bag') {
    const bag = new THREE.Mesh(
      ensureUv2(new THREE.DodecahedronGeometry(0.44, 1)),
      bank.traderCloth,
    );
    bag.scale.set(1.25, 0.65, 1.0);
    bag.position.y = 0.25;
    bag.castShadow = true;
    const strap = new THREE.Mesh(getBoxGeo(0.95, 0.08, 0.14), bank.darkSteel);
    strap.position.y = 0.42;
    g.add(bag, strap);
  } else {
    const box = new THREE.Mesh(getBoxGeo(1.06, 0.66, 0.74), bank.crateWood);
    box.position.y = 0.33;
    box.castShadow = true;
    box.receiveShadow = true;
    const lid = new THREE.Mesh(getBoxGeo(1.1, 0.1, 0.78), bank.walnutWood);
    lid.position.y = 0.68;
    const strap = new THREE.Mesh(getBoxGeo(1.12, 0.08, 0.8), bank.darkSteel);
    strap.position.y = 0.5;
    g.add(box, lid, strap);
  }
  return g;
}

export function createCharacterMesh(kind: 'player' | NpcType, bank: MaterialBank): THREE.Group {
  const g = new THREE.Group();

  // 1. Sculpted Wildlife Animals
  if (kind === 'deer' || kind === 'boar' || kind === 'wolf' || kind === 'bear') {
    const bodyColor =
      kind === 'deer' ? 0x8b5e3c : kind === 'boar' ? 0x4b3b30 : kind === 'wolf' ? 0x6b727a : 0x3b281c;
    const mat = new THREE.MeshStandardMaterial({
      color: bodyColor,
      normalMap: bank.tacticalFabric.normalMap,
      normalScale: new THREE.Vector2(0.38, 0.38),
      roughness: 0.88,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.75 });
    const s = kind === 'bear' ? 1.45 : kind === 'deer' ? 1.05 : 0.88;

    // Tapered ribcage + haunches
    const ribcage = new THREE.Mesh(getCylGeo(0.28 * s, 0.34 * s, 0.85 * s, 10), mat);
    ribcage.rotation.x = Math.PI * 0.5;
    ribcage.position.set(0, 0.76 * s, 0.14 * s);
    ribcage.castShadow = true;
    g.add(ribcage);

    const haunch = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.32 * s, 10, 8)), mat);
    haunch.scale.set(0.92, 1.0, 1.25);
    haunch.position.set(0, 0.75 * s, -0.35 * s);
    haunch.castShadow = true;
    g.add(haunch);

    const neck = new THREE.Mesh(getCylGeo(0.16 * s, 0.24 * s, 0.45 * s, 8), mat);
    neck.position.set(0, 0.94 * s, 0.62 * s);
    neck.rotation.x = kind === 'deer' ? 0.38 : 0.92;
    g.add(neck);

    const cranium = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.22 * s, 10, 8)), mat);
    cranium.scale.set(0.88, 0.92, 1.15);
    cranium.position.set(0, kind === 'deer' ? 1.15 * s : 0.94 * s, 0.82 * s);
    g.add(cranium);

    const snout = new THREE.Mesh(getCylGeo(0.08 * s, 0.14 * s, 0.32 * s, 8), mat);
    snout.rotation.x = Math.PI * 0.5;
    snout.position.set(0, (kind === 'deer' ? 1.11 : 0.9) * s, 1.02 * s);
    g.add(snout);

    const nose = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.055 * s, 6, 6)), darkMat);
    nose.position.set(0, (kind === 'deer' ? 1.11 : 0.9) * s, 1.18 * s);
    g.add(nose);

    // Ears
    const earGeo = ensureUv2(new THREE.ConeGeometry(0.07 * s, 0.2 * s, 5));
    for (const ex of [-0.14 * s, 0.14 * s]) {
      const ear = new THREE.Mesh(earGeo, mat);
      ear.position.set(ex, (kind === 'deer' ? 1.32 : 1.1) * s, 0.78 * s);
      ear.rotation.z = ex > 0 ? -0.45 : 0.45;
      g.add(ear);
    }

    if (kind === 'deer') {
      const antMat = new THREE.MeshStandardMaterial({ color: 0xd1c4aa, roughness: 0.7 });
      const antGeo = getCylGeo(0.02, 0.036, 0.52, 6);
      const tineGeo = getCylGeo(0.012, 0.022, 0.25, 5);
      for (const sx of [-0.14, 0.14]) {
        const antler = new THREE.Mesh(antGeo, antMat);
        antler.position.set(sx, 1.48, 0.78);
        antler.rotation.z = sx * -1.4;
        const tine = new THREE.Mesh(tineGeo, antMat);
        tine.position.set(sx * 1.4, 1.56, 0.86);
        tine.rotation.x = 0.55;
        g.add(antler, tine);
      }
    } else if (kind === 'boar') {
      const tuskMat = new THREE.MeshStandardMaterial({ color: 0xf5eedc, roughness: 0.5 });
      const tuskGeo = getCylGeo(0.01, 0.025, 0.18, 5);
      for (const tx of [-0.1 * s, 0.1 * s]) {
        const tusk = new THREE.Mesh(tuskGeo, tuskMat);
        tusk.position.set(tx, 0.88 * s, 1.1 * s);
        tusk.rotation.x = -0.7;
        g.add(tusk);
      }
    }

    const tail = new THREE.Mesh(getCylGeo(0.04 * s, 0.08 * s, 0.38 * s, 6), mat);
    tail.position.set(0, 0.76 * s, -0.68 * s);
    tail.rotation.x = -0.9;
    g.add(tail);

    const upperLegGeo = getCylGeo(0.095 * s, 0.075 * s, 0.38 * s, 7);
    const lowerLegGeo = getCylGeo(0.065 * s, 0.05 * s, 0.34 * s, 7);
    for (const [lx, lz] of [
      [-0.22 * s, 0.42 * s],
      [0.22 * s, 0.42 * s],
      [-0.22 * s, -0.42 * s],
      [0.22 * s, -0.42 * s],
    ]) {
      const u = new THREE.Mesh(upperLegGeo, mat);
      u.position.set(lx, 0.48 * s, lz);
      u.castShadow = true;
      const l = new THREE.Mesh(lowerLegGeo, darkMat);
      l.position.set(lx, 0.17 * s, lz);
      g.add(u, l);
    }
    return g;
  }

  // 2. Sculpted Humanoid Rig (with tapered limbs, chest rig, backpack, & independent headGroup for FreeLook!)
  const scale = kind === 'boss' ? 1.28 : kind === 'heavy_scientist' ? 1.18 : 1.0;
  const torsoMat =
    kind === 'scientist'
      ? bank.scientistSuit
      : kind === 'heavy_scientist'
        ? bank.barrelBlue
        : kind === 'trader'
          ? bank.traderCloth
          : kind === 'boss'
            ? bank.tiers.armored
            : bank.tacticalFabric;

  const legGeo = getCylGeo(0.115, 0.088, 0.74, 8);
  const bootGeo = getBoxGeo(0.18, 0.16, 0.28);

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.14, 0.44, 0);
  leftLeg.name = 'leftLeg';
  const lLegMesh = new THREE.Mesh(legGeo, bank.pantsFabric);
  lLegMesh.castShadow = true;
  const lBoot = new THREE.Mesh(bootGeo, bank.darkSteel);
  lBoot.position.set(0, -0.36, 0.04);
  leftLeg.add(lLegMesh, lBoot);
  g.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.14, 0.44, 0);
  rightLeg.name = 'rightLeg';
  const rLegMesh = new THREE.Mesh(legGeo, bank.pantsFabric);
  rLegMesh.castShadow = true;
  const rBoot = new THREE.Mesh(bootGeo, bank.darkSteel);
  rBoot.position.set(0, -0.36, 0.04);
  rightLeg.add(rLegMesh, rBoot);
  g.add(rightLeg);

  // Tapered chest + tactical plate vest
  const chest = new THREE.Mesh(getCylGeo(0.28, 0.23, 0.7, 10), torsoMat);
  chest.scale.set(1.05, 1.0, 0.62);
  chest.position.y = 1.15;
  chest.castShadow = true;
  g.add(chest);

  const rig = new THREE.Mesh(
    getBoxGeo(0.46, 0.44, 0.34),
    kind === 'boss' || kind === 'heavy_scientist' ? bank.darkSteel : bank.crateMilitary,
  );
  rig.position.y = 1.18;
  rig.castShadow = true;
  g.add(rig);

  // Heavy Scientist armored pauldrons & ammo pack
  if (kind === 'heavy_scientist') {
    for (const sx of [-0.36, 0.36]) {
      const pauldron = new THREE.Mesh(getBoxGeo(0.2, 0.18, 0.26), bank.darkSteel);
      pauldron.position.set(sx, 1.48, 0);
      pauldron.castShadow = true;
      g.add(pauldron);
    }
    const tank = new THREE.Mesh(getBoxGeo(0.36, 0.46, 0.24), bank.darkSteel);
    tank.position.set(0, 1.2, -0.25);
    g.add(tank);
  }

  // Backpack on players, patrols, and guards
  if (kind === 'player' || kind === 'patrol' || kind === 'guard') {
    const pack = new THREE.Mesh(getBoxGeo(0.36, 0.48, 0.22), bank.traderCloth);
    pack.position.set(0, 1.18, -0.24);
    pack.castShadow = true;
    const roll = new THREE.Mesh(getCylGeo(0.08, 0.08, 0.38, 8), bank.tacticalFabric);
    roll.rotation.z = Math.PI * 0.5;
    roll.position.set(0, 1.46, -0.24);
    g.add(pack, roll);
  }

  // Head Group (supports FreeLook headYawOffset rotation independently of body!)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.69, 0);
  headGroup.name = 'headGroup';

  const head = new THREE.Mesh(
    ensureUv2(new THREE.SphereGeometry(kind === 'heavy_scientist' ? 0.195 : 0.175, 12, 10)),
    kind === 'scientist' || kind === 'boss' || kind === 'heavy_scientist' ? torsoMat : bank.skin,
  );
  head.scale.set(0.95, 1.08, 1.02);
  head.castShadow = true;
  headGroup.add(head);

  if (kind === 'scientist' || kind === 'boss' || kind === 'heavy_scientist') {
    if (kind === 'heavy_scientist') {
      const shroud = new THREE.Mesh(getCylGeo(0.21, 0.23, 0.18, 10), bank.darkSteel);
      shroud.position.y = -0.05;
      headGroup.add(shroud);
    }
    const visor = new THREE.Mesh(
      getBoxGeo(0.24, 0.12, 0.1),
      new THREE.MeshStandardMaterial({
        color: kind === 'boss' ? 0xef4444 : kind === 'heavy_scientist' ? 0xf59e0b : 0x38bdf8,
        emissive: kind === 'boss' ? 0x770000 : kind === 'heavy_scientist' ? 0x92400e : 0x0a4b66,
        roughness: 0.2,
      }),
    );
    visor.position.set(0, 0.02, 0.15);
    headGroup.add(visor);
  } else if (kind === 'player' || kind === 'guard' || kind === 'patrol') {
    const helmet = new THREE.Mesh(
      ensureUv2(new THREE.SphereGeometry(0.19, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58)),
      kind === 'guard' ? bank.crateMilitary : bank.darkSteel,
    );
    helmet.position.y = 0.02;
    headGroup.add(helmet);
  }
  g.add(headGroup);

  // Arms
  const rightArmGroup = new THREE.Group();
  rightArmGroup.position.set(0.36, 1.42, 0);
  rightArmGroup.name = 'rightArm';
  const rArmMesh = new THREE.Mesh(getCylGeo(0.085, 0.07, 0.56, 8), torsoMat);
  rArmMesh.position.y = -0.24;
  rArmMesh.castShadow = true;
  rightArmGroup.add(rArmMesh);

  if (kind !== 'trader') {
    const gun = new THREE.Mesh(
      getBoxGeo(0.075, 0.13, kind === 'heavy_scientist' ? 0.88 : 0.68),
      bank.gunmetal,
    );
    gun.position.set(0, -0.34, kind === 'heavy_scientist' ? 0.42 : 0.34);
    rightArmGroup.add(gun);
    rightArmGroup.rotation.x = -Math.PI * 0.32;
  }
  g.add(rightArmGroup);

  const leftArm = new THREE.Mesh(getCylGeo(0.085, 0.07, 0.56, 8), torsoMat);
  leftArm.position.set(-0.36, 1.18, 0);
  leftArm.name = 'leftArm';
  leftArm.castShadow = true;
  g.add(leftArm);

  g.scale.setScalar(scale);
  return g;
}

const _grassM = new THREE.Matrix4();
const _grassPos = new THREE.Vector3();
const _grassQuat = new THREE.Quaternion();
const _grassSc = new THREE.Vector3();
const _grassEuler = new THREE.Euler();
const _grassCol = new THREE.Color();

export function createVehicleMesh(type: 'car' | 'boat', bank: MaterialBank): THREE.Group {
  const g = new THREE.Group();

  if (type === 'car') {
    const bodyMat = bank.rustMetal;
    const frameMat = bank.darkSteel;
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 0.9, metalness: 0.08 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.45, metalness: 0.72 });
    const seatMat = bank.tacticalFabric;
    const headGlow = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const tailGlow = new THREE.MeshBasicMaterial({ color: 0xef4444 });

    // Lower chassis & skid plate
    const chassis = new THREE.Mesh(getBoxGeo(1.75, 0.28, 3.65), frameMat);
    chassis.position.set(0, 0.46, 0);
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    g.add(chassis);

    // Rust hood & front bumper
    const hood = new THREE.Mesh(getBoxGeo(1.48, 0.34, 1.15), bodyMat);
    hood.position.set(0, 0.74, -1.05);
    hood.rotation.x = 0.08;
    hood.castShadow = true;
    g.add(hood);

    const bumper = new THREE.Mesh(getBoxGeo(1.86, 0.18, 0.22), frameMat);
    bumper.position.set(0, 0.5, -1.9);
    g.add(bumper);

    // Rear engine bay & spare fuel drum
    const engine = new THREE.Mesh(getBoxGeo(1.36, 0.48, 0.96), bank.gunmetal);
    engine.position.set(0, 0.82, 1.15);
    engine.castShadow = true;
    const drum = new THREE.Mesh(getCylGeo(0.24, 0.24, 0.56, 10), bank.barrelRed);
    drum.rotation.z = Math.PI * 0.5;
    drum.position.set(0, 1.12, 1.28);
    g.add(engine, drum);

    // Side sills & bucket seats
    for (const sx of [-0.82, 0.82]) {
      const sill = new THREE.Mesh(getBoxGeo(0.14, 0.28, 1.9), bodyMat);
      sill.position.set(sx, 0.72, -0.05);
      g.add(sill);
    }
    const seatL = new THREE.Mesh(getBoxGeo(0.56, 0.62, 0.56), seatMat);
    seatL.position.set(-0.38, 0.88, 0.15);
    const seatR = new THREE.Mesh(getBoxGeo(0.56, 0.62, 0.56), seatMat);
    seatR.position.set(0.38, 0.88, 0.15);
    const dash = new THREE.Mesh(getBoxGeo(1.45, 0.26, 0.32), frameMat);
    dash.position.set(0, 0.96, -0.52);
    const steerCol = new THREE.Mesh(getCylGeo(0.04, 0.04, 0.38, 6), frameMat);
    steerCol.rotation.x = 0.7;
    steerCol.position.set(-0.38, 1.05, -0.35);
    const steerWheel = new THREE.Mesh(getCylGeo(0.18, 0.18, 0.05, 10), tireMat);
    steerWheel.rotation.x = 0.7;
    steerWheel.position.set(-0.38, 1.15, -0.24);
    g.add(seatL, seatR, dash, steerCol, steerWheel);

    // Welded roll cage bars
    const pillarGeo = getCylGeo(0.045, 0.045, 1.18, 6);
    for (const [px, pz, tilt] of [
      [-0.74, -0.55, -0.25],
      [0.74, -0.55, -0.25],
      [-0.74, 0.72, 0.18],
      [0.74, 0.72, 0.18],
    ]) {
      const p = new THREE.Mesh(pillarGeo, frameMat);
      p.position.set(px, 1.38, pz);
      p.rotation.x = tilt;
      p.castShadow = true;
      g.add(p);
    }
    const roofFrame = new THREE.Mesh(getBoxGeo(1.52, 0.08, 1.15), bodyMat);
    roofFrame.position.set(0, 1.92, 0.12);
    roofFrame.castShadow = true;
    g.add(roofFrame);

    // Headlights & taillights
    for (const hx of [-0.55, 0.55]) {
      const hl = new THREE.Mesh(getCylGeo(0.11, 0.11, 0.08, 10), headGlow);
      hl.rotation.x = Math.PI * 0.5;
      hl.position.set(hx, 0.74, -1.78);
      const tl = new THREE.Mesh(getBoxGeo(0.22, 0.1, 0.06), tailGlow);
      tl.position.set(hx, 0.68, 1.84);
      g.add(hl, tl);
    }

    // 4 wheels (front pivots + spin references in userData)
    const wheels: THREE.Object3D[] = [];
    const frontWheels: THREE.Object3D[] = [];
    const tireGeo = getCylGeo(0.44, 0.44, 0.3, 14);
    const rimGeo = getCylGeo(0.24, 0.24, 0.32, 10);
    for (const [wx, wz, isFront] of [
      [-0.95, -1.25, true],
      [0.95, -1.25, true],
      [-0.95, 1.25, false],
      [0.95, 1.25, false],
    ] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(wx, 0.44, wz);
      const wheelSpin = new THREE.Group();
      const tire = new THREE.Mesh(tireGeo, tireMat);
      tire.rotation.z = Math.PI * 0.5;
      tire.castShadow = true;
      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.rotation.z = Math.PI * 0.5;
      wheelSpin.add(tire, rim);
      pivot.add(wheelSpin);
      g.add(pivot);
      wheels.push(wheelSpin);
      if (isFront) frontWheels.push(pivot);
    }
    g.userData.wheels = wheels;
    g.userData.frontWheels = frontWheels;
  } else {
    // RIB Motor Boat
    const tubeMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.1 });
    const deckMat = bank.rustMetal;
    const trimMat = bank.darkSteel;

    const hullFloor = new THREE.Mesh(getBoxGeo(1.78, 0.28, 3.85), deckMat);
    hullFloor.position.set(0, 0.22, 0.1);
    hullFloor.castShadow = true;
    hullFloor.receiveShadow = true;
    g.add(hullFloor);

    // Side inflatable pontoons
    const pontoonGeo = getCylGeo(0.32, 0.32, 3.55, 12);
    for (const px of [-0.96, 0.96]) {
      const tube = new THREE.Mesh(pontoonGeo, tubeMat);
      tube.rotation.x = Math.PI * 0.5;
      tube.position.set(px, 0.42, 0.15);
      tube.castShadow = true;
      g.add(tube);
    }
    // Tapered bow nose
    const bow = new THREE.Mesh(getCylGeo(0.28, 0.98, 1.25, 10), tubeMat);
    bow.rotation.x = -Math.PI * 0.5;
    bow.scale.set(1.0, 1.0, 0.58);
    bow.position.set(0, 0.48, -2.05);
    bow.castShadow = true;
    g.add(bow);

    // Transom & Center Console
    const transom = new THREE.Mesh(getBoxGeo(1.85, 0.64, 0.18), trimMat);
    transom.position.set(0, 0.48, 1.98);
    const consoleBox = new THREE.Mesh(getBoxGeo(0.74, 0.88, 0.62), trimMat);
    consoleBox.position.set(0, 0.76, -0.35);
    consoleBox.castShadow = true;
    const windshield = new THREE.Mesh(
      getBoxGeo(0.68, 0.36, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.45, roughness: 0.15 }),
    );
    windshield.position.set(0, 1.32, -0.58);
    windshield.rotation.x = 0.25;
    const bench = new THREE.Mesh(getBoxGeo(0.95, 0.42, 0.48), bank.tacticalFabric);
    bench.position.set(0, 0.56, 0.62);
    g.add(transom, consoleBox, windshield, bench);

    // Fuel tank + Outboard motor + spinning propeller
    const fuelTank = new THREE.Mesh(getBoxGeo(0.45, 0.3, 0.55), bank.barrelRed);
    fuelTank.position.set(0.42, 0.48, 1.42);
    const motorCowling = new THREE.Mesh(getBoxGeo(0.36, 0.46, 0.52), trimMat);
    motorCowling.position.set(0, 0.88, 2.22);
    const motorShaft = new THREE.Mesh(getBoxGeo(0.14, 0.68, 0.22), bank.gunmetal);
    motorShaft.position.set(0, 0.38, 2.24);
    const propeller = new THREE.Group();
    propeller.position.set(0, 0.08, 2.38);
    const bladeGeo = getBoxGeo(0.32, 0.07, 0.04);
    const b1 = new THREE.Mesh(bladeGeo, bank.rustMetal);
    const b2 = new THREE.Mesh(bladeGeo, bank.rustMetal);
    b2.rotation.z = Math.PI * 0.5;
    propeller.add(b1, b2);
    g.add(fuelTank, motorCowling, motorShaft, propeller);

    // Bow spotlight
    const bowLight = new THREE.Mesh(getBoxGeo(0.24, 0.12, 0.14), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    bowLight.position.set(0, 0.72, -2.18);
    g.add(bowLight);

    g.userData.propeller = propeller;
  }

  return g;
}

export function createHelicopterMesh(bank: MaterialBank): THREE.Group {
  const g = new THREE.Group();
  const hullMat = bank.darkSteel;
  const trimMat = bank.barrelRed;
  const rotorMat = bank.gunmetal;

  // Fuselage hull
  const hull = new THREE.Mesh(getBoxGeo(2.6, 2.25, 7.6), hullMat);
  hull.position.set(0, 1.7, 0.2);
  hull.castShadow = true;
  hull.receiveShadow = true;
  g.add(hull);

  // Nose & Armored Cockpit
  const nose = new THREE.Mesh(getBoxGeo(2.3, 1.65, 2.2), hullMat);
  nose.position.set(0, 1.4, -4.2);
  nose.rotation.x = 0.16;
  nose.castShadow = true;
  const windshield = new THREE.Mesh(
    getBoxGeo(2.05, 0.95, 1.15),
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.15, metalness: 0.45, transparent: true, opacity: 0.65 }),
  );
  windshield.position.set(0, 2.15, -3.55);
  windshield.rotation.x = -0.35;
  g.add(nose, windshield);

  // Red Cobalt Rescue Stripe & Cargo Side Sponsons
  const stripe = new THREE.Mesh(getBoxGeo(2.7, 0.32, 6.2), trimMat);
  stripe.position.set(0, 1.45, 0.4);
  g.add(stripe);
  for (const sx of [-1.45, 1.45]) {
    const sponson = new THREE.Mesh(getBoxGeo(0.55, 0.62, 3.2), bank.crateMilitary);
    sponson.position.set(sx, 1.05, 0.3);
    sponson.castShadow = true;
    g.add(sponson);
  }

  // Twin Jet Turbine Cowlings
  const mastBase = new THREE.Mesh(getBoxGeo(1.7, 0.88, 3.4), bank.rustMetal);
  mastBase.position.set(0, 3.15, 0.1);
  g.add(mastBase);
  for (const ex of [-0.6, 0.6]) {
    const exhaust = new THREE.Mesh(getCylGeo(0.24, 0.28, 0.72, 8), bank.gunmetal);
    exhaust.rotation.x = Math.PI * 0.45;
    exhaust.position.set(ex, 3.22, 1.9);
    g.add(exhaust);
  }

  // Tail Boom + Stabilizers
  const tailBoom = new THREE.Mesh(getBoxGeo(0.75, 0.85, 6.8), hullMat);
  tailBoom.position.set(0, 2.25, 7.1);
  tailBoom.castShadow = true;
  const fin = new THREE.Mesh(getBoxGeo(0.24, 2.15, 1.15), trimMat);
  fin.position.set(0, 3.05, 10.35);
  fin.rotation.x = -0.28;
  const hStab = new THREE.Mesh(getBoxGeo(3.2, 0.14, 0.85), trimMat);
  hStab.position.set(0, 2.25, 8.8);
  g.add(tailBoom, fin, hStab);

  // Landing Skids
  for (const sx of [-1.25, 1.25]) {
    const skid = new THREE.Mesh(getCylGeo(0.08, 0.08, 6.2, 8), rotorMat);
    skid.rotation.x = Math.PI * 0.5;
    skid.position.set(sx, 0.12, -0.35);
    g.add(skid);
    for (const sz of [-1.6, 1.1]) {
      const strut = new THREE.Mesh(getCylGeo(0.06, 0.06, 0.95, 6), rotorMat);
      strut.position.set(sx * 0.85, 0.55, sz);
      strut.rotation.z = sx > 0 ? 0.38 : -0.38;
      g.add(strut);
    }
  }

  // Main 4-blade Spinning Rotor
  const mainRotor = new THREE.Group();
  mainRotor.position.set(0, 3.85, 0);
  const hub = new THREE.Mesh(getCylGeo(0.32, 0.38, 0.48, 10), rotorMat);
  mainRotor.add(hub);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(getBoxGeo(11.6, 0.07, 0.36), rotorMat);
    blade.rotation.y = (i * Math.PI) / 2;
    blade.castShadow = true;
    mainRotor.add(blade);
  }
  g.add(mainRotor);

  // Tail Rotor
  const tailRotor = new THREE.Group();
  tailRotor.position.set(0.45, 3.35, 10.45);
  for (let i = 0; i < 2; i++) {
    const tBlade = new THREE.Mesh(getBoxGeo(0.06, 2.2, 0.18), trimMat);
    tBlade.rotation.x = (i * Math.PI) / 2;
    tailRotor.add(tBlade);
  }
  g.add(tailRotor);

  // Belly Strobe Beacon & Searchlight
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
  const beacon = new THREE.Mesh(getCylGeo(0.18, 0.18, 0.2, 8), beaconMat);
  beacon.position.set(0, 0.48, 0.4);
  const searchBulb = new THREE.Mesh(getCylGeo(0.24, 0.18, 0.25, 8), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
  searchBulb.rotation.x = Math.PI * 0.35;
  searchBulb.position.set(0, 0.55, -3.5);
  g.add(beacon, searchBulb);

  g.userData.mainRotor = mainRotor;
  g.userData.tailRotor = tailRotor;
  g.userData.beaconMat = beaconMat;

  return g;
}


