import * as THREE from 'three';
import type { POIDef, WorldInteractableState } from '../shared/types.ts';
import {
  BRIDGE_CENTER,
  BRIDGE_NORTH,
  getTerrainHeight,
  MISSILE_SILO_POS,
  OIL_RIG_POS,
  POIS,
} from '../shared/world.ts';
import { ensureUv2, type MaterialBank } from './materials.ts';

export interface MonumentFloor {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yTop: number;
}

export interface MonumentObb {
  x: number;
  yMin: number;
  yMax: number;
  z: number;
  rotY: number;
  hx: number;
  hz: number;
}

export interface MonumentChunk {
  id: string;
  x: number;
  z: number;
  radius: number;
  alwaysShowDist?: number;
  group: THREE.Group;
  lod0Group?: THREE.Group;
  lod1Group?: THREE.Group;
  colliders: THREE.Box3[];
  obbs: MonumentObb[];
  floors: MonumentFloor[];
  lights: THREE.PointLight[];
  updateEffects?: (elapsed: number, oilRigAlarm: boolean) => void;
}

export interface DynamicInteractableVisual {
  id: string;
  kind: WorldInteractableState['kind'];
  group: THREE.Group;
  movingPart?: THREE.Object3D;
  ledMat?: THREE.MeshBasicMaterial;
  baseX: number;
  baseY: number;
  baseZ: number;
}

export interface MonumentWorld {
  root: THREE.Group;
  chunks: MonumentChunk[];
  colliders: THREE.Box3[];
  floors: MonumentFloor[];
  lights: THREE.PointLight[];
  interactableVisuals: Map<string, DynamicInteractableVisual>;
  updateVisibility: (px: number, pz: number, drawDist: number, frustum?: THREE.Frustum) => void;
  updateOilRigEffects: (elapsed: number, alarmActive: boolean) => void;
  syncInteractables: (list: WorldInteractableState[]) => void;
  getFloorHeightAt: (x: number, y: number, z: number) => number | null;
  collidesHorizontally: (x: number, y: number, z: number, r: number) => boolean;
  dispose: () => void;
}

const geoPool = new Map<string, THREE.BufferGeometry>();

function boxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `m_box:${w.toFixed(2)}:${h.toFixed(2)}:${d.toFixed(2)}`;
  let g = geoPool.get(key);
  if (!g) {
    g = ensureUv2(new THREE.BoxGeometry(w, h, d));
    geoPool.set(key, g);
  }
  return g;
}

function cylGeo(rt: number, rb: number, h: number, segs: number): THREE.BufferGeometry {
  const key = `m_cyl:${rt.toFixed(2)}:${rb.toFixed(2)}:${h.toFixed(2)}:${segs}`;
  let g = geoPool.get(key);
  if (!g) {
    g = ensureUv2(new THREE.CylinderGeometry(rt, rb, h, segs));
    geoPool.set(key, g);
  }
  return g;
}

function buildBridgeChunk(
  id: string,
  bx: number,
  bz: number,
  width: number,
  length: number,
  bank: MaterialBank,
): MonumentChunk {
  const group = new THREE.Group();
  const colliders: THREE.Box3[] = [];
  const floors: MonumentFloor[] = [];
  const lights: THREE.PointLight[] = [];

  const by = Math.max(2.6, getTerrainHeight(bx - length * 0.48, bz) + 0.35);

  const add = (m: THREE.Mesh, collider = true, floorY?: number) => {
    m.updateMatrixWorld(true);
    group.add(m);
    if (collider) {
      colliders.push(new THREE.Box3().setFromObject(m));
    }
    if (floorY !== undefined) {
      const box = new THREE.Box3().setFromObject(m);
      floors.push({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, yTop: floorY });
    }
  };

  const deck = new THREE.Mesh(boxGeo(length, 0.55, width), bank.concrete);
  deck.position.set(bx, by, bz);
  deck.castShadow = true;
  deck.receiveShadow = true;
  add(deck, true, by + 0.275);

  for (const sz of [-width * 0.48, width * 0.48]) {
    const rail = new THREE.Mesh(boxGeo(length, 1.0, 0.28), bank.rustMetal);
    rail.position.set(bx, by + 0.78, bz + sz);
    rail.castShadow = true;
    add(rail, true);

    const topChord = new THREE.Mesh(boxGeo(length - 8, 0.26, 0.26), bank.darkSteel);
    topChord.position.set(bx, by + 3.4, bz + sz);
    add(topChord, false);

    for (let tx = -20; tx <= 20; tx += 10) {
      const upright = new THREE.Mesh(boxGeo(0.24, 3.2, 0.24), bank.darkSteel);
      upright.position.set(bx + tx, by + 1.8, bz + sz);
      add(upright, false);
    }
  }

  for (const px of [-18, 0, 18]) {
    for (const pz of [-3.4, 3.4]) {
      const pillar = new THREE.Mesh(cylGeo(0.55, 0.7, 7.5, 10), bank.concrete);
      pillar.position.set(bx + px, by - 3.6, bz + pz);
      add(pillar, false);
    }
  }

  return { id, x: bx, z: bz, radius: length, group, colliders, obbs: [], floors, lights };
}

function buildPoiChunk(poi: POIDef, bank: MaterialBank): MonumentChunk {
  const group = new THREE.Group();
  const colliders: THREE.Box3[] = [];
  const obbs: MonumentObb[] = [];
  const floors: MonumentFloor[] = [];
  const lights: THREE.PointLight[] = [];
  let lod0Group: THREE.Group | undefined;
  let lod1Group: THREE.Group | undefined;
  let alwaysShowDist: number | undefined;
  let updateEffects: ((elapsed: number, oilRigAlarm: boolean) => void) | undefined;

  const py = poi.padHeight ?? getTerrainHeight(poi.x, poi.z);
  const px = poi.x;
  const pz = poi.z;

  const add = (m: THREE.Object3D, collider = true, floorTop?: number) => {
    m.updateMatrixWorld(true);
    (lod0Group || group).add(m);
    if (collider) {
      colliders.push(new THREE.Box3().setFromObject(m));
    }
    if (floorTop !== undefined) {
      const box = new THREE.Box3().setFromObject(m);
      floors.push({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, yTop: floorTop });
    }
  };

  const makePad = (w: number, d: number, ox = 0, oz = 0, oy = 0, mat: THREE.Material = bank.concrete) => {
    const pad = new THREE.Mesh(boxGeo(w, 0.4, d), mat);
    pad.position.set(px + ox, py + oy + 0.05, pz + oz);
    pad.receiveShadow = true;
    add(pad, true, py + oy + 0.25);
    return pad;
  };

  const addBox = (
    w: number,
    h: number,
    d: number,
    ox: number,
    oy: number,
    oz: number,
    mat: THREE.Material,
    opts?: { rotY?: number; collider?: boolean; floor?: boolean },
  ) => {
    const m = new THREE.Mesh(boxGeo(w, h, d), mat);
    m.position.set(px + ox, py + oy + h * 0.5, pz + oz);
    if (opts?.rotY) m.rotation.y = opts.rotY;
    m.castShadow = true;
    m.receiveShadow = true;
    const hasRot = Boolean(opts?.rotY && Math.abs(opts.rotY) > 1e-4);
    const wantsCollider = opts?.collider !== false;
    if (hasRot && wantsCollider) {
      obbs.push({
        x: px + ox,
        yMin: py + oy,
        yMax: py + oy + h,
        z: pz + oz,
        rotY: opts!.rotY!,
        hx: w * 0.5,
        hz: d * 0.5,
      });
    }
    add(m, wantsCollider && !hasRot, opts?.floor ? py + oy + h : undefined);
    return m;
  };

  const addLight = (ox: number, oy: number, oz: number, color: number, intensity = 3.0, dist = 36) => {
    const l = new THREE.PointLight(color, intensity, dist, 1.5);
    l.position.set(px + ox, py + oy, pz + oz);
    group.add(l);
    lights.push(l);
    return l;
  };

  switch (poi.type) {
    case 'outpost': {
      makePad(44, 44);
      const segments = 12;
      for (let i = 0; i < segments; i++) {
        if (i === 0 || i === 6) continue;
        const ang = (i / segments) * Math.PI * 2;
        addBox(14, 3.6, 0.5, Math.cos(ang) * 32, 0, Math.sin(ang) * 32, bank.tiers.wood, {
          rotY: -ang + Math.PI / 2,
        });
      }
      for (const [bx, bz] of [
        [-8, -4],
        [8, 5],
        [-10, 12],
      ]) {
        addBox(5.6, 2.9, 3.8, bx, 0.25, bz, bank.tiers.metal);
        addBox(6.2, 0.24, 4.4, bx, 3.15, bz, bank.rustMetal, { collider: false });
      }
      // Watchtower
      addBox(3.4, 7.5, 3.4, 18, 0.25, -16, bank.tiers.wood);
      addBox(4.8, 0.35, 4.8, 18, 7.75, -16, bank.walnutWood, { floor: true });
      addLight(0, 7, 0, 0xffcf88, 3.8, 44);
      break;
    }

    case 'bandit_camp': {
      makePad(38, 38, 0, 0, 0, bank.tiers.wood);
      for (const [cx, cz] of [
        [-12, -10],
        [10, -10],
        [0, 12],
      ]) {
        addBox(7.2, 3.2, 5.8, cx, 0.25, cz, bank.tiers.wood);
        addBox(7.8, 0.3, 6.4, cx, 3.45, cz, bank.rustMetal, { collider: false });
      }
      // Central watch barge/casino hut
      addBox(9.5, 4.0, 8.0, 0, 0.25, -1, bank.rustMetal);
      addBox(10.2, 0.35, 8.6, 0, 4.25, -1, bank.darkSteel, { collider: false });
      addLight(0, 5.5, 0, 0xffaa55, 3.4, 40);
      break;
    }

    case 'fishing_village': {
      makePad(26, 22, 0, 0, 0.2, bank.tiers.wood);
      addBox(6.0, 0.3, 18.0, 0, 0.3, 14, bank.walnutWood, { floor: true });
      for (const [fx, fz] of [
        [-9, -6],
        [9, -5],
      ]) {
        addBox(5.8, 2.8, 5.2, fx, 0.4, fz, bank.tiers.wood);
        addBox(6.4, 0.35, 5.8, fx, 3.2, fz, bank.crateWood, { collider: false });
      }
      addLight(0, 4.8, 10, 0xffdd99, 2.8, 32);
      break;
    }

    case 'supermarket': {
      makePad(28, 22);
      // Store hall with open front
      addBox(22, 4.6, 0.45, 0, 0.25, -8, bank.concrete);
      addBox(0.45, 4.6, 15, -11, 0.25, -0.5, bank.concrete);
      addBox(0.45, 4.6, 15, 11, 0.25, -0.5, bank.concrete);
      addBox(6, 4.6, 0.45, -8, 0.25, 7, bank.concrete);
      addBox(6, 4.6, 0.45, 8, 0.25, 7, bank.concrete);
      addBox(23.2, 0.45, 16.2, 0, 4.85, -0.5, bank.rustMetal, { floor: true });
      // Store shelves & green card rear room
      for (const sx of [-5.5, 0, 5.5]) {
        addBox(1.2, 1.8, 6.5, sx, 0.25, -1, bank.crateWood);
      }
      addBox(0.45, 4.4, 6.5, 5.2, 0.25, -4.5, bank.tiers.metal);
      addBox(14, 1.1, 0.35, 0, 5.4, 7.2, bank.hazardYellow, { collider: false });
      addLight(0, 4.2, 0, 0xdbeafe, 2.8, 32);
      break;
    }

    case 'mining_outpost': {
      makePad(30, 26);
      addBox(14, 5.5, 10, -5, 0.25, -4, bank.tiers.metal);
      addBox(14.8, 0.35, 10.8, -5, 5.75, -4, bank.rustMetal, { collider: false });
      // Ore crusher chute
      addBox(5, 6.5, 5, 11, 0.25, 3, bank.rustMetal);
      addBox(12, 0.8, 1.6, 4, 4.6, 3, bank.darkSteel, { rotY: 0.2, collider: false });
      addLight(6, 5.5, 4, 0xffaa44, 2.5, 28);
      break;
    }

    case 'junkyard': {
      makePad(46, 46);
      const mats = [bank.rustMetal, bank.barrelRed, bank.barrelBlue, bank.crateMilitary];
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const dist = 12 + (i % 3) * 5;
        addBox(5.8, 2.6, 2.5, Math.cos(ang) * dist, 0.25, Math.sin(ang) * dist, mats[i % mats.length], {
          rotY: ang * 0.7,
        });
      }
      // Scrap magnet crane
      addBox(2.2, 13, 2.2, 0, 0.25, 0, bank.hazardYellow);
      addBox(15, 1.2, 1.4, 6, 12.6, 0, bank.hazardYellow, { collider: false });
      break;
    }

    case 'satellite_dish': {
      makePad(38, 38);
      // Giant parabolic satellite tower
      addBox(7.5, 11, 7.5, 0, 0.25, -8, bank.concrete);
      const dish = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(8.5, 3.2, 22, 1, true)), bank.darkSteel);
      dish.position.set(px, py + 15.2, pz - 8);
      dish.rotation.x = Math.PI * 0.62;
      add(dish, false);
      const horn = new THREE.Mesh(cylGeo(0.22, 0.22, 5.2, 8), bank.rustMetal);
      horn.position.set(px, py + 15.6, pz - 5.5);
      horn.rotation.x = Math.PI * 0.62;
      add(horn, false);
      // Green-card research trailer
      addBox(8.5, 3.4, 6.2, 10, 0.25, 10, bank.crateMilitary);
      addLight(0, 17, -8, 0xff4433, 2.6, 34);
      break;
    }

    case 'sewer_branch': {
      makePad(40, 40);
      // Concrete retention walls & giant drainage pipes
      for (const [pxo, pzo] of [
        [-12, -10],
        [12, -10],
      ]) {
        const pipe = new THREE.Mesh(cylGeo(2.4, 2.4, 16, 14), bank.concrete);
        pipe.rotation.z = Math.PI * 0.5;
        pipe.position.set(px + pxo, py + 2.4, pz + pzo);
        add(pipe, true);
      }
      // Pump control house
      addBox(12, 4.4, 10, 0, 0.25, 10, bank.concrete);
      addBox(12.8, 0.4, 10.8, 0, 4.65, 10, bank.rustMetal, { floor: true });
      addLight(0, 4.2, 10, 0x4ade80, 2.6, 30);
      break;
    }

    case 'harbor': {
      makePad(54, 44);
      const cols = [bank.barrelRed, bank.barrelBlue, bank.crateMilitary, bank.hazardYellow];
      for (let i = 0; i < 6; i++) {
        addBox(6.6, 2.8, 2.6, -18 + (i % 3) * 12, 0.25, i >= 3 ? 8 : -10, cols[i % cols.length]);
      }
      // Harbor gantry crane
      for (const cx of [-4, 4]) {
        addBox(1.2, 15, 1.2, cx, 0.25, 0, bank.barrelRed);
      }
      addBox(18, 1.4, 9, 2, 14.8, 0, bank.hazardYellow, { collider: false });
      addBox(14, 5.2, 10, 18, 0.25, -4, bank.tiers.metal);
      addLight(0, 16, 0, 0xffcf88, 3.4, 42);
      break;
    }

    case 'lighthouse': {
      makePad(20, 20);
      const baseCyl = new THREE.Mesh(cylGeo(4.2, 5.0, 5.5, 14), bank.concrete);
      baseCyl.position.set(px, py + 2.75, pz);
      baseCyl.castShadow = true;
      add(baseCyl, true);
      const shaft = new THREE.Mesh(cylGeo(2.6, 3.8, 15, 14), bank.crateMedical);
      shaft.position.set(px, py + 12.5, pz);
      shaft.castShadow = true;
      add(shaft, true);
      const cap = new THREE.Mesh(cylGeo(3.2, 3.2, 2.6, 14), bank.barrelRed);
      cap.position.set(px, py + 21.0, pz);
      add(cap, false);
      addBox(6.8, 3.0, 5.4, 9, 0.25, 4, bank.tiers.wood);
      addLight(0, 22.5, 0, 0xfef08a, 4.5, 55);
      break;
    }

    case 'water_treatment': {
      makePad(58, 52);
      for (const tx of [-18, -4]) {
        const tank = new THREE.Mesh(cylGeo(6.0, 6.0, 4.5, 16), bank.concrete);
        tank.position.set(px + tx, py + 2.25, pz - 12);
        tank.castShadow = true;
        add(tank, true);
      }
      // Main pump hall & filtration towers
      addBox(20, 7.5, 14, 14, 0.25, 6, bank.concrete);
      addBox(20.8, 0.5, 14.8, 14, 7.75, 6, bank.rustMetal, { floor: true });
      addBox(10, 11, 8, -14, 0.25, 14, bank.tiers.metal);
      addLight(14, 6.8, 6, 0x60a5fa, 3.2, 36);
      break;
    }

    case 'power_plant': {
      makePad(60, 56);
      // Twin cooling towers
      for (const cx of [-18, 2]) {
        const tower = new THREE.Mesh(cylGeo(5.2, 8.2, 21, 18), bank.concrete);
        tower.position.set(px + cx, py + 10.5, pz - 14);
        tower.castShadow = true;
        add(tower, true);
      }
      // Turbine building
      addBox(24, 8.5, 14, 12, 0.25, 12, bank.tiers.metal);
      addBox(25, 0.5, 15, 12, 8.75, 12, bank.darkSteel, { floor: true });
      // Transformer racks
      for (const rx of [-18, -12, -6]) {
        addBox(3.0, 4.2, 3.0, rx, 0.25, 14, bank.rustMetal);
      }
      addLight(12, 7.5, 12, 0x38bdf8, 3.5, 40);
      break;
    }

    case 'train_yard': {
      makePad(64, 54);
      // Rail track lines
      for (const rz of [-12, 0, 12]) {
        addBox(56, 0.18, 0.25, 0, 0.25, rz - 0.8, bank.darkSteel, { collider: false });
        addBox(56, 0.18, 0.25, 0, 0.25, rz + 0.8, bank.darkSteel, { collider: false });
      }
      // Boxcars
      addBox(12, 3.6, 3.2, -14, 0.3, -12, bank.barrelRed);
      addBox(12, 3.6, 3.2, 10, 0.3, 0, bank.crateMilitary);
      addBox(12, 3.6, 3.2, -8, 0.3, 12, bank.barrelBlue);
      // Switching & blue card building
      addBox(14, 8.0, 12, 18, 0.25, -14, bank.concrete);
      addBox(14.8, 0.4, 12.8, 18, 8.25, -14, bank.rustMetal, { floor: true });
      addLight(18, 7.5, -14, 0xfbbf24, 3.0, 36);
      break;
    }

    case 'airfield': {
      // Asphalt runway + apron
      makePad(118, 22, 0, 18, 0, bank.darkSteel);
      makePad(88, 34, 0, -14, 0, bank.concrete);
      // 3 arched steel hangars
      for (const hx of [-26, 0, 26]) {
        addBox(0.6, 6.8, 18, hx - 7.5, 0.25, -14, bank.tiers.metal);
        addBox(0.6, 6.8, 18, hx + 7.5, 0.25, -14, bank.tiers.metal);
        addBox(15.6, 0.6, 18.4, hx, 7.05, -14, bank.rustMetal, { floor: true });
      }
      // Air traffic control tower
      addBox(7.5, 16, 7.5, -36, 0.25, 4, bank.concrete);
      addBox(10.0, 3.4, 10.0, -36, 16.25, 4, bank.darkSteel);
      addLight(-36, 18, 4, 0x38bdf8, 4.0, 48);
      break;
    }

    case 'excavator': {
      makePad(64, 58);
      // Giant Quarry Excavator Frame + Turret + Bucket Wheel Boom
      addBox(16, 10, 14, 0, 0.25, 0, bank.hazardYellow);
      addBox(18, 0.6, 16, 0, 10.25, 0, bank.darkSteel, { floor: true });
      addBox(2.4, 15, 2.4, -4, 10.5, 0, bank.rustMetal);
      // Angled Conveyor Boom
      const boom = new THREE.Mesh(boxGeo(30, 2.2, 3.2), bank.hazardYellow);
      boom.position.set(px + 13, py + 15.5, pz);
      boom.rotation.z = 0.28;
      add(boom, false);
      const wheel = new THREE.Mesh(cylGeo(6.5, 6.5, 1.8, 14), bank.darkSteel);
      wheel.rotation.x = Math.PI * 0.5;
      wheel.position.set(px + 27, py + 19.5, pz);
      add(wheel, false);
      addLight(0, 12, 0, 0xf59e0b, 3.5, 44);
      break;
    }

    case 'military_base': {
      makePad(62, 54);
      // Bunkers + Barracks + Radar
      addBox(16, 4.5, 12, -16, 0.25, -12, bank.concrete);
      addBox(16, 4.5, 12, 16, 0.25, -12, bank.crateMilitary);
      addBox(18, 5.2, 13, 0, 0.25, 14, bank.concrete);
      addBox(4.0, 12, 4.0, 0, 0.25, -20, bank.darkSteel);
      addLight(0, 13, -20, 0xef4444, 3.0, 40);
      break;
    }

    case 'arctic_research': {
      makePad(48, 44);
      // Elevated bright arctic research pods
      for (const [ax, az, mat] of [
        [-12, -8, bank.barrelRed],
        [12, -8, bank.crateMedical],
        [0, 10, bank.barrelBlue],
      ] as [number, number, THREE.Material][]) {
        addBox(11, 3.8, 8, ax, 1.4, az, mat);
        addBox(11.6, 0.35, 8.6, ax, 5.2, az, bank.darkSteel, { floor: true });
        for (const lx of [ax - 4.5, ax + 4.5]) {
          addBox(0.5, 1.4, 0.5, lx, 0.25, az, bank.darkSteel);
        }
      }
      addLight(0, 7, 0, 0x38bdf8, 3.6, 40);
      break;
    }

    case 'underground_bunker': {
      makePad(44, 40);
      // Heavy sloped concrete bunker shell + blast entrance
      addBox(24, 5.5, 22, 0, 0.25, -4, bank.concrete);
      addBox(25, 0.6, 23, 0, 5.75, -4, bank.darkSteel, { floor: true });
      addBox(6.5, 3.8, 9.0, 0, 0.25, 11, bank.rustMetal);
      // Ventilation stacks
      for (const vx of [-8, 8]) {
        const vent = new THREE.Mesh(cylGeo(1.1, 1.1, 4.8, 10), bank.rustMetal);
        vent.position.set(px + vx, py + 7.5, pz - 4);
        add(vent, false);
      }
      addLight(0, 5.2, 11, 0xef4444, 3.4, 36);
      break;
    }

    case 'launch_site': {
      makePad(94, 84);
      // Main Rocket Assembly Factory
      addBox(30, 15, 20, -22, 0.25, -14, bank.concrete);
      addBox(31, 0.6, 21, -22, 15.25, -14, bank.rustMetal, { floor: true });
      // Giant Red Rocket Launch Tower + Rocket Body
      addBox(8.5, 34, 8.5, 24, 0.25, -10, bank.barrelRed);
      const rocket = new THREE.Mesh(cylGeo(2.8, 3.4, 28, 14), bank.crateMedical);
      rocket.position.set(px + 14, py + 14.2, pz - 10);
      rocket.castShadow = true;
      add(rocket, true);
      const nose = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(2.8, 6.5, 14)), bank.barrelRed);
      nose.position.set(px + 14, py + 31.4, pz - 10);
      add(nose, false);
      // Auxiliary Red-Card Office
      addBox(14, 5.5, 12, 0, 0.25, 22, bank.crateMilitary);
      addLight(24, 34, -10, 0xef4444, 4.5, 58);
      break;
    }

    case 'missile_silo': {
      // Multi-level Missile Silo (Surface Pad y=16, Mid Gallery y=2, Vault Floor y=-14)
      const surfaceY = MISSILE_SILO_POS.padHeight;
      const midY = MISSILE_SILO_POS.midHeight;
      const vaultY = MISSILE_SILO_POS.vaultHeight;

      const addAbs = (
        w: number,
        h: number,
        d: number,
        ax: number,
        ayBottom: number,
        az: number,
        mat: THREE.Material,
        withFloor = false,
      ) => {
        const m = new THREE.Mesh(boxGeo(w, h, d), mat);
        m.position.set(ax, ayBottom + h * 0.5, az);
        m.castShadow = true;
        m.receiveShadow = true;
        add(m, true, withFloor ? ayBottom + h : undefined);
      };

      // 1. Surface Bunker Collar & Perimeter around central 28x28m shaft pit (keeping center +-3.1m clear for elevator)
      addAbs(40, 0.6, 12, px, surfaceY - 0.5, pz - 19, bank.concrete, true);
      addAbs(40, 0.6, 12, px, surfaceY - 0.5, pz + 19, bank.concrete, true);
      addAbs(12, 0.6, 26, px - 19, surfaceY - 0.5, pz, bank.concrete, true);
      addAbs(12, 0.6, 26, px + 19, surfaceY - 0.5, pz, bank.concrete, true);
      // Surface Bridge leading right onto Elevator Platform (x: -13..-2.8, z: -2.8..2.8)
      addAbs(10.4, 0.5, 5.6, px - 8.1, surfaceY - 0.45, pz, bank.darkSteel, true);
      // Guard Tower & Perimeter Concrete Bunker Walls
      addAbs(8, 3.6, 8, px + 18, surfaceY + 0.1, pz - 18, bank.crateMilitary);
      addAbs(1.2, 2.2, 34, px + 26, surfaceY + 0.1, pz, bank.concrete);
      addAbs(34, 2.2, 1.2, px, surfaceY + 0.1, pz - 26, bank.concrete);

      // 2. Central Shaft Retaining Liner Cylinder (4 walls framing open shaft 28x28, height 31m from -14.5 to +16.5)
      addAbs(30, 31, 1.2, px, vaultY - 0.5, pz - 14.2, bank.concrete);
      addAbs(30, 31, 1.2, px, vaultY - 0.5, pz + 14.2, bank.concrete);
      addAbs(1.2, 31, 28, px + 14.2, vaultY - 0.5, pz, bank.concrete);
      // West wall leaves lower tunnel opening at z in [-3..3]
      addAbs(1.2, 31, 11, px - 14.2, vaultY - 0.5, pz - 8.5, bank.concrete);
      addAbs(1.2, 31, 11, px - 14.2, vaultY - 0.5, pz + 8.5, bank.concrete);
      addAbs(1.2, 24, 6.2, px - 14.2, vaultY + 6.5, pz, bank.concrete);

      // 3. Elevator Guide Tower Posts (framing 5.2m x 5.2m central shaft)
      for (const ex of [-2.8, 2.8]) {
        for (const ez of [-2.8, 2.8]) {
          addAbs(0.45, 34.5, 0.45, px + ex, vaultY, pz + ez, bank.hazardYellow);
        }
      }

      // 4. Mid Gallery Deck at y = 2.0 (4 slabs leaving central 6m x 6m elevator hole completely open!)
      addAbs(27, 0.5, 10.5, px, midY - 0.5, pz - 8.5, bank.darkSteel, true);
      addAbs(27, 0.5, 10.5, px, midY - 0.5, pz + 8.5, bank.darkSteel, true);
      addAbs(10.5, 0.5, 7.0, px - 8.5, midY - 0.5, pz, bank.darkSteel, true);
      addAbs(10.5, 0.5, 7.0, px + 8.5, midY - 0.5, pz, bank.darkSteel, true);

      // Walkable catwalk stairs along north interior wall (surface y=16 -> mid y=2 -> vault y=-14)
      for (let s = 0; s < 14; s++) {
        const sy = surfaceY - 1.0 - s * 1.0;
        addAbs(1.6, 0.4, 2.6, px - 10 + s * 1.4, sy - 0.4, pz - 11.8, bank.rustMetal, true);
      }
      for (let s = 0; s < 16; s++) {
        const sy = midY - 1.0 - s * 1.0;
        addAbs(1.6, 0.4, 2.6, px + 10 - s * 1.35, sy - 0.4, pz + 11.8, bank.rustMetal, true);
      }

      // 5. Vault Level Floor at y = -14.0 (solid concrete floor across entire shaft)
      addAbs(30, 0.8, 30, px, vaultY - 0.8, pz, bank.concrete, true);

      // Ballistic Missile Body mounted in southern side-alcove of shaft
      const missileBody = new THREE.Mesh(cylGeo(1.75, 1.95, 22, 16), bank.crateMilitary);
      missileBody.position.set(px + 6.5, vaultY + 11.5, pz + 8.5);
      add(missileBody, true);
      const warhead = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(1.75, 4.4, 16)), bank.barrelRed);
      warhead.position.set(px + 6.5, vaultY + 24.5, pz + 8.5);
      add(warhead, false);

      // 6. Red Keycard Vault Room at Vault Level (East Alcove x: +6.5..+14, z: -5..+5, y = -14)
      addAbs(8.0, 0.5, 11.0, px + 10.2, vaultY + 4.2, pz, bank.tiers.armored); // Ceiling
      addAbs(8.0, 4.2, 0.6, px + 10.2, vaultY, pz - 5.2, bank.tiers.armored); // North Wall
      addAbs(8.0, 4.2, 0.6, px + 10.2, vaultY, pz + 5.2, bank.tiers.armored); // South Wall
      // West wall of Vault with doorway gap in center (z: -1.3..+1.3) for silo_red_door
      addAbs(0.6, 4.2, 3.8, px + 6.4, vaultY, pz - 3.3, bank.tiers.armored);
      addAbs(0.6, 4.2, 3.8, px + 6.4, vaultY, pz + 3.3, bank.tiers.armored);
      addAbs(0.6, 1.3, 3.0, px + 6.4, vaultY + 2.9, pz, bank.tiers.armored);

      // 7. One-Way Exit Stairwell & Armored Exit Vestibule on West Surface (x = px - 20..px - 14, z = pz - 3..pz + 3)
      // Sloped concrete ramp climbing from vault (-14) up to surface exit bunker (y=16)
      for (let s = 0; s < 30; s++) {
        const sy = vaultY + s * 1.0;
        addAbs(1.4, 0.5, 4.2, px - 14.5 - s * 0.25, sy - 0.3, pz, bank.concrete, true);
      }
      // Surface Exit Vestibule Walls around exit door (silo_exit_door at px - 23.5, y = 16, pz)
      addAbs(8.5, 4.0, 0.6, px - 19.5, surfaceY, pz - 3.0, bank.tiers.armored);
      addAbs(8.5, 4.0, 0.6, px - 19.5, surfaceY, pz + 3.0, bank.tiers.armored);
      addAbs(8.5, 0.6, 6.6, px - 19.5, surfaceY + 3.8, pz, bank.tiers.armored);
      addAbs(0.6, 4.0, 2.0, px - 23.5, surfaceY, pz - 2.2, bank.tiers.armored);
      addAbs(0.6, 4.0, 2.0, px - 23.5, surfaceY, pz + 2.2, bank.tiers.armored);

      // Silo Shaft Lighting (surface + mid + vault red alert lights)
      const lTop = new THREE.PointLight(0xffcf88, 3.8, 36, 1.4);
      lTop.position.set(px, surfaceY + 4, pz);
      group.add(lTop);
      lights.push(lTop);

      const lMid = new THREE.PointLight(0xf59e0b, 3.6, 32, 1.4);
      lMid.position.set(px - 6, midY + 4, pz);
      group.add(lMid);
      lights.push(lMid);

      const lVault = new THREE.PointLight(0xef4444, 4.2, 34, 1.4);
      lVault.position.set(px + 2, vaultY + 4.5, pz);
      group.add(lVault);
      lights.push(lVault);
      break;
    }

    case 'oil_rig': {
      lod0Group = new THREE.Group();
      lod1Group = new THREE.Group();
      lod1Group.visible = false;
      group.add(lod0Group, lod1Group);
      alwaysShowDist = 1950;

      const dockY = OIL_RIG_POS.dockY;
      const d1Y = OIL_RIG_POS.deck1Y;
      const d2Y = OIL_RIG_POS.deck2Y;
      const d3Y = OIL_RIG_POS.deck3Y;
      const heliY = OIL_RIG_POS.heliY;
      const hPadX = OIL_RIG_POS.heliPadX;
      const hPadZ = OIL_RIG_POS.heliPadZ;

      const rustOrangeMat = bank.barrelRed;
      const rigSteelMat = bank.darkSteel;
      const floorGrateMat = bank.rustMetal;
      const tealContMat = bank.scientistSuit;
      const whiteTankMat = bank.crateMedical;
      const pipeYellowMat = bank.hazardYellow;

      const addDeckRect = (
        xMin: number,
        xMax: number,
        zMin: number,
        zMax: number,
        topY: number,
        thickness = 0.45,
        mat: THREE.Material = rigSteelMat,
      ) => {
        const w = xMax - xMin;
        const d = zMax - zMin;
        const m = new THREE.Mesh(boxGeo(w, thickness, d), mat);
        m.position.set((xMin + xMax) * 0.5, topY - thickness * 0.5, (zMin + zMax) * 0.5);
        m.castShadow = true;
        m.receiveShadow = true;
        add(m, true, topY);
      };

      const addRigWall = (
        x1: number,
        z1: number,
        x2: number,
        z2: number,
        baseY: number,
        h = 3.4,
        mat: THREE.Material = floorGrateMat,
        thickness = 0.35,
      ) => {
        const dx = Math.abs(x2 - x1);
        const dz = Math.abs(z2 - z1);
        const w = Math.max(thickness, dx);
        const d = Math.max(thickness, dz);
        const m = new THREE.Mesh(boxGeo(w, h, d), mat);
        m.position.set((x1 + x2) * 0.5, baseY + h * 0.5, (z1 + z2) * 0.5);
        m.castShadow = true;
        m.receiveShadow = true;
        add(m, true);
      };

      const addStairs = (
        xStart: number,
        zStart: number,
        yStart: number,
        xEnd: number,
        zEnd: number,
        yEnd: number,
        width: number,
        steps: number,
      ) => {
        const dx = xEnd - xStart;
        const dz = zEnd - zStart;
        const dy = yEnd - yStart;
        const horizLen = Math.hypot(dx, dz) || 1;
        const alongX = Math.abs(dx) >= Math.abs(dz);
        const treadRun = (horizLen / steps) * 1.15;
        for (let s = 1; s <= steps; s++) {
          const t = s / steps;
          const sx = xStart + dx * t;
          const sz = zStart + dz * t;
          const sy = yStart + dy * t;
          const treadW = alongX ? Math.max(0.75, treadRun) : width;
          const treadD = alongX ? width : Math.max(0.75, treadRun);
          const stepMesh = new THREE.Mesh(boxGeo(treadW, 0.22, treadD), floorGrateMat);
          stepMesh.position.set(sx, sy - 0.11, sz);
          stepMesh.castShadow = true;
          stepMesh.receiveShadow = true;
          add(stepMesh, false, sy);
        }
        // Decorative inclined stringer beams along both edges
        const stringerLen = Math.hypot(horizLen, dy);
        const pitchAng = Math.atan2(dy, horizLen);
        const yawAng = Math.atan2(dx, dz);
        for (const side of [-width * 0.48, width * 0.48]) {
          const perpX = Math.cos(yawAng) * side;
          const perpZ = -Math.sin(yawAng) * side;
          const rail = new THREE.Mesh(boxGeo(0.14, 0.28, stringerLen), rustOrangeMat);
          rail.position.set((xStart + xEnd) * 0.5 + perpX, (yStart + yEnd) * 0.5 + 0.35, (zStart + zEnd) * 0.5 + perpZ);
          rail.rotation.order = 'YXZ';
          rail.rotation.y = yawAng;
          rail.rotation.x = -pitchAng;
          add(rail, false);
        }
      };

      const addGuardRail = (x1: number, z1: number, x2: number, z2: number, baseY: number) => {
        const dx = Math.abs(x2 - x1);
        const dz = Math.abs(z2 - z1);
        const w = Math.max(0.18, dx);
        const d = Math.max(0.18, dz);
        const rail = new THREE.Mesh(boxGeo(w, 1.0, d), rustOrangeMat);
        rail.position.set((x1 + x2) * 0.5, baseY + 0.5, (z1 + z2) * 0.5);
        add(rail, true);
      };

      // 1. 4 Giant Submerged Steel Legs (-15..17.5) & Cross-Braces
      for (const lx of [-15.5, 15.5]) {
        for (const lz of [-15.5, 15.5]) {
          const leg = new THREE.Mesh(cylGeo(1.55, 1.78, 32.5, 14), rustOrangeMat);
          leg.position.set(px + lx, 1.25, pz + lz);
          leg.castShadow = true;
          add(leg, true);
          const collar = new THREE.Mesh(cylGeo(1.9, 1.9, 1.6, 12), pipeYellowMat);
          collar.position.set(px + lx, 0.8, pz + lz);
          add(collar, false);
        }
      }
      // Horizontal subsea/low-level steel tie beams connecting the 4 legs
      for (const braceY of [0.9, 4.4]) {
        for (const bz of [-15.5, 15.5]) {
          const beamX = new THREE.Mesh(boxGeo(31, 0.65, 0.65), rustOrangeMat);
          beamX.position.set(px, braceY, pz + bz);
          add(beamX, false);
        }
        for (const bx of [-15.5, 15.5]) {
          const beamZ = new THREE.Mesh(boxGeo(0.65, 0.65, 31), rustOrangeMat);
          beamZ.position.set(px + bx, braceY, pz);
          add(beamZ, false);
        }
      }

      // 2. Boat Dock Pier (West side y=2.2) + Water Boarding Ramp + Stealth East Flank Pier
      addDeckRect(px - 28, px - 14, pz - 11, pz + 11, dockY, 0.45, bank.concrete);
      // Low water-level boarding steps on west edge so swimmers climb cleanly onto dock
      addStairs(px - 29.8, pz, 0.15, px - 27.2, pz, dockY, 3.6, 7);
      // Mooring bollards on boat pier
      for (const bz of [-9, -3, 3, 9]) {
        const bollard = new THREE.Mesh(cylGeo(0.22, 0.26, 0.75, 8), pipeYellowMat);
        bollard.position.set(px - 27.3, dockY + 0.35, pz + bz);
        add(bollard, false);
      }
      // Stealth SE low boarding pier (for sneaking past pier guards)
      addDeckRect(px + 18.2, px + 23.2, pz + 7.5, pz + 16, dockY, 0.4, floorGrateMat);
      addStairs(px + 20.8, pz + 17.5, 0.15, px + 20.8, pz + 15.2, dockY, 2.8, 7);
      // Stealth outer East Flank Staircase Dock -> Deck 1 -> Deck 2
      addStairs(px + 20.8, pz + 7.5, dockY, px + 20.8, pz - 4.5, d1Y, 2.4, 15);
      addDeckRect(px + 19.2, px + 22.4, pz - 7.5, pz - 4.2, d1Y, 0.3, floorGrateMat);
      addStairs(px + 20.8, pz - 7.2, d1Y, px + 20.8, pz - 17.0, d2Y, 2.4, 16);
      addDeckRect(px + 18.0, px + 22.4, pz - 19.2, pz - 16.5, d2Y, 0.3, floorGrateMat);

      // Main Dock -> Deck 1 Wide Staircase (South-West edge)
      addStairs(px - 23.5, pz + 10.2, dockY, px - 16.0, pz + 10.2, d1Y, 3.0, 15);

      // 3. DECK 1 (y = 6.6) — Open around NW D1->D2 stair well (px-19..px-9.5, pz-19..pz-13.5)
      addDeckRect(px - 19, px + 19, pz - 13.5, pz + 19, d1Y, 0.45, floorGrateMat);
      addDeckRect(px - 9.5, px + 19, pz - 19, pz - 13.5, d1Y, 0.45, floorGrateMat);
      // Guardrails on Deck 1
      addGuardRail(px - 19, pz + 18.8, px + 19, pz + 18.8, d1Y);
      addGuardRail(px - 9.5, pz - 18.8, px + 19, pz - 18.8, d1Y);
      addGuardRail(px - 18.8, pz - 13.5, px - 18.8, pz + 8.2, d1Y);
      addGuardRail(px + 18.8, pz - 19, px + 18.8, pz + 19, d1Y);

      // Deck 1 Shipping Container & Diesel Generator props
      const d1Cont = new THREE.Mesh(boxGeo(6.4, 2.9, 2.8), tealContMat);
      d1Cont.position.set(px - 13, d1Y + 1.45, pz + 4);
      d1Cont.castShadow = true;
      add(d1Cont, true);
      const d1Gen = new THREE.Mesh(boxGeo(4.4, 2.2, 2.4), pipeYellowMat);
      d1Gen.position.set(px - 2, d1Y + 1.1, pz + 12);
      d1Gen.castShadow = true;
      add(d1Gen, true);

      // Electrical Fuse Switch Room (SE Deck 1, houses oil_rig_fuse_switch at px+10, pz+12)
      addRigWall(px + 7.5, pz + 7.5, px + 7.5, pz + 15.8, d1Y, 3.4, rigSteelMat);
      addRigWall(px + 15.8, pz + 7.5, px + 15.8, pz + 15.8, d1Y, 3.4, rigSteelMat);
      addRigWall(px + 7.5, pz + 15.8, px + 15.8, pz + 15.8, d1Y, 3.4, rigSteelMat);
      // North wall of Fuse Room with open doorway centered around x = px + 11.5
      addRigWall(px + 7.5, pz + 7.5, px + 10.0, pz + 7.5, d1Y, 3.4, rigSteelMat);
      addRigWall(px + 13.0, pz + 7.5, px + 15.8, pz + 7.5, d1Y, 3.4, rigSteelMat);

      // Main Deck 1 -> Deck 2 Staircase (NW side)
      addStairs(px - 18.2, pz - 16.2, d1Y, px - 10.0, pz - 16.2, d2Y, 3.2, 16);

      // 4. DECK 2 (y = 11.4) — Cutouts for NW D1->D2 stairs & SE D2->D3 stairs (px+9..px+19, pz+13.8..pz+19)
      addDeckRect(px - 19, px + 19, pz - 13.5, pz + 13.8, d2Y, 0.45, rigSteelMat);
      addDeckRect(px - 9.8, px + 19, pz - 19, pz - 13.5, d2Y, 0.45, rigSteelMat);
      addDeckRect(px - 19, px + 9.2, pz + 13.8, pz + 19, d2Y, 0.45, rigSteelMat);
      // Guardrails Deck 2
      addGuardRail(px - 19, pz + 18.8, px + 9.2, pz + 18.8, d2Y);
      addGuardRail(px - 9.8, pz - 18.8, px + 19, pz - 18.8, d2Y);
      addGuardRail(px - 18.8, pz - 13.5, px - 18.8, pz + 18.8, d2Y);

      // Green Keycard Lab Room (West-North: x px-16..px-7.5, z pz-10..pz-2, door at px-7.5, pz-6)
      addRigWall(px - 16, pz - 10, px - 7.5, pz - 10, d2Y, 3.5, tealContMat);
      addRigWall(px - 16, pz - 2, px - 7.5, pz - 2, d2Y, 3.5, tealContMat);
      addRigWall(px - 16, pz - 10, px - 16, pz - 2, d2Y, 3.5, tealContMat);
      // East doorway wall at x = px - 7.5 leaving z gap (pz-7.45 .. pz-4.55) for door_oil_rig_green
      addRigWall(px - 7.5, pz - 10, px - 7.5, pz - 7.45, d2Y, 3.5, tealContMat);
      addRigWall(px - 7.5, pz - 4.55, px - 7.5, pz - 2, d2Y, 3.5, tealContMat);
      addDeckRect(px - 16.2, px - 7.3, pz - 10.2, pz - 1.8, d2Y + 3.6, 0.25, rigSteelMat);

      // Blue Keycard Security Room (East-North: x px+7.5..px+16, z pz-10..pz-2, door at px+7.5, pz-6)
      addRigWall(px + 7.5, pz - 10, px + 16, pz - 10, d2Y, 3.5, rustOrangeMat);
      addRigWall(px + 7.5, pz - 2, px + 16, pz - 2, d2Y, 3.5, rustOrangeMat);
      addRigWall(px + 16, pz - 10, px + 16, pz - 2, d2Y, 3.5, rustOrangeMat);
      // West doorway wall at x = px + 7.5 leaving z gap (pz-7.45 .. pz-4.55) for door_oil_rig_blue
      addRigWall(px + 7.5, pz - 10, px + 7.5, pz - 7.45, d2Y, 3.5, rustOrangeMat);
      addRigWall(px + 7.5, pz - 4.55, px + 7.5, pz - 2, d2Y, 3.5, rustOrangeMat);
      addDeckRect(px + 7.3, px + 16.2, pz - 10.2, pz - 1.8, d2Y + 3.6, 0.25, rigSteelMat);

      // Deck 2 Industrial Tank & Container props
      const d2Cont = new THREE.Mesh(boxGeo(5.8, 2.8, 2.7), rustOrangeMat);
      d2Cont.position.set(px - 2, d2Y + 1.4, pz + 7);
      d2Cont.castShadow = true;
      add(d2Cont, true);
      const d2Tank = new THREE.Mesh(cylGeo(1.35, 1.35, 5.2, 12), whiteTankMat);
      d2Tank.rotation.z = Math.PI * 0.5;
      d2Tank.position.set(px + 10, d2Y + 1.4, pz + 7.5);
      d2Tank.castShadow = true;
      add(d2Tank, true);

      // Deck 2 -> Deck 3 Staircase (SE side)
      addStairs(px + 9.6, pz + 16.2, d2Y, px + 17.6, pz + 16.2, d3Y, 3.2, 17);

      // 5. DECK 3 (y = 16.4) — Top Command, Heavy Crate Yard, Vault, Tanks, Derricks, Crane & Flare Boom
      addDeckRect(px - 18, px + 18, pz - 18, pz + 13.8, d3Y, 0.45, floorGrateMat);
      addDeckRect(px - 18, px + 9.2, pz + 13.8, pz + 18, d3Y, 0.45, floorGrateMat);
      // Deck 3 safety rails
      addGuardRail(px - 18, pz - 17.8, px + 18, pz - 17.8, d3Y);
      addGuardRail(px - 18, pz + 17.8, px + 9.2, pz + 17.8, d3Y);
      addGuardRail(px - 17.8, pz - 18, px - 17.8, pz + 18, d3Y);
      addGuardRail(px + 17.8, pz - 18, px + 17.8, pz + 13.8, d3Y);

      // Red Keycard Vault Room (SE Deck 3: x px+5.5..px+15, z pz+4..pz+13, door at px+5.5, pz+8)
      addRigWall(px + 5.5, pz + 4, px + 15, pz + 4, d3Y, 3.6, bank.tiers.armored);
      addRigWall(px + 5.5, pz + 13, px + 15, pz + 13, d3Y, 3.6, bank.tiers.armored);
      addRigWall(px + 15, pz + 4, px + 15, pz + 13, d3Y, 3.6, bank.tiers.armored);
      addRigWall(px + 5.5, pz + 4, px + 5.5, pz + 6.55, d3Y, 3.6, bank.tiers.armored);
      addRigWall(px + 5.5, pz + 9.45, px + 5.5, pz + 13, d3Y, 3.6, bank.tiers.armored);
      addDeckRect(px + 5.3, px + 15.2, pz + 3.8, pz + 13.2, d3Y + 3.7, 0.3, bank.tiers.armored);

      // Control Cabin (NW Deck 3 near poi_v2_oilrig_d3_ctrl_0 at px-11, pz-9)
      addRigWall(px - 15.5, pz - 13, px - 6.5, pz - 13, d3Y, 3.4, pipeYellowMat);
      addRigWall(px - 15.5, pz - 13, px - 15.5, pz - 5.5, d3Y, 3.4, pipeYellowMat);
      addDeckRect(px - 15.7, px - 6.3, pz - 13.2, pz - 5.3, d3Y + 3.5, 0.25, rigSteelMat);
      const ctrlDesk = new THREE.Mesh(boxGeo(3.6, 1.0, 1.1), rigSteelMat);
      ctrlDesk.position.set(px - 11.5, d3Y + 0.5, pz - 11.4);
      add(ctrlDesk, true);

      // Twin Red Spherical/Cylindrical Chemical Tanks + White Tank & Yellow Overhead Piping on Deck 3
      for (const tx of [px - 12.5, px - 6.5]) {
        const tank = new THREE.Mesh(cylGeo(2.3, 2.3, 3.4, 16), rustOrangeMat);
        tank.position.set(tx, d3Y + 1.7, pz + 11.5);
        tank.castShadow = true;
        add(tank, true);
        const cap = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(2.3, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5)), rustOrangeMat);
        cap.position.set(tx, d3Y + 3.4, pz + 11.5);
        add(cap, false);
      }
      const whiteHorizTank = new THREE.Mesh(cylGeo(1.5, 1.5, 5.4, 14), whiteTankMat);
      whiteHorizTank.rotation.z = Math.PI * 0.5;
      whiteHorizTank.position.set(px - 0.5, d3Y + 1.65, pz + 12.2);
      whiteHorizTank.castShadow = true;
      add(whiteHorizTank, true);
      const pipeRun = new THREE.Mesh(cylGeo(0.28, 0.28, 16, 8), pipeYellowMat);
      pipeRun.rotation.z = Math.PI * 0.5;
      pipeRun.position.set(px - 5.5, d3Y + 3.8, pz + 11.5);
      add(pipeRun, false);

      // Heavy Crate Cargo Yard Containers (Deck 3)
      const d3CargoA = new THREE.Mesh(boxGeo(2.6, 2.6, 5.2), rustOrangeMat);
      d3CargoA.position.set(px - 3.5, d3Y + 1.3, pz - 9.5);
      d3CargoA.castShadow = true;
      const d3CargoB = new THREE.Mesh(boxGeo(4.8, 2.6, 2.5), bank.crateMilitary);
      d3CargoB.position.set(px + 2.5, d3Y + 1.3, pz - 6.5);
      d3CargoB.castShadow = true;
      add(d3CargoA, true);
      add(d3CargoB, true);

      // 6. Twin Drilling Derricks with Exhaust Stacks & Rising Smoke (NE Deck 3)
      const smokePuffs: { mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number; speed: number }[] = [];
      const smokeMat = new THREE.MeshBasicMaterial({ color: 0x1f2429, transparent: true, opacity: 0.45, depthWrite: false });
      for (const [dx, dz] of [
        [px + 10.5, pz - 11.5],
        [px + 10.5, pz - 4.0],
      ]) {
        const base = new THREE.Mesh(boxGeo(4.4, 5.6, 4.4), whiteTankMat);
        base.position.set(dx, d3Y + 2.8, dz);
        base.castShadow = true;
        add(base, true);
        // Steel derrick lattice tower up to d3Y + 19
        for (const cx of [-1.7, 1.7]) {
          for (const cz of [-1.7, 1.7]) {
            const leg = new THREE.Mesh(boxGeo(0.24, 15.5, 0.24), rustOrangeMat);
            leg.position.set(dx + cx, d3Y + 13.0, dz + cz);
            add(leg, false);
          }
        }
        const crown = new THREE.Mesh(boxGeo(3.8, 0.8, 3.8), rigSteelMat);
        crown.position.set(dx, d3Y + 20.6, dz);
        const exhaustPipe = new THREE.Mesh(cylGeo(0.45, 0.55, 4.0, 10), floorGrateMat);
        exhaustPipe.position.set(dx, d3Y + 22.4, dz);
        add(crown, false);
        add(exhaustPipe, false);

        for (let k = 0; k < 5; k++) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(0.95 + k * 0.25, 8, 6), smokeMat);
          puff.position.set(dx, d3Y + 24.8 + k * 2.2, dz);
          add(puff, false);
          smokePuffs.push({ mesh: puff, baseX: dx, baseY: d3Y + 24.5, baseZ: dz, phase: k * 0.22, speed: 0.35 });
        }
      }

      // 7. Red Lattice Offshore Crane (East Deck 3 overhanging ocean)
      const craneBase = new THREE.Mesh(cylGeo(1.75, 2.0, 3.2, 12), pipeYellowMat);
      craneBase.position.set(px + 16.0, d3Y + 1.6, pz - 9.0);
      craneBase.castShadow = true;
      const craneCab = new THREE.Mesh(boxGeo(3.8, 2.8, 3.2), rustOrangeMat);
      craneCab.position.set(px + 16.5, d3Y + 4.2, pz - 9.0);
      craneCab.castShadow = true;
      const craneBoom = new THREE.Mesh(boxGeo(18.5, 1.15, 1.25), rustOrangeMat);
      craneBoom.position.set(px + 25.0, d3Y + 9.0, pz - 9.0);
      craneBoom.rotation.z = 0.48;
      craneBoom.castShadow = true;
      const craneCable = new THREE.Mesh(cylGeo(0.06, 0.06, 15.5, 6), rigSteelMat);
      craneCable.position.set(px + 33.2, d3Y + 5.6, pz - 9.0);
      const craneHook = new THREE.Mesh(boxGeo(0.75, 0.9, 0.75), pipeYellowMat);
      craneHook.position.set(px + 33.2, d3Y - 2.2, pz - 9.0);
      add(craneBase, true);
      add(craneCab, true);
      add(craneBoom, false);
      add(craneCable, false);
      add(craneHook, false);

      // 8. Angled Flare Boom & Animated Burning Flame (West-Southwest overhang)
      const boomLen = 40;
      const boomPivotX = px - 18;
      const boomPivotY = d3Y + 0.8;
      const boomPivotZ = pz + 3.5;
      const boomEndX = boomPivotX - 36;
      const boomEndY = boomPivotY + 15.5;
      const boomEndZ = boomPivotZ + 6;
      const boomArm = new THREE.Mesh(boxGeo(boomLen, 1.1, 1.35), rustOrangeMat);
      boomArm.position.set((boomPivotX + boomEndX) * 0.5, (boomPivotY + boomEndY) * 0.5, (boomPivotZ + boomEndZ) * 0.5);
      boomArm.rotation.order = 'YXZ';
      boomArm.rotation.y = -Math.atan2(boomEndZ - boomPivotZ, -(boomEndX - boomPivotX));
      boomArm.rotation.z = -Math.atan2(boomEndY - boomPivotY, Math.hypot(boomEndX - boomPivotX, boomEndZ - boomPivotZ));
      boomArm.castShadow = true;
      const flareStack = new THREE.Mesh(cylGeo(0.45, 0.65, 5.2, 10), rigSteelMat);
      flareStack.position.set(boomEndX, boomEndY + 2.5, boomEndZ);
      add(boomArm, false);
      add(flareStack, false);

      const flameOuterMat = new THREE.MeshBasicMaterial({ color: 0xff5a1f, transparent: true, opacity: 0.9 });
      const flameInnerMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
      const flameOuter = new THREE.Mesh(new THREE.ConeGeometry(1.65, 6.2, 8), flameOuterMat);
      flameOuter.position.set(boomEndX, boomEndY + 7.6, boomEndZ);
      const flameInner = new THREE.Mesh(new THREE.ConeGeometry(0.85, 3.8, 7), flameInnerMat);
      flameInner.position.set(boomEndX, boomEndY + 6.8, boomEndZ);
      add(flameOuter, false);
      add(flameInner, false);

      const flareLight = new THREE.PointLight(0xff7b29, 5.5, 65, 1.3);
      flareLight.position.set(boomEndX, boomEndY + 8.5, boomEndZ);
      group.add(flareLight);
      lights.push(flareLight);

      // 9. Helipad (y = 21.6, centered at heliPadX, heliPadZ = px-16, pz-16) + Stairs from Deck 3 -> Helipad
      addStairs(px - 6.0, pz - 4.8, d3Y, px - 13.5, pz - 4.8, heliY, 3.0, 18);
      // Support struts holding Helipad above Deck 3 & ocean
      for (const sx of [-7, 7]) {
        for (const sz of [-7, 7]) {
          const strut = new THREE.Mesh(cylGeo(0.42, 0.48, heliY - d3Y, 8), rustOrangeMat);
          strut.position.set(hPadX + sx, (d3Y + heliY) * 0.5, hPadZ + sz);
          add(strut, false);
        }
      }
      addDeckRect(hPadX - 9, hPadX + 9, hPadZ - 9, hPadZ + 9, heliY, 0.45, bank.concrete);
      // Yellow "H" marking & Border Bars on Helipad surface
      const hBarL = new THREE.Mesh(boxGeo(1.1, 0.04, 7.6), pipeYellowMat);
      hBarL.position.set(hPadX - 2.2, heliY + 0.025, hPadZ);
      const hBarR = new THREE.Mesh(boxGeo(1.1, 0.04, 7.6), pipeYellowMat);
      hBarR.position.set(hPadX + 2.2, heliY + 0.025, hPadZ);
      const hCross = new THREE.Mesh(boxGeo(4.4, 0.04, 1.1), pipeYellowMat);
      hCross.position.set(hPadX, heliY + 0.025, hPadZ);
      add(hBarL, false);
      add(hBarR, false);
      add(hCross, false);
      for (const [bx, bz, bw, bd] of [
        [hPadX, hPadZ - 8.3, 15.0, 0.45],
        [hPadX, hPadZ + 8.3, 15.0, 0.45],
        [hPadX - 8.3, hPadZ, 0.45, 15.0],
        [hPadX + 8.3, hPadZ, 0.45, 15.0],
      ]) {
        const ring = new THREE.Mesh(boxGeo(bw, 0.04, bd), pipeYellowMat);
        ring.position.set(bx, heliY + 0.025, bz);
        add(ring, false);
      }

      // 10. Lighting + Alarm Red Beacons
      const alarmBeaconMats: THREE.MeshBasicMaterial[] = [];
      const alarmLights: THREE.PointLight[] = [];
      for (const [bx, by, bz] of [
        [px - 17, d3Y + 3.2, pz - 17],
        [px + 17, d3Y + 3.2, pz + 13],
        [hPadX - 8.5, heliY + 0.9, hPadZ - 8.5],
        [hPadX + 8.5, heliY + 0.9, hPadZ + 8.5],
      ]) {
        const bMat = new THREE.MeshBasicMaterial({ color: 0x450a0a });
        alarmBeaconMats.push(bMat);
        const globe = new THREE.Mesh(new THREE.SphereGeometry(0.38, 8, 6), bMat);
        globe.position.set(bx, by, bz);
        add(globe, false);
        const al = new THREE.PointLight(0xef4444, 0, 32, 1.4);
        al.position.set(bx, by + 0.4, bz);
        group.add(al);
        lights.push(al);
        alarmLights.push(al);
      }

      for (const [lx, ly, lz, col, inten, dist] of [
        [px - 22, dockY + 3.4, pz, 0xfef08a, 3.2, 34],
        [px, d1Y + 3.8, pz, 0xffd28a, 3.8, 42],
        [px, d2Y + 3.8, pz, 0x93c5fd, 3.8, 42],
        [px, d3Y + 4.4, pz - 6, 0xffedd5, 4.4, 48],
      ] as const) {
        const pl = new THREE.PointLight(col, inten, dist, 1.4);
        pl.position.set(lx, ly, lz);
        group.add(pl);
        lights.push(pl);
      }

      // 11. Distant LOD1 Silhouette (visible >= 240m across sea/island)
      const addLod1 = (m: THREE.Object3D) => {
        lod1Group!.add(m);
      };
      for (const lx of [-15.5, 15.5]) {
        for (const lz of [-15.5, 15.5]) {
          const leg = new THREE.Mesh(cylGeo(1.7, 1.9, 32, 8), rustOrangeMat);
          leg.position.set(px + lx, 1.2, pz + lz);
          addLod1(leg);
        }
      }
      for (const [yTop, w, d] of [
        [d1Y, 38, 38],
        [d2Y, 38, 38],
        [d3Y, 36, 36],
      ]) {
        const slab = new THREE.Mesh(boxGeo(w, 2.2, d), rigSteelMat);
        slab.position.set(px, yTop - 1.1, pz);
        addLod1(slab);
      }
      const lodHeli = new THREE.Mesh(boxGeo(18, 0.8, 18), bank.concrete);
      lodHeli.position.set(hPadX, heliY - 0.4, hPadZ);
      const lodDerrick = new THREE.Mesh(boxGeo(5, 22, 10), rustOrangeMat);
      lodDerrick.position.set(px + 10.5, d3Y + 11, pz - 7.5);
      const lodBoom = new THREE.Mesh(boxGeo(40, 1.2, 1.4), rustOrangeMat);
      lodBoom.position.copy(boomArm.position);
      lodBoom.rotation.copy(boomArm.rotation);
      const lodFlame = new THREE.Mesh(new THREE.ConeGeometry(2.1, 7.0, 6), flameOuterMat);
      lodFlame.position.copy(flameOuter.position);
      addLod1(lodHeli);
      addLod1(lodDerrick);
      addLod1(lodBoom);
      addLod1(lodFlame);

      updateEffects = (elapsed: number, oilRigAlarm: boolean) => {
        const flicker = 0.85 + Math.sin(elapsed * 16.5) * 0.14 + Math.cos(elapsed * 29.0) * 0.08;
        flameOuter.scale.set(1, flicker, 1);
        flameInner.scale.set(1, 0.9 + Math.sin(elapsed * 22.0) * 0.16, 1);
        flareLight.intensity = 4.6 + flicker * 1.8;

        for (const p of smokePuffs) {
          const cycle = (elapsed * p.speed + p.phase) % 1;
          p.mesh.position.set(
            p.baseX - cycle * 3.5 + Math.sin(elapsed * 1.4 + p.phase * 6) * 0.6,
            p.baseY + cycle * 11.5,
            p.baseZ + cycle * 1.8,
          );
          const sc = 0.7 + cycle * 1.65;
          p.mesh.scale.setScalar(sc);
        }

        const strobeOn = oilRigAlarm && Math.sin(elapsed * 9.5) > 0;
        for (const mat of alarmBeaconMats) {
          mat.color.setHex(strobeOn ? 0xff2222 : oilRigAlarm ? 0x7f1d1d : 0x3b0d0d);
        }
        for (const al of alarmLights) {
          al.intensity = strobeOn ? 6.5 : 0;
        }
      };

      break;
    }

    case 'settlement':
    default: {
      for (const [vx, vz] of [
        [-11, -9],
        [10, -7],
        [-1, 11],
      ]) {
        addBox(6.8, 3.2, 5.6, vx, 0, vz, bank.tiers.wood);
        const roof = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(5.1, 2.2, 4)), bank.walnutWood);
        roof.rotation.y = Math.PI * 0.25;
        roof.position.set(px + vx, py + 4.3, pz + vz);
        add(roof, false);
      }
      break;
    }
  }

  return {
    id: poi.id,
    x: px,
    z: pz,
    radius: poi.radius + 45,
    alwaysShowDist,
    group,
    lod0Group,
    lod1Group,
    colliders,
    obbs,
    floors,
    lights,
    updateEffects,
  };
}

function createInteractableVisual(it: WorldInteractableState, bank: MaterialBank): DynamicInteractableVisual {
  const group = new THREE.Group();
  group.position.set(it.x, it.y, it.z);
  group.rotation.y = it.rotY;

  let movingPart: THREE.Object3D | undefined;
  let ledMat: THREE.MeshBasicMaterial | undefined;

  if (it.kind === 'keycard_door' || it.kind === 'oneway_door') {
    const frame = new THREE.Mesh(boxGeo(0.28, 3.1, 2.9), bank.darkSteel);
    frame.position.y = 1.55;
    // Door frame outer pillars
    const postL = new THREE.Mesh(boxGeo(0.36, 3.1, 0.24), bank.darkSteel);
    postL.position.set(0, 1.55, -1.35);
    const postR = new THREE.Mesh(boxGeo(0.36, 3.1, 0.24), bank.darkSteel);
    postR.position.set(0, 1.55, 1.35);
    group.add(postL, postR);

    const panel = new THREE.Mesh(
      boxGeo(0.22, 2.85, 2.55),
      it.kind === 'oneway_door' ? bank.tiers.armored : bank.hazardYellow,
    );
    panel.position.y = 1.45;
    panel.castShadow = true;
    group.add(panel);
    movingPart = panel;

    const ledColor =
      it.kind === 'oneway_door'
        ? 0xef4444
        : it.cardTier === 'red'
          ? 0xef4444
          : it.cardTier === 'blue'
            ? 0x3b82f6
            : 0x22c55e;
    ledMat = new THREE.MeshBasicMaterial({ color: ledColor });
    const reader = new THREE.Mesh(boxGeo(0.38, 0.34, 0.22), bank.darkSteel);
    reader.position.set(0, 1.4, -1.38);
    const led = new THREE.Mesh(boxGeo(0.42, 0.12, 0.12), ledMat);
    led.position.set(0, 1.52, -1.38);
    group.add(reader, led);
    void frame;
  } else if (it.kind === 'oneway_switch' || it.kind === 'oil_rig_switch') {
    const box = new THREE.Mesh(boxGeo(0.24, 0.55, 0.4), bank.darkSteel);
    box.position.y = 1.35;
    const lever = new THREE.Mesh(boxGeo(0.36, 0.08, 0.08), bank.barrelRed);
    lever.position.set(0.16, 1.45, 0);
    ledMat = new THREE.MeshBasicMaterial({ color: it.kind === 'oil_rig_switch' ? 0xef4444 : 0x22c55e });
    const bulb = new THREE.Mesh(boxGeo(0.28, 0.1, 0.1), ledMat);
    bulb.position.set(0, 1.68, 0);
    group.add(box, lever, bulb);
    movingPart = lever;
  } else if (it.kind === 'elevator') {
    const deck = new THREE.Mesh(boxGeo(4.8, 0.32, 4.8), bank.darkSteel);
    deck.position.y = 0.16;
    deck.receiveShadow = true;
    group.add(deck);
    // Cage frame posts + safety rail
    for (const cx of [-2.2, 2.2]) {
      for (const cz of [-2.2, 2.2]) {
        const post = new THREE.Mesh(boxGeo(0.18, 2.8, 0.18), bank.hazardYellow);
        post.position.set(cx, 1.5, cz);
        group.add(post);
      }
    }
    const roof = new THREE.Mesh(boxGeo(4.8, 0.18, 4.8), bank.rustMetal);
    roof.position.y = 2.9;
    group.add(roof);
    ledMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    const beacon = new THREE.Mesh(boxGeo(0.4, 0.16, 0.4), ledMat);
    beacon.position.y = 3.05;
    group.add(beacon);
    movingPart = group;
  } else if (it.kind === 'recycler') {
    const body = new THREE.Mesh(boxGeo(1.75, 1.35, 1.25), bank.crateMilitary);
    body.position.y = 0.68;
    body.castShadow = true;
    const hopper = new THREE.Mesh(boxGeo(1.1, 0.45, 0.9), bank.hazardYellow);
    hopper.position.set(-0.2, 1.48, 0);
    const chute = new THREE.Mesh(boxGeo(0.55, 0.4, 0.8), bank.darkSteel);
    chute.position.set(0.65, 1.0, 0);
    group.add(body, hopper, chute);
  }

  return {
    id: it.id,
    kind: it.kind,
    group,
    movingPart,
    ledMat,
    baseX: it.x,
    baseY: it.y,
    baseZ: it.z,
  };
}

export function buildWorldMonuments(
  scene: THREE.Scene,
  bank: MaterialBank,
  initialInteractables: WorldInteractableState[] = [],
): MonumentWorld {
  const root = new THREE.Group();
  const chunks: MonumentChunk[] = [];
  const colliders: THREE.Box3[] = [];
  const floors: MonumentFloor[] = [];
  const lights: THREE.PointLight[] = [];
  const interactableVisuals = new Map<string, DynamicInteractableVisual>();

  const bridgeCenter = buildBridgeChunk(
    'bridge_center',
    BRIDGE_CENTER.x,
    BRIDGE_CENTER.z,
    BRIDGE_CENTER.width,
    BRIDGE_CENTER.length,
    bank,
  );
  chunks.push(bridgeCenter);

  const bridgeNorth = buildBridgeChunk(
    'bridge_north',
    BRIDGE_NORTH.x,
    BRIDGE_NORTH.z,
    BRIDGE_NORTH.width,
    BRIDGE_NORTH.length,
    bank,
  );
  chunks.push(bridgeNorth);

  for (const poi of POIS) {
    chunks.push(buildPoiChunk(poi, bank));
  }

  for (const ch of chunks) {
    root.add(ch.group);
    colliders.push(...ch.colliders);
    floors.push(...ch.floors);
    lights.push(...ch.lights);
  }

  const syncInteractables = (list: WorldInteractableState[]) => {
    for (const it of list) {
      let vis = interactableVisuals.get(it.id);
      if (!vis) {
        vis = createInteractableVisual(it, bank);
        interactableVisuals.set(it.id, vis);
        root.add(vis.group);
      }

      if (it.kind === 'elevator') {
        const y = it.currentY ?? it.y;
        vis.group.position.y = y;
      } else if ((it.kind === 'keycard_door' || it.kind === 'oneway_door') && vis.movingPart) {
        const targetZ = it.isOpen ? 2.45 : 0;
        vis.movingPart.position.z += (targetZ - vis.movingPart.position.z) * 0.25;
        if (vis.ledMat) {
          vis.ledMat.color.setHex(
            it.isOpen
              ? 0x22c55e
              : it.kind === 'oneway_door'
                ? 0xef4444
                : it.cardTier === 'red'
                  ? 0xef4444
                  : it.cardTier === 'blue'
                    ? 0x3b82f6
                    : 0x22c55e,
          );
        }
      } else if ((it.kind === 'oneway_switch' || it.kind === 'oil_rig_switch') && vis.movingPart) {
        vis.movingPart.rotation.z = it.isOpen ? -0.65 : 0.45;
        if (vis.ledMat && it.kind === 'oil_rig_switch') {
          vis.ledMat.color.setHex(it.isOpen ? 0x22c55e : 0xef4444);
        }
      }
    }
  };

  syncInteractables(initialInteractables);
  scene.add(root);

  const cullSphere = new THREE.Sphere();
  const updateVisibility = (px: number, pz: number, drawDist: number, frustum?: THREE.Frustum) => {
    for (const ch of chunks) {
      const dist = Math.hypot(ch.x - px, ch.z - pz);
      const maxVis = Math.max(drawDist + ch.radius + 90, ch.alwaysShowDist || 0);
      let show = dist < maxVis;
      if (show && frustum && dist > Math.max(150, ch.radius + 45)) {
        cullSphere.center.set(ch.x, 12, ch.z);
        cullSphere.radius = ch.radius + 45;
        if (!frustum.intersectsSphere(cullSphere)) {
          show = false;
        }
      }
      ch.group.visible = show;
      if (show && ch.lod0Group && ch.lod1Group) {
        const useLod0 = dist < 245;
        ch.lod0Group.visible = useLod0;
        ch.lod1Group.visible = !useLod0;
      }
    }
  };

  const updateOilRigEffects = (elapsed: number, alarmActive: boolean) => {
    for (const ch of chunks) {
      if (ch.group.visible && ch.updateEffects) {
        ch.updateEffects(elapsed, alarmActive);
      }
    }
  };

  const getFloorHeightAt = (x: number, y: number, z: number): number | null => {
    let best: number | null = null;
    for (const ch of chunks) {
      if (Math.hypot(x - ch.x, z - ch.z) > ch.radius + 14) continue;
      for (const f of ch.floors) {
        if (x >= f.minX - 0.1 && x <= f.maxX + 0.1 && z >= f.minZ - 0.1 && z <= f.maxZ + 0.1) {
          if (y >= f.yTop - 1.35 && (best === null || f.yTop > best)) {
            best = f.yTop;
          }
        }
      }
    }
    return best;
  };

  const collidesHorizontally = (x: number, y: number, z: number, r: number): boolean => {
    for (const ch of chunks) {
      if (Math.hypot(x - ch.x, z - ch.z) > ch.radius + 14) continue;
      for (const box of ch.colliders) {
        if (y + 1.5 > box.min.y && y + 0.35 < box.max.y) {
          if (x + r > box.min.x && x - r < box.max.x && z + r > box.min.z && z - r < box.max.z) {
            return true;
          }
        }
      }
      for (const obb of ch.obbs) {
        if (y + 1.5 > obb.yMin && y + 0.35 < obb.yMax) {
          const cos = Math.cos(-obb.rotY);
          const sin = Math.sin(-obb.rotY);
          const rx = x - obb.x;
          const rz = z - obb.z;
          const lx = rx * cos + rz * sin;
          const lz = -rx * sin + rz * cos;
          if (Math.abs(lx) < obb.hx + r && Math.abs(lz) < obb.hz + r) {
            return true;
          }
        }
      }
    }
    return false;
  };

  const dispose = () => {
    scene.remove(root);
    interactableVisuals.clear();
  };

  return {
    root,
    chunks,
    colliders,
    floors,
    lights,
    interactableVisuals,
    updateVisibility,
    updateOilRigEffects,
    syncInteractables,
    getFloorHeightAt,
    collidesHorizontally,
    dispose,
  };
}
