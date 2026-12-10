import * as THREE from 'three';
import { ensureUv2, type MaterialBank } from './materials.ts';
import { getSkinnedMaterial } from './skinTextures.ts';
import type { SkinFinishConfig } from '../shared/skins.ts';
import { CHARACTER_DEFS, DEFAULT_CHARACTER_ID, type CharacterModelId } from '../shared/types.ts';

type SwingStyle = 'chop' | 'pickaxe' | 'stab' | 'bash';
export type SkinFinishResolver = (skinId: string) => SkinFinishConfig | null;

interface SculptedArmParts {
  group: THREE.Group;
  forearm: THREE.Mesh;
  sleeve: THREE.Mesh;
  wrist: THREE.Mesh;
  palm: THREE.Mesh;
  gloveWrap: THREE.Mesh;
  stitching: THREE.Mesh;
  fingerGroups: THREE.Group[];
  fingerMeshes: THREE.Mesh[];
}

interface BowRigRefs {
  kind: 'bow' | 'crossbow';
  bowGroup: THREE.Group;
  upperLimbPivot: THREE.Group;
  lowerLimbPivot: THREE.Group;
  upperTipAnchor: THREE.Object3D;
  lowerTipAnchor: THREE.Object3D;
  stringMesh: THREE.Mesh;
  stringGeo: THREE.BufferGeometry;
  arrowGroup: THREE.Group;
  baseNockZ: number;
  baseNockY: number;
  maxPullZ: number;
}

const _vTop = new THREE.Vector3();
const _vBot = new THREE.Vector3();
const _vNock = new THREE.Vector3();
const _vDirA = new THREE.Vector3();
const _vDirB = new THREE.Vector3();
const _vPerp = new THREE.Vector3();
const _vSide = new THREE.Vector3();
const _vFwd = new THREE.Vector3(0, 0, 1);
const _vUp = new THREE.Vector3(0, 1, 0);

function createDynamicStringGeometry(): THREE.BufferGeometry {
  // 3-ring square prism (top, nock, bottom) = 12 vertices, 16 triangles
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(12 * 3);
  const norm = new Float32Array(12 * 3);
  const idx: number[] = [];
  for (let r = 0; r < 2; r++) {
    const baseA = r * 4;
    const baseB = (r + 1) * 4;
    for (let c = 0; c < 4; c++) {
      const cNext = (c + 1) % 4;
      idx.push(baseA + c, baseB + c, baseB + cNext);
      idx.push(baseA + c, baseB + cNext, baseA + cNext);
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3));
  geo.setIndex(idx);
  return geo;
}

function updateDynamicStringGeometry(
  geo: THREE.BufferGeometry,
  top: THREE.Vector3,
  nock: THREE.Vector3,
  bot: THREE.Vector3,
  radius = 0.0026,
) {
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const arr = posAttr.array as Float32Array;
  const pts = [top, nock, bot];

  for (let r = 0; r < 3; r++) {
    const p = pts[r];
    if (r === 0) _vDirA.subVectors(nock, top);
    else if (r === 2) _vDirA.subVectors(bot, nock);
    else {
      _vDirA.subVectors(nock, top).normalize();
      _vDirB.subVectors(bot, nock).normalize();
      _vDirA.add(_vDirB);
    }
    if (_vDirA.lengthSq() < 1e-8) _vDirA.copy(_vUp);
    _vDirA.normalize();

    const refAxis = Math.abs(_vDirA.dot(_vFwd)) > 0.9 ? _vUp : _vFwd;
    _vPerp.crossVectors(_vDirA, refAxis).normalize().multiplyScalar(radius);
    _vSide.crossVectors(_vDirA, _vPerp).normalize().multiplyScalar(radius);

    const offsets = [
      [_vPerp.x, _vPerp.y, _vPerp.z],
      [_vSide.x, _vSide.y, _vSide.z],
      [-_vPerp.x, -_vPerp.y, -_vPerp.z],
      [-_vSide.x, -_vSide.y, -_vSide.z],
    ];
    for (let c = 0; c < 4; c++) {
      const vi = (r * 4 + c) * 3;
      arr[vi] = p.x + offsets[c][0];
      arr[vi + 1] = p.y + offsets[c][1];
      arr[vi + 2] = p.z + offsets[c][2];
    }
  }
  posAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}

function buildDetailedArrow(
  shaftMat: THREE.Material,
  headMat: THREE.Material,
  fletchMat: THREE.Material,
): THREE.Group {
  const arrow = new THREE.Group();
  const shaftLen = 0.56;
  const shaft = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.0048, 0.0056, shaftLen, 8)), shaftMat);
  shaft.rotation.x = Math.PI * 0.5;
  shaft.position.z = -shaftLen * 0.5;
  arrow.add(shaft);

  // Brass ferrule collar + 3-blade steel broadhead
  const collar = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.0068, 0.0058, 0.022, 8)), headMat);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.z = -shaftLen - 0.008;
  const broadhead = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.015, 0.056, 3)), headMat);
  broadhead.rotation.x = -Math.PI * 0.5;
  broadhead.position.z = -shaftLen - 0.044;
  arrow.add(collar, broadhead);

  // Nock cap + 3 angled feather fletchings at rear
  const nockCap = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.0058, 0.0052, 0.018, 6)), fletchMat);
  nockCap.rotation.x = Math.PI * 0.5;
  nockCap.position.z = 0.005;
  arrow.add(nockCap);

  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const vane = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.0018, 0.018, 0.085)), fletchMat);
    vane.position.set(Math.sin(a) * 0.011, Math.cos(a) * 0.011, -0.06);
    vane.rotation.z = -a;
    arrow.add(vane);
  }
  return arrow;
}

export class FirstPersonViewmodel {
  public readonly root = new THREE.Group();
  private itemMount = new THREE.Group();
  private leftArm = new THREE.Group();
  private rightArm = new THREE.Group();
  private leftParts!: SculptedArmParts;
  private rightParts!: SculptedArmParts;
  private muzzleFlash: THREE.Mesh;
  private removableMag: THREE.Mesh | null = null;
  private shotgunPump: THREE.Mesh | null = null;
  private bowRig: BowRigRefs | null = null;

  private currentItemId: string | null = null;
  private currentItemSkinKey = '';
  private currentCharacterId: CharacterModelId = DEFAULT_CHARACTER_ID;
  private currentArmorId: string | null = null;
  private currentGloveItemId: string | null = null;
  private currentArmorSkinKey = '';
  private currentGloveSkinKey = '';
  private equippedSkins: Record<string, string> = {};
  private skinResolver: SkinFinishResolver | null = null;

  private swingTimer = 0;
  private swingDuration = 0.28;
  private swingStyle: SwingStyle = 'chop';
  private recoilOffset = 0;
  private recoilRoll = 0;
  private reloadTimer = 0;
  private reloadDuration = 1.2;
  private equipTimer = 0;
  private interactTimer = 0;
  private buildTimer = 0;
  private flashTimer = 0;
  private bobPhase = 0;

  // Bow & Crossbow draw / release / twang state
  private bowDrawTarget = 0;
  private bowDrawAmount = 0;
  private bowHasArrow = true;
  private bowTwangTimer = 0;
  private bowQuickShotTimer = 0;
  private bowArrowHideTimer = 0;

  private sleeveMat: THREE.MeshStandardMaterial;
  private ownSkinMat: THREE.MeshStandardMaterial;
  private gloveMat = new THREE.MeshStandardMaterial({ color: 0x2b2420, roughness: 0.78, metalness: 0.05 });
  private stitchMat = new THREE.MeshStandardMaterial({ color: 0xc2ab8e, roughness: 0.85 });
  private ropeMat = new THREE.MeshStandardMaterial({ color: 0xa6855c, roughness: 0.9 });
  private bowStringMat = new THREE.MeshStandardMaterial({ color: 0x5aa396, roughness: 0.55, metalness: 0.1 });
  private fletchMat = new THREE.MeshStandardMaterial({ color: 0xc2412d, roughness: 0.75 });
  private steelMat: THREE.MeshStandardMaterial;
  private woodMat: THREE.MeshStandardMaterial;
  private riserWoodMat = new THREE.MeshStandardMaterial({ color: 0x805336, roughness: 0.74, metalness: 0.04 });
  private stoneMat: THREE.MeshStandardMaterial;
  private accentMat = new THREE.MeshStandardMaterial({ color: 0xb5442b, roughness: 0.52, metalness: 0.45 });
  private opticGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    emissive: 0x0b253f,
    roughness: 0.08,
    metalness: 0.85,
  });

  constructor(private bank?: MaterialBank) {
    this.sleeveMat = bank?.tacticalFabric || new THREE.MeshStandardMaterial({ color: 0x3b4438, roughness: 0.85 });
    const baseSkinHex = CHARACTER_DEFS.find((c) => c.id === DEFAULT_CHARACTER_ID)?.skinHex ?? 0xcc9d82;
    this.ownSkinMat = new THREE.MeshStandardMaterial({
      color: baseSkinHex,
      roughness: 0.62,
      metalness: 0.02,
      normalMap: bank?.skin.normalMap ?? null,
      normalScale: new THREE.Vector2(0.32, 0.32),
    });
    this.steelMat = bank?.gunmetal || new THREE.MeshStandardMaterial({ color: 0x32383e, roughness: 0.32, metalness: 0.85 });
    this.woodMat = bank?.walnutWood || new THREE.MeshStandardMaterial({ color: 0x6b4428, roughness: 0.82 });
    this.stoneMat = bank?.rock || new THREE.MeshStandardMaterial({ color: 0x777b80, roughness: 0.92 });

    this.leftParts = this.buildSculptedArm(true);
    this.leftArm = this.leftParts.group;
    this.leftArm.position.set(-0.26, -0.26, -0.35);
    this.leftArm.rotation.set(0.15, 0.35, -0.1);

    this.rightParts = this.buildSculptedArm(false);
    this.rightArm = this.rightParts.group;
    this.rightArm.position.set(0.27, -0.24, -0.34);
    this.rightArm.rotation.set(0.12, -0.12, 0.05);

    this.itemMount.position.set(0.24, -0.2, -0.5);
    this.muzzleFlash = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.075, 0),
      new THREE.MeshBasicMaterial({ color: 0xffc259, transparent: true, opacity: 0.92 }),
    );
    this.muzzleFlash.visible = false;
    this.itemMount.add(this.muzzleFlash);

    this.root.add(this.leftArm, this.rightArm, this.itemMount);
    this.applyAppearanceMaterials();
    this.setItem(null);
  }

  private buildSculptedArm(isLeft: boolean): SculptedArmParts {
    const group = new THREE.Group();
    const sSign = isLeft ? -1 : 1;

    // Anatomical forearm muscle bellies tapering naturally from elbow to wrist
    const forearm = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.033, 0.051, 0.43, 14)), this.ownSkinMat);
    forearm.rotation.x = Math.PI * 0.5;
    forearm.scale.set(1.08, 1.0, 0.92);
    forearm.position.set(0, 0, 0.09);

    // Optional outer sleeve (visible when wearing shirt/armor)
    const sleeve = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.043, 0.059, 0.30, 14)), this.sleeveMat);
    sleeve.rotation.x = Math.PI * 0.5;
    sleeve.position.set(0, 0, 0.14);
    sleeve.visible = false;

    const wrist = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.031, 0.034, 0.065, 12)), this.ownSkinMat);
    wrist.rotation.x = Math.PI * 0.5;
    wrist.scale.set(1.14, 1.0, 0.78);
    wrist.position.set(0, 0, -0.105);

    // Sculpted palm metacarpals
    const palm = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.047, 14, 12)), this.ownSkinMat);
    palm.scale.set(0.86, 0.50, 1.06);
    palm.position.set(0, 0.004, -0.155);

    // Fingerless survival wrap & cross-lacing on hand back (subtle Rust aesthetic when ungloved)
    const gloveWrap = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.072, 0.042, 0.078)), this.gloveMat);
    gloveWrap.position.set(0, 0.006, -0.152);
    const stitching = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.022, 0.045, 0.052)), this.stitchMat);
    stitching.position.set(sSign * 0.015, 0.008, -0.152);

    const fingerGroups: THREE.Group[] = [];
    const fingerMeshes: THREE.Mesh[] = [];

    // Opposable Thumb with proximal + distal phalanx
    const thumbPivot = new THREE.Group();
    thumbPivot.position.set(-sSign * 0.037, 0.008, -0.140);
    thumbPivot.rotation.set(0.28, -sSign * 0.55, sSign * 0.36);
    const thumbProx = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.0094, 0.0114, 0.038, 10)), this.ownSkinMat);
    thumbProx.rotation.x = Math.PI * 0.5;
    thumbProx.position.z = -0.019;
    const thumbDist = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.0076, 0.0092, 0.031, 10)), this.ownSkinMat);
    thumbDist.rotation.x = Math.PI * 0.5 + 0.14;
    thumbDist.position.set(0, -0.005, -0.048);
    thumbPivot.add(thumbProx, thumbDist);
    fingerGroups.push(thumbPivot);
    fingerMeshes.push(thumbProx, thumbDist);

    // 4 anatomical articulated fingers: Index, Middle, Ring, Pinky
    const specs = [
      { ox: -sSign * 0.027, len: 0.070, rad: 0.0090 },
      { ox: -sSign * 0.009, len: 0.077, rad: 0.0094 },
      { ox: sSign * 0.010, len: 0.071, rad: 0.0086 },
      { ox: sSign * 0.027, len: 0.057, rad: 0.0076 },
    ];
    for (const sp of specs) {
      const fPivot = new THREE.Group();
      fPivot.position.set(sp.ox, 0.012, -0.194);
      const prox = new THREE.Mesh(
        ensureUv2(new THREE.CylinderGeometry(sp.rad * 0.90, sp.rad, sp.len * 0.48, 10)),
        this.ownSkinMat,
      );
      prox.rotation.x = Math.PI * 0.5;
      prox.position.set(0, -0.002, -sp.len * 0.24);
      const mid = new THREE.Mesh(
        ensureUv2(new THREE.CylinderGeometry(sp.rad * 0.78, sp.rad * 0.90, sp.len * 0.32, 10)),
        this.ownSkinMat,
      );
      mid.rotation.x = Math.PI * 0.5 + 0.34;
      mid.position.set(0, -0.010, -sp.len * 0.58);
      const tip = new THREE.Mesh(
        ensureUv2(new THREE.CylinderGeometry(sp.rad * 0.62, sp.rad * 0.78, sp.len * 0.26, 8)),
        this.ownSkinMat,
      );
      tip.rotation.x = Math.PI * 0.5 + 0.72;
      tip.position.set(0, -0.024, -sp.len * 0.80);
      fPivot.add(prox, mid, tip);
      fingerGroups.push(fPivot);
      fingerMeshes.push(prox, mid, tip);
    }

    group.add(forearm, sleeve, wrist, palm, gloveWrap, stitching, ...fingerGroups);
    return { group, forearm, sleeve, wrist, palm, gloveWrap, stitching, fingerGroups, fingerMeshes };
  }

  private resolveSkin(targetId: string | null | undefined): SkinFinishConfig | null {
    if (!targetId || !this.skinResolver) return null;
    const skinId = this.equippedSkins[targetId];
    if (!skinId) return null;
    return this.skinResolver(skinId);
  }

  public setEquippedSkins(skins: Record<string, string> | undefined, resolver: SkinFinishResolver | null) {
    this.equippedSkins = skins || {};
    this.skinResolver = resolver;
    const nextItemKey = this.currentItemId ? this.equippedSkins[this.currentItemId] || '' : '';
    if (nextItemKey !== this.currentItemSkinKey && this.currentItemId) {
      const saved = this.currentItemId;
      this.currentItemId = '__refresh__';
      this.setItem(saved);
    }
    const nextArmorKey = this.currentArmorId ? this.equippedSkins[this.currentArmorId] || '' : '';
    const nextGloveKey = this.currentGloveItemId ? this.equippedSkins[this.currentGloveItemId] || '' : '';
    if (nextArmorKey !== this.currentArmorSkinKey || nextGloveKey !== this.currentGloveSkinKey) {
      this.currentArmorSkinKey = nextArmorKey;
      this.currentGloveSkinKey = nextGloveKey;
      this.applyAppearanceMaterials(this.currentGloveItemId);
    }
  }

  public setAppearance(characterId: CharacterModelId, armorItemId: string | null, gloveItemId?: string | null) {
    const gId = gloveItemId ?? null;
    const armorSkin = armorItemId ? this.equippedSkins[armorItemId] || '' : '';
    const gloveSkin = gId ? this.equippedSkins[gId] || '' : '';
    if (
      this.currentCharacterId === characterId &&
      this.currentArmorId === armorItemId &&
      this.currentGloveItemId === gId &&
      this.currentArmorSkinKey === armorSkin &&
      this.currentGloveSkinKey === gloveSkin
    ) {
      return;
    }
    this.currentCharacterId = characterId;
    this.currentArmorId = armorItemId;
    this.currentGloveItemId = gId;
    this.currentArmorSkinKey = armorSkin;
    this.currentGloveSkinKey = gloveSkin;
    this.applyAppearanceMaterials(gId);
  }

  private applyAppearanceMaterials(gloveItemId: string | null = null) {
    const def = CHARACTER_DEFS.find((c) => c.id === this.currentCharacterId);
    if (def) {
      this.ownSkinMat.color.setHex(def.skinHex);
    }
    const armScale = def?.isMale ? 1.09 : 0.94;
    this.leftArm.scale.set(armScale, armScale, 1.0);
    this.rightArm.scale.set(armScale, armScale, 1.0);

    const armor = this.currentArmorId;
    const armorFinish = this.resolveSkin(armor);
    const gloveFinish = this.resolveSkin(gloveItemId || 'tactical_gloves');
    const hasGloves = armor === 'hazmat_suit' || armor === 'heavy_armor' || Boolean(gloveItemId);
    const hasSleeves = Boolean(armor);

    let sleeveMat = this.bank?.tacticalFabric || this.sleeveMat;
    let handMat: THREE.MeshStandardMaterial = this.ownSkinMat;
    if (armor === 'hazmat_suit') {
      sleeveMat = this.bank?.scientistSuit || sleeveMat;
      handMat = this.bank?.darkSteel || this.gloveMat;
    } else if (armor === 'heavy_armor') {
      sleeveMat = this.bank?.tiers.armored || sleeveMat;
      handMat = this.bank?.darkSteel || this.gloveMat;
    } else if (armor === 'metal_chestplate' || armor === 'roadsign_armor' || armor === 'burlap_clothes' || armor === 'wood_armor') {
      sleeveMat = this.bank?.traderCloth || sleeveMat;
    }

    if (armorFinish && hasSleeves) {
      sleeveMat = getSkinnedMaterial(armorFinish, 'primary');
    }
    if (gloveItemId) {
      handMat = gloveFinish ? getSkinnedMaterial(gloveFinish, 'primary') : (this.bank?.darkSteel || this.gloveMat);
    } else if (armorFinish && (armor === 'hazmat_suit' || armor === 'heavy_armor')) {
      handMat = getSkinnedMaterial(armorFinish, 'accent');
    }

    for (const parts of [this.leftParts, this.rightParts]) {
      parts.sleeve.visible = hasSleeves;
      parts.sleeve.material = sleeveMat;
      parts.forearm.material = this.ownSkinMat;
      parts.wrist.material = hasGloves ? sleeveMat : this.ownSkinMat;
      parts.palm.material = hasGloves ? handMat : this.ownSkinMat;
      // Show fingerless leather wrap when bare-handed, hide under full armored gloves
      parts.gloveWrap.visible = !hasGloves;
      parts.stitching.visible = !hasGloves;
      for (const fm of parts.fingerMeshes) {
        fm.material = hasGloves ? handMat : this.ownSkinMat;
      }
    }
  }

  public updateMaterials(bank: MaterialBank) {
    this.bank = bank;
    this.sleeveMat = bank.tacticalFabric;
    this.ownSkinMat.normalMap = bank.skin.normalMap;
    this.steelMat = bank.gunmetal;
    this.woodMat = bank.walnutWood;
    this.stoneMat = bank.rock;
    this.applyAppearanceMaterials(this.currentGloveItemId);
    const prev = this.currentItemId;
    this.currentItemId = '__refresh__';
    this.setItem(prev);
  }

  public setItem(itemId: string | null) {
    const skinKey = itemId ? this.equippedSkins[itemId] || '' : '';
    if (this.currentItemId === itemId && this.currentItemSkinKey === skinKey) return;
    if (this.currentItemId !== '__refresh__' && this.currentItemId !== null && this.currentItemId !== itemId) {
      this.triggerEquip();
    }
    this.currentItemId = itemId;
    this.currentItemSkinKey = skinKey;
    this.removableMag = null;
    this.shotgunPump = null;
    this.bowRig = null;
    this.bowDrawAmount = 0;
    this.bowDrawTarget = 0;
    this.bowTwangTimer = 0;
    this.bowQuickShotTimer = 0;

    for (let i = this.itemMount.children.length - 1; i >= 0; i--) {
      const ch = this.itemMount.children[i];
      if (ch !== this.muzzleFlash) {
        ch.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            (obj as THREE.Mesh).geometry.dispose();
          }
        });
        this.itemMount.remove(ch);
      }
    }

    if (!itemId) {
      this.leftArm.visible = true;
      this.rightArm.visible = true;
      return;
    }

    const skinFinish = this.resolveSkin(itemId);
    const bodyMat = skinFinish ? getSkinnedMaterial(skinFinish, 'primary') : this.steelMat;
    const furnMat = skinFinish ? getSkinnedMaterial(skinFinish, 'primary') : this.woodMat;
    const stoneBodyMat = skinFinish ? getSkinnedMaterial(skinFinish, 'primary') : this.stoneMat;
    const itemAccentMat = skinFinish ? getSkinnedMaterial(skinFinish, 'accent') : this.accentMat;
    const trimMat = skinFinish ? getSkinnedMaterial(skinFinish, 'accent') : this.gloveMat;

    const g = new THREE.Group();

    if (itemId === 'rock') {
      const rock = new THREE.Mesh(ensureUv2(new THREE.DodecahedronGeometry(0.095, 1)), stoneBodyMat);
      rock.scale.set(1.1, 0.9, 1.0);
      g.add(rock);
      this.swingStyle = 'bash';
    } else if (itemId === 'jackhammer') {
      const body = new THREE.Mesh(
        ensureUv2(new THREE.BoxGeometry(0.11, 0.14, 0.36)),
        skinFinish ? bodyMat : this.bank?.hazardYellow || this.accentMat,
      );
      const gripBar = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 8)), trimMat);
      gripBar.rotation.z = Math.PI * 0.5;
      gripBar.position.set(0, 0.09, 0.14);
      const chuck = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.036, 0.044, 0.16, 10)), bodyMat);
      chuck.rotation.x = Math.PI * 0.5;
      chuck.position.set(0, -0.01, -0.24);
      const bit = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.024, 0.26, 6)), this.steelMat);
      bit.rotation.x = -Math.PI * 0.5;
      bit.position.set(0, -0.01, -0.44);
      g.add(body, gripBar, chuck, bit);
      this.swingStyle = 'stab';
    } else if (
      itemId.includes('hatchet') ||
      itemId.includes('pickaxe') ||
      itemId === 'hammer' ||
      itemId === 'salvaged_axe' ||
      itemId === 'salvaged_icepick'
    ) {
      const handle = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.018, 0.024, 0.58, 12)), furnMat);
      handle.rotation.x = 0.2;
      g.add(handle);

      const gripWrap = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.025, 0.026, 0.17, 12)), this.ropeMat);
      gripWrap.rotation.x = 0.2;
      gripWrap.position.set(0, -0.18, 0.036);
      g.add(gripWrap);

      const headMat = skinFinish ? bodyMat : itemId.includes('metal') || itemId.includes('salvaged') ? this.steelMat : this.stoneMat;
      if (itemId.includes('pickaxe') || itemId === 'salvaged_icepick') {
        const collar = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.032, 0.032, 0.08, 8)), itemAccentMat);
        collar.position.set(0, 0.24, -0.02);
        const frontTine = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.028, 0.23, 6)), headMat);
        frontTine.rotation.x = -Math.PI * 0.55;
        frontTine.position.set(0, 0.24, -0.12);
        const backAdze = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.045, 0.028, 0.14)), headMat);
        backAdze.rotation.x = 0.18;
        backAdze.position.set(0, 0.25, 0.08);
        g.add(collar, frontTine, backAdze);
        this.swingStyle = 'pickaxe';
      } else if (itemId === 'hammer') {
        const head = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.14, 0.095, 0.2)), furnMat);
        head.position.set(0, 0.24, -0.03);
        const face = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 10)), itemAccentMat);
        face.rotation.x = Math.PI * 0.5;
        face.position.set(0, 0.24, -0.14);
        g.add(head, face);
        this.swingStyle = 'bash';
      } else {
        const collar = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.046, 0.11, 0.085)), headMat);
        collar.position.set(0, 0.23, -0.02);
        const blade = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.082, 0.16, 4)), headMat);
        blade.scale.set(0.32, 1.0, 1.25);
        blade.rotation.x = -Math.PI * 0.5;
        blade.position.set(0, 0.23, -0.11);
        g.add(collar, blade);
        this.swingStyle = 'chop';
      }
    } else if (itemId === 'spear' || itemId === 'combat_knife' || itemId === 'bone_knife') {
      const len = itemId === 'spear' ? 1.18 : 0.3;
      const shaft = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.017, 0.02, len, 10)), furnMat);
      shaft.rotation.x = Math.PI * 0.48;
      g.add(shaft);
      const tipMat = skinFinish
        ? bodyMat
        : itemId === 'bone_knife'
          ? new THREE.MeshStandardMaterial({ color: 0xf4ead2, roughness: 0.65 })
          : this.steelMat;
      const guard = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.072, 0.018, 0.025)), itemAccentMat);
      guard.position.z = -len * 0.5 + 0.02;
      const tip = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.032, 0.17, 4)), tipMat);
      tip.scale.set(0.55, 1.0, 1.0);
      tip.rotation.x = -Math.PI * 0.52;
      tip.position.z = -len * 0.5 - 0.06;
      g.add(guard, tip);
      this.swingStyle = 'stab';
    } else if (itemId === 'hunting_bow') {
      // REALISTIC HUNTING BOW WITH SCULPTED WOOD RISER, ROPE WRAPS, FLEXING LIMBS, ANIMATED STRING & NOCKED ARROW
      const riserMat = skinFinish ? bodyMat : this.riserWoodMat;
      const limbMat = skinFinish ? furnMat : this.woodMat;

      // Sculpted ergonomic riser grip
      const riserGrip = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.030, 0.145, 0.044)), riserMat);
      const riserShelf = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.038, 0.026, 0.048)), riserMat);
      riserShelf.position.set(0.008, 0.052, -0.01);
      const gripCord = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.026, 0.027, 0.105, 10)), this.gloveMat);
      gripCord.scale.set(0.75, 1, 1.08);
      g.add(riserGrip, riserShelf, gripCord);

      // Upper & lower rope cordage limb lashings (matching authentic Rust hunting bow!)
      for (const ySign of [1, -1]) {
        const lash = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.028, 0.028, 0.055, 10)), this.ropeMat);
        lash.position.set(0, ySign * 0.105, -0.012);
        lash.rotation.x = ySign * 0.14;
        g.add(lash);
      }

      // Upper flexing limb pivot
      const upperLimbPivot = new THREE.Group();
      upperLimbPivot.position.set(0, 0.115, -0.01);
      const uLower = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.028, 0.19, 0.018)), limbMat);
      uLower.position.set(0, 0.09, -0.025);
      uLower.rotation.x = 0.22;
      const uOuter = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.022, 0.19, 0.013)), limbMat);
      uOuter.position.set(0, 0.255, 0.012);
      uOuter.rotation.x = -0.32;
      const uTip = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.011, 0.032, 6)), this.gloveMat);
      uTip.position.set(0, 0.355, 0.052);
      uTip.rotation.x = 0.4;
      const upperTipAnchor = new THREE.Object3D();
      upperTipAnchor.position.set(0, 0.352, 0.056);
      upperLimbPivot.add(uLower, uOuter, uTip, upperTipAnchor);

      // Lower flexing limb pivot
      const lowerLimbPivot = new THREE.Group();
      lowerLimbPivot.position.set(0, -0.115, -0.01);
      const lLower = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.028, 0.19, 0.018)), limbMat);
      lLower.position.set(0, -0.09, -0.025);
      lLower.rotation.x = -0.22;
      const lOuter = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.022, 0.19, 0.013)), limbMat);
      lOuter.position.set(0, -0.255, 0.012);
      lOuter.rotation.x = 0.32;
      const lTip = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.011, 0.032, 6)), this.gloveMat);
      lTip.position.set(0, -0.355, 0.052);
      lTip.rotation.x = Math.PI - 0.4;
      const lowerTipAnchor = new THREE.Object3D();
      lowerTipAnchor.position.set(0, -0.352, 0.056);
      lowerLimbPivot.add(lLower, lOuter, lTip, lowerTipAnchor);

      g.add(upperLimbPivot, lowerLimbPivot);

      // Dynamic 2-segment bowstring
      const stringGeo = createDynamicStringGeometry();
      const stringMesh = new THREE.Mesh(stringGeo, skinFinish ? itemAccentMat : this.bowStringMat);
      stringMesh.frustumCulled = false;
      g.add(stringMesh);

      // Nocked arrow resting across riser shelf
      const arrowGroup = buildDetailedArrow(this.woodMat, this.steelMat, this.fletchMat);
      arrowGroup.position.set(0.018, 0.054, 0.056);
      g.add(arrowGroup);

      this.bowRig = {
        kind: 'bow',
        bowGroup: g,
        upperLimbPivot,
        lowerLimbPivot,
        upperTipAnchor,
        lowerTipAnchor,
        stringMesh,
        stringGeo,
        arrowGroup,
        baseNockZ: 0.056,
        baseNockY: 0.054,
        maxPullZ: 0.34,
      };
      updateDynamicStringGeometry(
        stringGeo,
        new THREE.Vector3(0, 0.467, 0.046),
        new THREE.Vector3(0.018, 0.054, 0.056),
        new THREE.Vector3(0, -0.467, 0.046),
      );
    } else if (itemId === 'crossbow') {
      // Sculpted Crossbow with stock, stirrup, flexing prod limbs, string & steel bolt
      const stock = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.048, 0.078, 0.56)), furnMat);
      stock.position.z = 0.02;
      const rail = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.032, 0.022, 0.48)), bodyMat);
      rail.position.set(0, 0.046, -0.05);
      const grip = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.040, 0.11, 0.048)), this.gloveMat);
      grip.position.set(0, -0.075, 0.10);
      grip.rotation.x = 0.28;
      const stirrup = new THREE.Mesh(ensureUv2(new THREE.TorusGeometry(0.052, 0.008, 6, 12)), this.steelMat);
      stirrup.rotation.x = Math.PI * 0.42;
      stirrup.position.set(0, -0.01, -0.31);
      g.add(stock, rail, grip, stirrup);

      const upperLimbPivot = new THREE.Group(); // Left prod limb
      upperLimbPivot.position.set(-0.02, 0.03, -0.24);
      const lLimb = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.24, 0.018, 0.026)), bodyMat);
      lLimb.position.set(-0.11, 0, 0.03);
      lLimb.rotation.y = 0.25;
      const upperTipAnchor = new THREE.Object3D();
      upperTipAnchor.position.set(-0.225, 0, 0.062);
      upperLimbPivot.add(lLimb, upperTipAnchor);

      const lowerLimbPivot = new THREE.Group(); // Right prod limb
      lowerLimbPivot.position.set(0.02, 0.03, -0.24);
      const rLimb = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.24, 0.018, 0.026)), bodyMat);
      rLimb.position.set(0.11, 0, 0.03);
      rLimb.rotation.y = -0.25;
      const lowerTipAnchor = new THREE.Object3D();
      lowerTipAnchor.position.set(0.225, 0, 0.062);
      lowerLimbPivot.add(rLimb, lowerTipAnchor);
      g.add(upperLimbPivot, lowerLimbPivot);

      const stringGeo = createDynamicStringGeometry();
      const stringMesh = new THREE.Mesh(stringGeo, this.bowStringMat);
      stringMesh.frustumCulled = false;
      g.add(stringMesh);

      const arrowGroup = buildDetailedArrow(this.steelMat, itemAccentMat, this.fletchMat);
      arrowGroup.scale.set(0.88, 0.88, 0.72);
      arrowGroup.position.set(0, 0.062, 0.02);
      g.add(arrowGroup);

      this.bowRig = {
        kind: 'crossbow',
        bowGroup: g,
        upperLimbPivot,
        lowerLimbPivot,
        upperTipAnchor,
        lowerTipAnchor,
        stringMesh,
        stringGeo,
        arrowGroup,
        baseNockZ: -0.01,
        baseNockY: 0.06,
        maxPullZ: 0.0,
      };
      updateDynamicStringGeometry(
        stringGeo,
        new THREE.Vector3(-0.245, 0.03, -0.178),
        new THREE.Vector3(0, 0.056, -0.01),
        new THREE.Vector3(0.245, 0.03, -0.178),
      );
    } else if (itemId === 'building_plan') {
      const tube = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.024, 0.024, 0.28, 8)), furnMat);
      tube.rotation.z = Math.PI * 0.5;
      tube.position.set(0, -0.02, 0.12);
      const paper = new THREE.Mesh(
        ensureUv2(new THREE.BoxGeometry(0.24, 0.012, 0.3)),
        skinFinish ? bodyMat : new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.7 }),
      );
      paper.rotation.set(0.35, -0.2, 0);
      g.add(tube, paper);
    } else if (itemId === 'medical_syringe') {
      const barrel = new THREE.Mesh(
        ensureUv2(new THREE.CylinderGeometry(0.024, 0.024, 0.2, 10)),
        skinFinish ? bodyMat : new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.3 }),
      );
      barrel.rotation.x = Math.PI * 0.5;
      const needle = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.004, 0.004, 0.09, 6)), this.steelMat);
      needle.rotation.x = Math.PI * 0.5;
      needle.position.z = -0.14;
      const plunger = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.016, 0.016, 0.08, 8)), trimMat);
      plunger.rotation.x = Math.PI * 0.5;
      plunger.position.z = 0.12;
      g.add(barrel, needle, plunger);
    } else if (itemId.startsWith('keycard_')) {
      const cardCol = itemId === 'keycard_red' ? 0xef4444 : itemId === 'keycard_blue' ? 0x3b82f6 : 0x22c55e;
      const card = new THREE.Mesh(
        ensureUv2(new THREE.BoxGeometry(0.11, 0.008, 0.17)),
        new THREE.MeshStandardMaterial({ color: cardCol, roughness: 0.35, emissive: cardCol, emissiveIntensity: 0.18 }),
      );
      card.rotation.set(0.35, -0.25, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.01, 0.028), this.gloveMat);
      stripe.position.set(0, 0, -0.04);
      stripe.rotation.set(0.35, -0.25, 0);
      g.add(card, stripe);
    } else if (
      itemId === 'c4_charge' ||
      itemId === 'satchel_charge' ||
      itemId === 'bandage' ||
      itemId === 'medkit' ||
      itemId === 'water_bottle' ||
      itemId === 'cooked_meat' ||
      itemId === 'raw_meat'
    ) {
      const col =
        itemId === 'c4_charge'
          ? 0x3f4a3c
          : itemId === 'medkit'
            ? 0xdc2626
            : itemId === 'water_bottle'
              ? 0x38bdf8
              : itemId.includes('meat')
                ? 0x993b2e
                : 0xd6d3d1;
      const box = new THREE.Mesh(
        ensureUv2(new THREE.BoxGeometry(0.16, 0.1, 0.2)),
        skinFinish ? bodyMat : new THREE.MeshStandardMaterial({ color: col, roughness: 0.65 }),
      );
      g.add(box);
      if (itemId === 'c4_charge' || itemId === 'satchel_charge') {
        const timer = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.08, 0.03, 0.06)), itemAccentMat);
        timer.position.set(0, 0.06, 0);
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.015, 0.02), new THREE.MeshBasicMaterial({ color: 0xef4444 }));
        led.position.set(0, 0.075, -0.01);
        g.add(timer, led);
      }
    } else {
      // Sculpted High-Detail Firearms (AK, LR-300, Bolt Sniper, SAR, MP5, SMG, Pump/Waterpipe Shotguns, Revolver, M92, Rocket Launcher)
      const isLauncher = itemId === 'rocket_launcher';
      const isRevolver = itemId === 'revolver';
      const isLong =
        itemId === 'assault_rifle' ||
        itemId === 'lr300' ||
        itemId === 'semi_auto_rifle' ||
        itemId === 'bolt_sniper' ||
        itemId === 'pump_shotgun' ||
        itemId === 'waterpipe_shotgun';
      const isSmg = itemId === 'smg' || itemId === 'mp5';
      const barrelLen = isLauncher ? 0.80 : isLong ? 0.62 : isSmg ? 0.36 : 0.24;

      const receiver = new THREE.Mesh(
        ensureUv2(new THREE.BoxGeometry(0.056, isRevolver ? 0.072 : 0.095, isLauncher ? 0.78 : isLong || isSmg ? 0.34 : 0.22)),
        skinFinish ? bodyMat : isLauncher ? this.bank?.crateMilitary || this.steelMat : this.steelMat,
      );
      g.add(receiver);

      if (!isRevolver) {
        const dustCover = new THREE.Mesh(
          ensureUv2(new THREE.CylinderGeometry(0.026, 0.026, isLauncher ? 0.76 : isLong || isSmg ? 0.32 : 0.20, 10, 1, false, 0, Math.PI)),
          skinFinish ? itemAccentMat : this.steelMat,
        );
        dustCover.rotation.set(Math.PI * 0.5, 0, Math.PI * 0.5);
        dustCover.position.set(0, 0.048, 0);
        g.add(dustCover);
      } else {
        // Fluted revolver cylinder
        const cyl = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.028, 0.028, 0.068, 6)), itemAccentMat);
        cyl.rotation.x = Math.PI * 0.5;
        cyl.position.set(0, 0.015, -0.02);
        g.add(cyl);
      }

      const barrel = new THREE.Mesh(
        ensureUv2(new THREE.CylinderGeometry(isLauncher ? 0.044 : 0.015, isLauncher ? 0.046 : 0.018, barrelLen, 12)),
        skinFinish && isLauncher ? bodyMat : this.steelMat,
      );
      barrel.rotation.x = Math.PI * 0.5;
      barrel.position.set(0, 0.025, -barrelLen * 0.5 - 0.08);
      g.add(barrel);

      if (itemId === 'assault_rifle' || itemId === 'lr300' || itemId === 'semi_auto_rifle') {
        const gasTube = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.011, 0.011, 0.28, 10)), skinFinish ? bodyMat : this.steelMat);
        gasTube.rotation.x = Math.PI * 0.5;
        gasTube.position.set(0, 0.048, -0.26);
        const brake = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.021, 0.018, 0.065, 10)), skinFinish ? itemAccentMat : this.steelMat);
        brake.rotation.x = Math.PI * 0.5;
        brake.position.set(0, 0.025, -barrelLen - 0.08);
        const boltKnob = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.008, 0.008, 0.032, 8)), this.steelMat);
        boltKnob.rotation.z = Math.PI * 0.5;
        boltKnob.position.set(0.038, 0.02, -0.05);
        g.add(gasTube, brake, boltKnob);
      }

      if (itemId === 'pump_shotgun' || itemId === 'waterpipe_shotgun') {
        const magTube = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.016, 0.016, 0.44, 10)), this.steelMat);
        magTube.rotation.x = Math.PI * 0.5;
        magTube.position.set(0, -0.012, -0.32);
        const pump = new THREE.Mesh(
          ensureUv2(new THREE.CylinderGeometry(0.027, 0.027, 0.16, 12)),
          skinFinish ? itemAccentMat : itemId === 'waterpipe_shotgun' ? this.ropeMat : this.woodMat,
        );
        pump.rotation.x = Math.PI * 0.5;
        pump.position.set(0, -0.014, -0.3);
        this.shotgunPump = pump;
        g.add(magTube, pump);
      }

      // Iron sights + trigger guard
      const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.028, 0.016), this.steelMat);
      frontSight.position.set(0, 0.056, -barrelLen * 0.85 - 0.04);
      const rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.018, 0.014), this.steelMat);
      rearSight.position.set(0, 0.066, 0.08);
      const triggerGuard = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.014, 0.036, 0.054)), this.steelMat);
      triggerGuard.position.set(0, -0.058, 0.02);
      g.add(frontSight, rearSight, triggerGuard);

      const grip = new THREE.Mesh(
        ensureUv2(new THREE.BoxGeometry(0.040, 0.118, 0.050)),
        skinFinish
          ? trimMat
          : itemId === 'lr300' || itemId === 'mp5' || itemId === 'm92_pistol'
            ? this.gloveMat
            : this.woodMat,
      );
      grip.position.set(0, -0.09, 0.08);
      grip.rotation.x = 0.25;
      g.add(grip);

      if (isLong && !isLauncher) {
        const defaultFurn = itemId === 'lr300' ? this.gloveMat : this.woodMat;
        const furnitureMat = skinFinish ? bodyMat : defaultFurn;
        const handguard = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.054, 0.056, 0.24)), furnitureMat);
        handguard.position.set(0, -0.004, -0.22);
        const stock = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.044, 0.085, 0.24)), furnitureMat);
        stock.position.set(0, -0.02, 0.25);
        g.add(handguard, stock);
      }

      if (itemId === 'assault_rifle' || itemId === 'lr300' || itemId === 'semi_auto_rifle' || isSmg) {
        const mag = new THREE.Mesh(
          ensureUv2(new THREE.BoxGeometry(0.035, 0.165, 0.062)),
          skinFinish
            ? itemAccentMat
            : itemId === 'lr300' || itemId === 'mp5'
              ? this.steelMat
              : this.accentMat,
        );
        mag.position.set(0, -0.12, -0.05);
        mag.rotation.x = itemId === 'assault_rifle' ? -0.34 : -0.18;
        this.removableMag = mag;
        g.add(mag);
      }

      if (itemId === 'bolt_sniper' || itemId === 'lr300') {
        const scopeLen = itemId === 'bolt_sniper' ? 0.29 : 0.14;
        const scope = new THREE.Mesh(
          ensureUv2(new THREE.CylinderGeometry(0.022, 0.020, scopeLen, 14)),
          skinFinish ? itemAccentMat : this.steelMat,
        );
        scope.rotation.x = Math.PI * 0.5;
        scope.position.set(0, 0.088, -0.02);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.018, 12), this.opticGlassMat);
        lens.position.set(0, 0.088, -0.02 + scopeLen * 0.5 + 0.002);
        g.add(scope, lens);
      }
      this.muzzleFlash.position.set(0, 0.025, -barrelLen - 0.14);
    }

    this.itemMount.add(g);
  }

  public setBowState(drawTarget: number, hasArrow: boolean) {
    this.bowDrawTarget = THREE.MathUtils.clamp(drawTarget, 0, 1);
    this.bowHasArrow = hasArrow;
  }

  public triggerBowRelease() {
    this.bowTwangTimer = 0.45;
    this.bowArrowHideTimer = 0.36;
    this.bowDrawAmount = 0;
    this.bowDrawTarget = 0;
    this.recoilOffset = Math.min(0.12, this.recoilOffset + 0.045);
  }

  public triggerBowQuickShot() {
    this.bowQuickShotTimer = 0.18;
    this.bowTwangTimer = 0.42;
    this.bowArrowHideTimer = 0.36;
    this.recoilOffset = Math.min(0.12, this.recoilOffset + 0.04);
  }

  public triggerSwing() {
    this.swingDuration = this.swingStyle === 'pickaxe' ? 0.34 : 0.27;
    this.swingTimer = this.swingDuration;
  }

  public triggerShoot(recoil = 0.05) {
    if (this.currentItemId === 'hunting_bow') {
      if (this.bowDrawAmount > 0.25) {
        this.triggerBowRelease();
      } else {
        this.triggerBowQuickShot();
      }
      return;
    }
    if (this.currentItemId === 'crossbow') {
      this.bowTwangTimer = 0.35;
      this.bowArrowHideTimer = 0.45;
    }
    this.recoilOffset = Math.min(0.14, this.recoilOffset + recoil);
    this.recoilRoll = (Math.random() - 0.5) * 0.08;
    if (this.currentItemId !== 'crossbow') {
      this.flashTimer = 0.055;
      this.muzzleFlash.visible = true;
      this.muzzleFlash.rotation.z = Math.random() * Math.PI;
    }
  }

  public triggerReload(duration = 1.2) {
    this.reloadDuration = Math.max(0.65, duration);
    this.reloadTimer = this.reloadDuration;
  }

  public triggerEquip() {
    this.equipTimer = 0.3;
  }

  public triggerInteract() {
    this.interactTimer = 0.22;
  }

  public triggerBuild() {
    this.buildTimer = 0.24;
  }

  public update(
    dt: number,
    speed: number,
    isAiming: boolean,
    onGround: boolean,
    freeLookYaw = 0,
    isSprinting = false,
  ) {
    if (speed > 0.4 && onGround) {
      this.bobPhase += dt * (speed > 6.5 ? 12.5 : 8);
    } else {
      this.bobPhase += dt * 1.5;
    }

    if (this.swingTimer > 0) this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (this.reloadTimer > 0) this.reloadTimer = Math.max(0, this.reloadTimer - dt);
    if (this.equipTimer > 0) this.equipTimer = Math.max(0, this.equipTimer - dt);
    if (this.interactTimer > 0) this.interactTimer = Math.max(0, this.interactTimer - dt);
    if (this.buildTimer > 0) this.buildTimer = Math.max(0, this.buildTimer - dt);
    if (this.bowTwangTimer > 0) this.bowTwangTimer = Math.max(0, this.bowTwangTimer - dt);
    if (this.bowQuickShotTimer > 0) this.bowQuickShotTimer = Math.max(0, this.bowQuickShotTimer - dt);
    if (this.bowArrowHideTimer > 0) this.bowArrowHideTimer = Math.max(0, this.bowArrowHideTimer - dt);
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      if (this.flashTimer <= 0) this.muzzleFlash.visible = false;
    }

    this.recoilOffset = THREE.MathUtils.damp(this.recoilOffset, 0, 15, dt);
    this.recoilRoll = THREE.MathUtils.damp(this.recoilRoll, 0, 14, dt);

    const isBow = this.currentItemId === 'hunting_bow';
    const isCrossbow = this.currentItemId === 'crossbow';

    // Smooth draw progression for bow
    if (isBow) {
      const target = this.bowQuickShotTimer > 0 ? Math.sin((this.bowQuickShotTimer / 0.18) * Math.PI) * 0.72 : this.bowDrawTarget;
      const rate = target > this.bowDrawAmount ? 7.5 : 16;
      this.bowDrawAmount = THREE.MathUtils.damp(this.bowDrawAmount, target, rate, dt);
    } else {
      this.bowDrawAmount = 0;
    }

    const bobAmp = speed > 0.4 ? (isAiming ? 0.004 : 0.016) : 0.003;
    const bobX = Math.cos(this.bobPhase * 0.5) * bobAmp;
    const bobY = Math.sin(this.bobPhase) * bobAmp;

    const equipFrac = this.equipTimer / 0.3;
    const equipDrop = equipFrac * equipFrac * 0.24;

    // Reload multi-stage animation (drop mag / rack shotgun pump)
    let reloadDrop = 0;
    let reloadTiltZ = 0;
    let reloadPitch = 0;
    if (this.reloadTimer > 0) {
      const p = 1 - this.reloadTimer / this.reloadDuration;
      const bell = Math.sin(p * Math.PI);
      reloadDrop = bell * 0.14;
      reloadTiltZ = bell * 0.42;
      reloadPitch = bell * -0.45;
      if (this.removableMag) {
        this.removableMag.position.y = -0.12 - (p > 0.15 && p < 0.72 ? Math.sin(((p - 0.15) / 0.57) * Math.PI) * 0.18 : 0);
      }
      if (this.shotgunPump) {
        this.shotgunPump.position.z = -0.3 + (p > 0.2 && p < 0.65 ? Math.sin(((p - 0.2) / 0.45) * Math.PI) * 0.09 : 0);
      }
    } else {
      if (this.removableMag) this.removableMag.position.y = -0.12;
      if (this.shotgunPump) this.shotgunPump.position.z = -0.3;
    }

    const interactReach = Math.sin((this.interactTimer / 0.22) * Math.PI) * -0.09;
    const buildPush = Math.sin((this.buildTimer / 0.24) * Math.PI) * -0.1;
    const sprintFrac = isSprinting && !isAiming && this.swingTimer <= 0 && this.bowDrawAmount < 0.1 ? 1 : 0;

    let swingPitch = 0;
    let swingRoll = 0;
    let swingYaw = 0;
    let swingFwd = 0;
    if (this.swingTimer > 0) {
      const u = 1 - this.swingTimer / this.swingDuration;
      const arc = Math.sin(u * Math.PI);
      if (this.swingStyle === 'pickaxe') {
        swingPitch = u < 0.35 ? (u / 0.35) * 0.55 : -Math.sin(((u - 0.35) / 0.65) * Math.PI) * 1.18;
        swingRoll = arc * 0.15;
        swingFwd = -arc * 0.08;
      } else if (this.swingStyle === 'stab') {
        swingFwd = -arc * 0.22;
        swingPitch = -arc * 0.18;
      } else {
        swingPitch = -arc * 0.92;
        swingRoll = arc * 0.48;
        swingYaw = arc * 0.28;
        swingFwd = -arc * 0.07;
      }
    }

    const freeSwayX = THREE.MathUtils.clamp(freeLookYaw * -0.035, -0.05, 0.05);

    if (isBow && this.bowRig) {
      // Rust-authentic Hunting Bow stance: angled across left-center at idle, snaps upright & centers during draw!
      const draw = this.bowDrawAmount;
      const bowIdleX = -0.10;
      const bowDrawX = -0.025;
      const bowIdleY = -0.14;
      const bowDrawY = -0.05;
      const bowIdleZ = -0.36;
      const bowDrawZ = -0.32;
      const breathTremor = draw > 0.85 ? Math.sin(this.bobPhase * 4.5) * 0.0025 : 0;

      const tx = THREE.MathUtils.lerp(bowIdleX, bowDrawX, draw) + bobX + freeSwayX + breathTremor;
      const ty = THREE.MathUtils.lerp(bowIdleY, bowDrawY, draw) + bobY - equipDrop - reloadDrop;
      const tz = THREE.MathUtils.lerp(bowIdleZ, bowDrawZ, draw) + this.recoilOffset + interactReach;

      this.itemMount.position.x = THREE.MathUtils.damp(this.itemMount.position.x, tx, 16, dt);
      this.itemMount.position.y = THREE.MathUtils.damp(this.itemMount.position.y, ty, 16, dt);
      this.itemMount.position.z = THREE.MathUtils.damp(this.itemMount.position.z, tz, 18, dt);

      const dPitch = THREE.MathUtils.lerp(-0.10, 0.0, draw) + this.recoilOffset * 1.4 - sprintFrac * 0.24;
      const dYaw = THREE.MathUtils.lerp(-0.22, -0.02, draw) + sprintFrac * 0.35 - equipFrac * 0.35;
      const dRoll = THREE.MathUtils.lerp(0.84, 0.22, draw) + reloadTiltZ; // tilted bow silhouette matching reference!

      this.itemMount.rotation.x = THREE.MathUtils.damp(this.itemMount.rotation.x, dPitch, 18, dt);
      this.itemMount.rotation.y = THREE.MathUtils.damp(this.itemMount.rotation.y, dYaw, 18, dt);
      this.itemMount.rotation.z = THREE.MathUtils.damp(this.itemMount.rotation.z, dRoll, 16, dt);

      // Flex upper/lower limbs proportionally to draw tension
      this.bowRig.upperLimbPivot.rotation.x = draw * 0.24;
      this.bowRig.lowerLimbPivot.rotation.x = -draw * 0.24;
      this.bowRig.bowGroup.updateMatrixWorld(true);

      // Compute tip positions in bowGroup local space and update flexing bowstring + arrow!
      _vTop.copy(this.bowRig.upperTipAnchor.getWorldPosition(_vTop));
      _vBot.copy(this.bowRig.lowerTipAnchor.getWorldPosition(_vBot));
      this.bowRig.bowGroup.worldToLocal(_vTop);
      this.bowRig.bowGroup.worldToLocal(_vBot);

      const twang = this.bowTwangTimer > 0 ? Math.sin(this.bowTwangTimer * 68) * (this.bowTwangTimer / 0.45) * 0.024 : 0;
      const pullZ = this.bowRig.baseNockZ + draw * this.bowRig.maxPullZ + twang;
      _vNock.set(0.018, this.bowRig.baseNockY, pullZ);
      updateDynamicStringGeometry(this.bowRig.stringGeo, _vTop, _vNock, _vBot);

      const showArrow = this.bowHasArrow && this.bowArrowHideTimer <= 0;
      this.bowRig.arrowGroup.visible = showArrow;
      if (showArrow) {
        this.bowRig.arrowGroup.position.set(0.018, this.bowRig.baseNockY, pullZ);
      }

      // Left arm wraps cleanly around bow riser grip in itemMount space
      this.leftArm.position.x = THREE.MathUtils.damp(this.leftArm.position.x, this.itemMount.position.x - 0.015, 18, dt);
      this.leftArm.position.y = THREE.MathUtils.damp(this.leftArm.position.y, this.itemMount.position.y - 0.025, 18, dt);
      this.leftArm.position.z = THREE.MathUtils.damp(this.leftArm.position.z, this.itemMount.position.z + 0.145, 18, dt);
      this.leftArm.rotation.x = THREE.MathUtils.damp(this.leftArm.rotation.x, 0.12, 16, dt);
      this.leftArm.rotation.y = THREE.MathUtils.damp(this.leftArm.rotation.y, 0.24 - draw * 0.12, 16, dt);
      this.leftArm.rotation.z = THREE.MathUtils.damp(this.leftArm.rotation.z, 0.45 - draw * 0.25, 16, dt);

      // Right arm reaches to nock / pulls string back toward camera!
      this.rightArm.position.x = THREE.MathUtils.damp(this.rightArm.position.x, 0.16 - draw * 0.04, 18, dt);
      this.rightArm.position.y = THREE.MathUtils.damp(this.rightArm.position.y, -0.22 + draw * 0.12 - equipDrop * 0.5, 18, dt);
      this.rightArm.position.z = THREE.MathUtils.damp(this.rightArm.position.z, -0.34 + draw * 0.26, 18, dt);
      this.rightArm.rotation.x = THREE.MathUtils.damp(this.rightArm.rotation.x, 0.08 + draw * 0.12, 16, dt);
      this.rightArm.rotation.y = THREE.MathUtils.damp(this.rightArm.rotation.y, 0.28, 16, dt);
      this.rightArm.rotation.z = THREE.MathUtils.damp(this.rightArm.rotation.z, -0.18, 16, dt);
    } else {
      if (isCrossbow && this.bowRig) {
        const cocked = this.bowArrowHideTimer <= 0 && this.reloadTimer <= 0;
        const twang = this.bowTwangTimer > 0 ? Math.sin(this.bowTwangTimer * 75) * (this.bowTwangTimer / 0.35) * 0.018 : 0;
        this.bowRig.upperLimbPivot.rotation.y = cocked ? -0.12 : 0.04;
        this.bowRig.lowerLimbPivot.rotation.y = cocked ? 0.12 : -0.04;
        this.bowRig.bowGroup.updateMatrixWorld(true);
        _vTop.copy(this.bowRig.upperTipAnchor.getWorldPosition(_vTop));
        _vBot.copy(this.bowRig.lowerTipAnchor.getWorldPosition(_vBot));
        this.bowRig.bowGroup.worldToLocal(_vTop);
        this.bowRig.bowGroup.worldToLocal(_vBot);
        _vNock.set(0, 0.056, (cocked ? -0.01 : -0.16) + twang);
        updateDynamicStringGeometry(this.bowRig.stringGeo, _vTop, _vNock, _vBot, 0.0022);
        this.bowRig.arrowGroup.visible = cocked && this.bowHasArrow;
      }

      const targetX = (isAiming ? 0.0 : 0.24 - sprintFrac * 0.05) + bobX + freeSwayX;
      const targetY = (isAiming ? -0.14 : -0.2 - sprintFrac * 0.05) + bobY - equipDrop - reloadDrop;
      const targetZ = (isAiming ? -0.38 : -0.5) + this.recoilOffset + interactReach + buildPush + swingFwd;

      this.itemMount.position.x = THREE.MathUtils.damp(this.itemMount.position.x, targetX, 14, dt);
      this.itemMount.position.y = THREE.MathUtils.damp(this.itemMount.position.y, targetY, 14, dt);
      this.itemMount.position.z = THREE.MathUtils.damp(this.itemMount.position.z, targetZ, 18, dt);

      const desiredPitch = swingPitch + this.recoilOffset * 1.8 + reloadPitch - sprintFrac * 0.18;
      const desiredYaw = swingYaw + sprintFrac * 0.45 - equipFrac * 0.35;
      const desiredRoll = swingRoll + reloadTiltZ + sprintFrac * 0.22 + this.recoilRoll;

      this.itemMount.rotation.x = THREE.MathUtils.damp(this.itemMount.rotation.x, desiredPitch, 18, dt);
      this.itemMount.rotation.y = THREE.MathUtils.damp(this.itemMount.rotation.y, desiredYaw, 16, dt);
      this.itemMount.rotation.z = THREE.MathUtils.damp(this.itemMount.rotation.z, desiredRoll, 16, dt);

      this.rightArm.position.x = THREE.MathUtils.damp(this.rightArm.position.x, isAiming ? 0.08 : 0.27, 14, dt);
      this.rightArm.position.y = THREE.MathUtils.damp(this.rightArm.position.y, -0.24 - equipDrop * 0.6 - reloadDrop * 0.5, 14, dt);
      this.rightArm.position.z = THREE.MathUtils.damp(this.rightArm.position.z, -0.34 + this.recoilOffset * 0.6, 14, dt);
      this.rightArm.rotation.x = THREE.MathUtils.damp(this.rightArm.rotation.x, 0.12 + swingPitch * 0.8 + this.recoilOffset, 16, dt);
      this.rightArm.rotation.y = THREE.MathUtils.damp(this.rightArm.rotation.y, -0.12, 16, dt);
      this.rightArm.rotation.z = THREE.MathUtils.damp(this.rightArm.rotation.z, 0.05, 16, dt);

      this.leftArm.position.x = THREE.MathUtils.damp(this.leftArm.position.x, isAiming ? -0.12 : -0.26, 14, dt);
      this.leftArm.position.y = THREE.MathUtils.damp(
        this.leftArm.position.y,
        -0.26 - reloadDrop * 0.8 + (this.interactTimer > 0 ? 0.08 : 0),
        14,
        dt,
      );
      this.leftArm.position.z = THREE.MathUtils.damp(this.leftArm.position.z, -0.35, 14, dt);
      this.leftArm.rotation.x = THREE.MathUtils.damp(this.leftArm.rotation.x, 0.15, 14, dt);
      this.leftArm.rotation.y = THREE.MathUtils.damp(this.leftArm.rotation.y, 0.35, 14, dt);
      this.leftArm.rotation.z = THREE.MathUtils.damp(this.leftArm.rotation.z, -0.1, 14, dt);
    }

    const rightCurl = isBow ? (this.bowDrawAmount > 0.1 ? -0.82 : -0.38) : this.currentItemId ? -0.68 : -0.22;
    for (let i = 1; i < this.rightParts.fingerGroups.length; i++) {
      this.rightParts.fingerGroups[i].rotation.x = THREE.MathUtils.damp(
        this.rightParts.fingerGroups[i].rotation.x,
        rightCurl,
        16,
        dt,
      );
    }
    const leftCurl = isBow ? -0.64 : this.currentItemId && !this.currentItemId.includes('rock') ? -0.52 : -0.2;
    for (let i = 1; i < this.leftParts.fingerGroups.length; i++) {
      this.leftParts.fingerGroups[i].rotation.x = THREE.MathUtils.damp(
        this.leftParts.fingerGroups[i].rotation.x,
        leftCurl,
        16,
        dt,
      );
    }
  }
}
