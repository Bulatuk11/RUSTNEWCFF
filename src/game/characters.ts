import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ensureUv2, type MaterialBank } from './materials.ts';
import { getSkinnedMaterial } from './skinTextures.ts';
import type { SkinFinishConfig } from '../shared/skins.ts';
import {
  DEFAULT_HAIR_STYLE,
  type CharacterModelId,
  type EquipmentAppearanceMap,
  type HairStyleId,
} from '../shared/types.ts';

export type CharacterSkinResolver = (skinId: string) => SkinFinishConfig | null;

interface CachedCharacterAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const assetCache = new Map<CharacterModelId, CachedCharacterAsset>();
const assetPromises = new Map<CharacterModelId, Promise<CachedCharacterAsset>>();
const gltfLoader = new GLTFLoader();

function fixLoadedMaterials(root: THREE.Object3D) {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (m && (m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const sm = m as THREE.MeshStandardMaterial;
          if (sm.map) {
            sm.map.colorSpace = THREE.SRGBColorSpace;
            sm.map.needsUpdate = true;
          }
          sm.needsUpdate = true;
        }
      }
    }
  });
}

export function loadCharacterAsset(id: CharacterModelId): Promise<CachedCharacterAsset> {
  const existing = assetCache.get(id);
  if (existing) return Promise.resolve(existing);

  const pending = assetPromises.get(id);
  if (pending) return pending;

  const url = `/assets/characters/${id}.glb`;
  const promise = new Promise<CachedCharacterAsset>((resolve, reject) => {
    gltfLoader.load(
      url,
      (gltf: GLTF) => {
        const scene = gltf.scene as THREE.Group;
        fixLoadedMaterials(scene);
        const entry: CachedCharacterAsset = {
          scene,
          animations: gltf.animations || [],
        };
        assetCache.set(id, entry);
        resolve(entry);
      },
      undefined,
      (err) => {
        assetPromises.delete(id);
        reject(err);
      },
    );
  });

  assetPromises.set(id, promise);
  return promise;
}

export function preloadAllCharacterAssets(): Promise<void> {
  return Promise.all([
    loadCharacterAsset('female_bald'),
    loadCharacterAsset('female_dark'),
    loadCharacterAsset('male_bearded'),
  ]).then(() => undefined);
}

export function getCachedCharacterAsset(id: CharacterModelId): CachedCharacterAsset | null {
  return assetCache.get(id) || null;
}

// =========================================================
// THIRD-PERSON HELD ITEM MESHES (attached to WeaponAttach bone)
// =========================================================
export function buildThirdPersonItemMesh(
  itemId: string,
  bank: MaterialBank,
  skinFinish?: SkinFinishConfig | null,
): THREE.Group {
  const g = new THREE.Group();
  const steel = skinFinish ? getSkinnedMaterial(skinFinish, 'primary') : bank.gunmetal;
  const dark = skinFinish ? getSkinnedMaterial(skinFinish, 'accent') : bank.darkSteel;
  const wood = skinFinish ? getSkinnedMaterial(skinFinish, 'primary') : bank.walnutWood;
  const stone = skinFinish ? getSkinnedMaterial(skinFinish, 'primary') : bank.rock;

  if (itemId === 'rock') {
    const m = new THREE.Mesh(ensureUv2(new THREE.DodecahedronGeometry(0.085, 1)), stone);
    m.position.set(0, 0, 0.03);
    m.castShadow = true;
    g.add(m);
    return g;
  }

  if (itemId === 'jackhammer') {
    const body = new THREE.Mesh(
      ensureUv2(new THREE.BoxGeometry(0.11, 0.14, 0.36)),
      skinFinish ? steel : bank.hazardYellow,
    );
    body.position.set(0, 0, 0.16);
    const bar = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 8)), dark);
    bar.rotation.z = Math.PI * 0.5;
    bar.position.set(0, 0.08, 0.05);
    const bit = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.026, 0.24, 6)), bank.gunmetal);
    bit.rotation.x = Math.PI * 0.5;
    bit.position.set(0, 0, 0.42);
    g.add(body, bar, bit);
    return g;
  }

  if (
    itemId.includes('hatchet') ||
    itemId.includes('pickaxe') ||
    itemId === 'hammer' ||
    itemId === 'salvaged_axe' ||
    itemId === 'salvaged_icepick'
  ) {
    const handle = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.017, 0.022, 0.56, 8)), wood);
    handle.rotation.x = Math.PI * 0.48;
    handle.position.set(0, 0, 0.24);
    handle.castShadow = true;
    g.add(handle);

    const headMat = skinFinish ? steel : itemId.includes('metal') || itemId.includes('salvaged') ? steel : stone;
    if (itemId.includes('pickaxe') || itemId === 'salvaged_icepick') {
      const tine = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.028, 0.22, 5)), headMat);
      tine.rotation.x = Math.PI;
      tine.position.set(0, -0.05, 0.48);
      const back = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.04, 0.11, 0.04)), dark);
      back.position.set(0, 0.05, 0.48);
      g.add(tine, back);
    } else if (itemId === 'hammer') {
      const head = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.11, 0.14, 0.09)), wood);
      head.position.set(0, 0, 0.46);
      g.add(head);
    } else {
      const blade = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.035, 0.13, 0.11)), headMat);
      blade.position.set(0, -0.05, 0.47);
      g.add(blade);
    }
    return g;
  }

  if (itemId === 'spear' || itemId === 'combat_knife' || itemId === 'bone_knife') {
    const len = itemId === 'spear' ? 1.15 : 0.28;
    const shaft = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.016, 0.018, len, 8)), wood);
    shaft.rotation.x = Math.PI * 0.5;
    shaft.position.set(0, 0, len * 0.36);
    const tip = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.026, 0.16, 4)), steel);
    tip.rotation.x = Math.PI * 0.5;
    tip.position.set(0, 0, len * 0.86);
    g.add(shaft, tip);
    return g;
  }

  if (itemId === 'hunting_bow') {
    const riser = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.026, 0.14, 0.038)), wood);
    riser.position.set(0, 0.04, 0.14);
    const uLimb = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.02, 0.34, 0.014)), wood);
    uLimb.position.set(0, 0.25, 0.17);
    uLimb.rotation.x = -0.26;
    const lLimb = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.02, 0.34, 0.014)), wood);
    lLimb.position.set(0, -0.17, 0.17);
    lLimb.rotation.x = 0.26;
    for (const yOff of [0.11, -0.03]) {
      const rope = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.022, 0.022, 0.045, 8)), bank.tarpCanvas);
      rope.position.set(0, yOff, 0.145);
      g.add(rope);
    }
    const bowStr = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.0025, 0.0025, 0.78, 5)), bank.tacticalFabric);
    bowStr.position.set(0, 0.04, 0.11);
    const arrow = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.004, 0.004, 0.56, 6)), wood);
    arrow.rotation.x = Math.PI * 0.5;
    arrow.position.set(0.015, 0.06, 0.32);
    g.add(riser, uLimb, lLimb, bowStr, arrow);
    return g;
  }

  if (itemId === 'crossbow') {
    const stock = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.042, 0.065, 0.48)), wood);
    stock.position.set(0, 0.01, 0.18);
    const prodL = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.24, 0.018, 0.022)), steel);
    prodL.position.set(-0.11, 0.03, 0.39);
    prodL.rotation.y = -0.24;
    const prodR = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.24, 0.018, 0.022)), steel);
    prodR.position.set(0.11, 0.03, 0.39);
    prodR.rotation.y = 0.24;
    const str = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.0025, 0.0025, 0.44, 5)), bank.tacticalFabric);
    str.rotation.z = Math.PI * 0.5;
    str.position.set(0, 0.03, 0.34);
    g.add(stock, prodL, prodR, str);
    return g;
  }

  if (
    itemId === 'building_plan' ||
    itemId === 'bandage' ||
    itemId === 'medkit' ||
    itemId === 'medical_syringe' ||
    itemId === 'c4_charge' ||
    itemId === 'satchel_charge'
  ) {
    const defaultMat =
      itemId === 'building_plan'
        ? bank.crateMilitary
        : itemId === 'medkit'
          ? bank.barrelRed
          : bank.traderCloth;
    const box = new THREE.Mesh(
      ensureUv2(new THREE.BoxGeometry(0.11, 0.08, 0.16)),
      skinFinish ? steel : defaultMat,
    );
    box.position.set(0, 0, 0.08);
    g.add(box);
    return g;
  }

  // Firearms (AK, LR300, Bolt, MP5, SAR, Shotgun, Pistol, Rocket Launcher)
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
  const barrelLen = isLauncher ? 0.78 : isLong ? 0.62 : isSmg ? 0.36 : 0.24;

  const receiver = new THREE.Mesh(
    ensureUv2(new THREE.BoxGeometry(0.052, isRevolver ? 0.068 : 0.088, isLauncher ? 0.76 : isLong || isSmg ? 0.32 : 0.21)),
    skinFinish ? steel : isLauncher ? bank.crateMilitary : steel,
  );
  receiver.position.set(0, 0.02, 0.14);
  receiver.castShadow = true;

  if (isRevolver) {
    const cyl = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.025, 0.025, 0.06, 6)), dark);
    cyl.rotation.x = Math.PI * 0.5;
    cyl.position.set(0, 0.02, 0.16);
    g.add(cyl);
  }

  const barrel = new THREE.Mesh(
    ensureUv2(new THREE.CylinderGeometry(isLauncher ? 0.04 : 0.014, isLauncher ? 0.042 : 0.016, barrelLen, 8)),
    skinFinish && !isLauncher ? bank.gunmetal : steel,
  );
  barrel.rotation.x = Math.PI * 0.5;
  barrel.position.set(0, 0.04, 0.18 + barrelLen * 0.45);
  barrel.castShadow = true;

  const grip = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.038, 0.11, 0.046)), dark);
  grip.position.set(0, -0.04, 0.05);
  grip.rotation.x = -0.22;

  g.add(receiver, barrel, grip);
  if (isLong && !isLauncher) {
    const stockMat = itemId === 'lr300' ? dark : wood;
    const stock = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.042, 0.075, 0.22)), stockMat);
    stock.position.set(0, 0.0, -0.08);
    const handguard = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.048, 0.048, 0.22)), stockMat);
    handguard.position.set(0, 0.01, 0.33);
    g.add(stock, handguard);
    if (itemId === 'assault_rifle' || itemId === 'lr300' || itemId === 'semi_auto_rifle') {
      const mag = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.032, 0.145, 0.055)), dark);
      mag.position.set(0, -0.08, 0.18);
      mag.rotation.x = itemId === 'assault_rifle' ? 0.32 : 0.18;
      g.add(mag);
    }
    if (itemId === 'bolt_sniper' || itemId === 'lr300') {
      const scope = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.018, 0.017, itemId === 'bolt_sniper' ? 0.26 : 0.13, 8)), dark);
      scope.rotation.x = Math.PI * 0.5;
      scope.position.set(0, 0.078, 0.15);
      g.add(scope);
    }
  } else if (isSmg) {
    const mag = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.03, 0.13, 0.045)), dark);
    mag.position.set(0, -0.075, 0.18);
    mag.rotation.x = 0.15;
    g.add(mag);
  }
  return g;
}

// =========================================================
// BONE-FITTED 3D CLOTHING & ARMOR LAYERING
// (Fits all 6 equippable armors cleanly onto rigged bones)
// =========================================================
interface ArmorAttachments {
  items: { bone: THREE.Object3D; node: THREE.Object3D }[];
  ownedMats: THREE.Material[];
  hideSwimwear: boolean;
  hideHair: boolean;
  hideBeard: boolean;
}

function attachArmorSet(
  armorItemId: string | null | undefined,
  bones: Map<string, THREE.Object3D>,
  isMale: boolean,
  heightScale: number,
  bank: MaterialBank,
  equipment?: EquipmentAppearanceMap | null,
  equippedSkins?: Record<string, string> | null,
  skinResolver?: CharacterSkinResolver | null,
): ArmorAttachments {
  const chestId = equipment?.chest ?? armorItemId ?? null;
  const headId = equipment?.head ?? null;
  const faceId = equipment?.face ?? null;
  const armsId = equipment?.arms ?? null;
  const glovesId = equipment?.gloves ?? null;
  const legsId = equipment?.legs ?? null;
  const feetId = equipment?.feet ?? null;
  const extraId = equipment?.extra ?? null;

  const result: ArmorAttachments = {
    items: [],
    ownedMats: [],
    hideSwimwear: false,
    hideHair: false,
    hideBeard: false,
  };
  if (!chestId && !headId && !faceId && !armsId && !glovesId && !legsId && !feetId && !extraId) {
    return result;
  }
  const activeArmor = chestId;

  const resolve = (id: string | null | undefined, variant: 'primary' | 'accent' = 'primary'): THREE.MeshStandardMaterial | null => {
    if (!id || !equippedSkins || !skinResolver) return null;
    const skinId = equippedSkins[id];
    if (!skinId) return null;
    const fin = skinResolver(skinId);
    return fin ? getSkinnedMaterial(fin, variant) : null;
  };

  const s = heightScale;
  const wx = isMale ? 1.07 : 0.92;
  const wz = isMale ? 1.04 : 0.94;

  const addToBone = (boneName: string, node: THREE.Object3D) => {
    const b = bones.get(boneName);
    if (!b) return;
    b.add(node);
    result.items.push({ bone: b, node });
  };

  // Shared armor palette materials with per-slot Workshop skin overrides
  const chestSkin = resolve(activeArmor, 'primary');
  const chestAccentSkin = resolve(activeArmor, 'accent');
  const burlapMat = resolve('burlap_clothes', 'primary') || chestSkin || bank.traderCloth;
  const burlapPantsMat = resolve(legsId || 'burlap_trousers', 'primary') || bank.pantsFabric;
  const woodArmorMat = resolve('wood_armor', 'primary') || chestSkin || bank.walnutWood;
  const metalMat = bank.darkSteel;
  const plateMat = chestSkin || bank.gunmetal;
  const heavyMat = chestSkin || bank.tiers.armored;
  const hazmatMat = chestSkin || bank.scientistSuit;
  const visorBlue = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0b4c6e,
    roughness: 0.18,
    metalness: 0.45,
  });
  const visorDark = new THREE.MeshStandardMaterial({
    color: 0x16191e,
    roughness: 0.22,
    metalness: 0.85,
  });
  result.ownedMats.push(visorBlue, visorDark);

  if (
    activeArmor === 'burlap_clothes' ||
    activeArmor === 'wood_armor' ||
    activeArmor === 'roadsign_armor' ||
    activeArmor === 'metal_chestplate'
  ) {
    // Under-clothing: pants + tunic when burlap or armor is worn
    result.hideSwimwear = true;

    const tunic = new THREE.Group();
    const chestCol = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.195 * wx, 0.175 * wx, 0.35 * s, 16)), burlapMat);
    chestCol.scale.set(1.06, 1, 0.74 * wz);
    chestCol.position.set(0, 0.02 * s, 0.005);
    chestCol.castShadow = true;
    tunic.add(chestCol);
    addToBone('Chest', tunic);

    const waistShirt = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.174 * wx, 0.182 * wx, 0.25 * s, 16)), burlapMat);
    waistShirt.scale.set(1.04, 1, 0.76 * wz);
    waistShirt.position.set(0, 0.05 * s, 0);
    waistShirt.castShadow = true;
    addToBone('Spine', waistShirt);

    const pelvisPants = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.182 * wx, 0.145 * wx, 0.22 * s, 16)), burlapPantsMat);
    pelvisPants.scale.set(1.04, 1, 0.80 * wz);
    pelvisPants.position.set(0, -0.02 * s, 0);
    addToBone('Hips', pelvisPants);

    for (const side of ['Left', 'Right'] as const) {
      const sSign = side === 'Left' ? 1 : -1;
      const thigh = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.104 * wx, 0.080 * wx, 0.42 * s, 12)), burlapPantsMat);
      thigh.scale.set(1.0, 1, 1.08);
      thigh.position.set(sSign * 0.011, -0.195 * s, 0.003);
      thigh.rotation.z = sSign * 0.055;
      thigh.castShadow = true;
      addToBone(`${side}UpLeg`, thigh);

      const shin = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.078 * wx, 0.062 * wx, 0.40 * s, 12)), burlapPantsMat);
      shin.scale.set(1.0, 1, 1.12);
      shin.position.set(sSign * 0.010, -0.195 * s, -0.006);
      shin.rotation.z = sSign * 0.05;
      addToBone(`${side}Leg`, shin);

      const sleeve = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.068 * wx, 0.055 * wx, 0.27 * s, 12)), burlapMat);
      sleeve.position.set(sSign * 0.016, -0.125 * s, 0);
      sleeve.rotation.z = sSign * 0.14;
      addToBone(`${side}UpperArm`, sleeve);

      const wrapBoot = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.108, 0.082, 0.23)), bank.crateWood);
      wrapBoot.position.set(0, -0.042 * s, 0.045);
      addToBone(`${side}Foot`, wrapBoot);
    }

    if (activeArmor === 'wood_armor') {
      const cuirass = new THREE.Group();
      const frontPlate = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.30 * wx, 0.29 * s, 0.048)), woodArmorMat);
      frontPlate.position.set(0, 0.01 * s, 0.122 * wz);
      frontPlate.castShadow = true;
      const backPlate = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.29 * wx, 0.28 * s, 0.044)), woodArmorMat);
      backPlate.position.set(0, 0.01 * s, -0.112 * wz);
      const strapL = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.045, 0.08, 0.25 * wz)), chestAccentSkin || metalMat);
      strapL.position.set(-0.11 * wx, 0.14 * s, 0);
      const strapR = strapL.clone();
      strapR.position.x = 0.11 * wx;
      cuirass.add(frontPlate, backPlate, strapL, strapR);
      addToBone('Chest', cuirass);

      for (const side of ['Left', 'Right'] as const) {
        const sSign = side === 'Left' ? 1 : -1;
        const shinGuard = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.125, 0.28 * s, 0.12)), woodArmorMat);
        shinGuard.position.set(sSign * 0.010, -0.175 * s, 0.02);
        addToBone(`${side}Leg`, shinGuard);
      }
    } else if (activeArmor === 'roadsign_armor') {
      const signChest = new THREE.Group();
      const frontSign = new THREE.Mesh(
        ensureUv2(new THREE.CylinderGeometry(0.185 * wx, 0.185 * wx, 0.036, 6)),
        chestSkin || bank.barrelRed,
      );
      frontSign.rotation.x = Math.PI * 0.5;
      frontSign.position.set(0, -0.01 * s, 0.132 * wz);
      frontSign.castShadow = true;
      const backSign = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.28 * wx, 0.28 * s, 0.036)), plateMat);
      backSign.position.set(0, 0.0, -0.122 * wz);
      const belt = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.185 * wx, 0.185 * wx, 0.075, 14)), chestAccentSkin || metalMat);
      belt.scale.set(1.06, 1, 0.80 * wz);
      belt.position.set(0, -0.16 * s, 0);
      signChest.add(frontSign, backSign, belt);
      addToBone('Chest', signChest);

      const kilt = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.186 * wx, 0.212 * wx, 0.20 * s, 12)), plateMat);
      kilt.scale.set(1.06, 1, 0.82 * wz);
      kilt.position.set(0, -0.015 * s, 0);
      addToBone('Hips', kilt);

      for (const side of ['Left', 'Right'] as const) {
        const sSign = side === 'Left' ? 1 : -1;
        const pauldron = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.092, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55)), plateMat);
        pauldron.rotation.z = sSign * -0.45;
        pauldron.position.set(sSign * 0.018, 0.02, 0);
        addToBone(`${side}UpperArm`, pauldron);
      }

      // Coffee-can helmet (sized so crown hair doesn't poke through the rim)
      const bucket = new THREE.Group();
      const dome = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.126, 0.130, 0.175, 16)), metalMat);
      dome.position.set(0, 0.125, 0.008);
      const rim = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.25, 0.042, 0.045)), chestAccentSkin || bank.barrelRed);
      rim.position.set(0, 0.09, 0.128);
      bucket.add(dome, rim);
      addToBone('Head', bucket);
    } else if (activeArmor === 'metal_chestplate') {
      const chest = new THREE.Group();
      const plateF = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.33 * wx, 0.31 * s, 0.055)), plateMat);
      plateF.position.set(0, 0.02 * s, 0.132 * wz);
      plateF.castShadow = true;
      const plateB = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.31 * wx, 0.30 * s, 0.045)), plateMat);
      plateB.position.set(0, 0.02 * s, -0.122 * wz);
      const collar = new THREE.Mesh(ensureUv2(new THREE.TorusGeometry(0.112 * wx, 0.024, 8, 14)), chestAccentSkin || metalMat);
      collar.rotation.x = Math.PI * 0.5;
      collar.position.set(0, 0.17 * s, 0);
      chest.add(plateF, plateB, collar);
      addToBone('Chest', chest);

      for (const side of ['Left', 'Right'] as const) {
        const sSign = side === 'Left' ? 1 : -1;
        const shoulderPlate = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.098, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6)), plateMat);
        shoulderPlate.rotation.z = sSign * -0.5;
        shoulderPlate.position.set(sSign * 0.02, 0.015, 0);
        addToBone(`${side}UpperArm`, shoulderPlate);

        const vambrace = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.056, 0.045, 0.19 * s, 10)), chestAccentSkin || metalMat);
        vambrace.position.set(sSign * 0.012, -0.11 * s, 0.012);
        addToBone(`${side}Forearm`, vambrace);
      }

      // Metal Facemask
      const mask = new THREE.Group();
      const faceplate = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.118, 0.110, 0.185, 14, 1, false, -0.95, 1.9)), plateMat);
      faceplate.position.set(0, 0.08, 0.014);
      const eyeSlit = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.14, 0.024, 0.04)), visorDark);
      eyeSlit.position.set(0, 0.10, 0.11);
      mask.add(faceplate, eyeSlit);
      addToBone('Head', mask);
    }
    if (extraId === 'tactical_backpack') {
      const bpMat = resolve('tactical_backpack', 'primary') || bank.tacticalFabric;
      const bpFlapMat = resolve('tactical_backpack', 'accent') || metalMat;
      const pack = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.28 * wx, 0.34 * s, 0.15)), bpMat);
      pack.position.set(0, 0.01 * s, -0.17 * wz);
      pack.castShadow = true;
      const flap = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.26 * wx, 0.1, 0.165)), bpFlapMat);
      flap.position.set(0, 0.13 * s, -0.175 * wz);
      addToBone('Chest', pack);
      addToBone('Chest', flap);
    }
    return result;
  }

  if (activeArmor === 'heavy_armor' || activeArmor === 'hazmat_suit') {
    result.hideSwimwear = true;
    result.hideHair = true;
    result.hideBeard = true;

    const mainMat = activeArmor === 'hazmat_suit' ? hazmatMat : heavyMat;
    const accentMat = chestAccentSkin || (activeArmor === 'hazmat_suit' ? bank.barrelRed : metalMat);
    const visorMat = activeArmor === 'hazmat_suit' ? visorBlue : visorDark;
    const radScale = activeArmor === 'heavy_armor' ? 1.15 : 1.07;

    const torso = new THREE.Group();
    const chestShell = new THREE.Mesh(
      ensureUv2(new THREE.CylinderGeometry(0.205 * wx * radScale, 0.18 * wx * radScale, 0.36 * s, 16)),
      mainMat,
    );
    chestShell.scale.set(1.06, 1, 0.78 * wz);
    chestShell.position.set(0, 0.01 * s, 0.005);
    chestShell.castShadow = true;
    torso.add(chestShell);

    const pack = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.24 * wx, 0.28 * s, 0.11)), accentMat);
    pack.position.set(0, 0.02 * s, -0.155 * wz);
    pack.castShadow = true;
    torso.add(pack);
    addToBone('Chest', torso);

    const midShell = new THREE.Mesh(
      ensureUv2(new THREE.CylinderGeometry(0.178 * wx * radScale, 0.185 * wx * radScale, 0.25 * s, 14)),
      mainMat,
    );
    midShell.scale.set(1.05, 1, 0.8 * wz);
    midShell.position.set(0, 0.05 * s, 0);
    addToBone('Spine', midShell);

    const hipShell = new THREE.Mesh(
      ensureUv2(new THREE.CylinderGeometry(0.186 * wx * radScale, 0.15 * wx * radScale, 0.22 * s, 14)),
      mainMat,
    );
    hipShell.scale.set(1.05, 1, 0.82 * wz);
    hipShell.position.set(0, -0.02 * s, 0);
    addToBone('Hips', hipShell);

    for (const side of ['Left', 'Right'] as const) {
      const sSign = side === 'Left' ? 1 : -1;
      const uArm = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.072 * wx * radScale, 0.058 * wx * radScale, 0.28 * s, 10)), mainMat);
      uArm.position.set(sSign * 0.016, -0.125 * s, 0);
      uArm.rotation.z = sSign * 0.14;
      addToBone(`${side}UpperArm`, uArm);

      if (activeArmor === 'heavy_armor') {
        const pauldron = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.15, 0.13, 0.16)), accentMat);
        pauldron.rotation.z = sSign * -0.25;
        pauldron.position.set(sSign * 0.02, -0.02, 0);
        addToBone(`${side}UpperArm`, pauldron);
      }

      const fArm = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.058 * wx * radScale, 0.048 * wx * radScale, 0.25 * s, 10)), mainMat);
      fArm.position.set(sSign * 0.014, -0.11 * s, 0.012);
      addToBone(`${side}Forearm`, fArm);

      const glove = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.08, 0.095, 0.085)), accentMat);
      glove.position.set(0, -0.045 * s, 0.008);
      addToBone(`${side}Hand`, glove);

      const thigh = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.106 * wx * radScale, 0.084 * wx * radScale, 0.42 * s, 12)), mainMat);
      thigh.scale.set(1.0, 1, 1.08);
      thigh.position.set(sSign * 0.011, -0.195 * s, 0.003);
      thigh.rotation.z = sSign * 0.055;
      addToBone(`${side}UpLeg`, thigh);

      const shin = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.080 * wx * radScale, 0.065 * wx * radScale, 0.40 * s, 12)), mainMat);
      shin.scale.set(1.0, 1, 1.12);
      shin.position.set(sSign * 0.010, -0.195 * s, -0.006);
      shin.rotation.z = sSign * 0.05;
      addToBone(`${side}Leg`, shin);

      const boot = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.118, 0.098, 0.25)), accentMat);
      boot.position.set(0, -0.04 * s, 0.05);
      addToBone(`${side}Foot`, boot);
    }

    // Sealed Hood / Heavy Helmet over Head bone
    const helm = new THREE.Group();
    const hood = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.135 * radScale, 16, 14)), mainMat);
    hood.scale.set(0.95, 1.06, 1.04);
    hood.position.set(0, 0.095 * s, 0.005);
    hood.castShadow = true;
    const visor = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.16, 0.075, 0.07)), visorMat);
    visor.position.set(0, 0.105 * s, 0.115 * radScale);
    helm.add(hood, visor);
    if (activeArmor === 'hazmat_suit') {
      const resp = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.036, 0.042, 0.06, 10)), accentMat);
      resp.rotation.x = Math.PI * 0.42;
      resp.position.set(0, 0.025 * s, 0.13);
      helm.add(resp);
    }
    addToBone('Head', helm);
  }

  // Standalone modular equipment slots (when not covered by Hazmat/Heavy full suit)
  const isFullSuit = activeArmor === 'hazmat_suit' || activeArmor === 'heavy_armor';

  if (headId && !isFullSuit) {
    const hPrimary = resolve(headId, 'primary');
    const hAccent = resolve(headId, 'accent');
    if (headId === 'burlap_headwrap') {
      result.hideHair = true;
      const wrap = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.132, 14, 12)), hPrimary || burlapMat);
      wrap.scale.set(0.96, 1.05, 1.02);
      wrap.position.set(0, 0.1 * s, 0.004);
      addToBone('Head', wrap);
    } else if (headId === 'coffee_can_helmet') {
      result.hideHair = true;
      const dome = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.13, 0.138, 0.17, 14)), hPrimary || plateMat);
      dome.position.set(0, 0.155 * s, 0);
      dome.castShadow = true;
      const rim = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.145, 0.145, 0.03, 14)), hAccent || metalMat);
      rim.position.set(0, 0.085 * s, 0);
      addToBone('Head', dome);
      addToBone('Head', rim);
    } else if (headId === 'metal_facemask') {
      result.hideHair = true;
      const cap = new THREE.Mesh(ensureUv2(new THREE.SphereGeometry(0.134, 14, 12)), hAccent || heavyMat);
      cap.position.set(0, 0.12 * s, 0);
      const mask = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.175, 0.15, 0.08)), hPrimary || metalMat);
      mask.position.set(0, 0.08 * s, 0.1);
      const visor = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.14, 0.035, 0.09)), visorDark);
      visor.position.set(0, 0.105 * s, 0.11);
      addToBone('Head', cap);
      addToBone('Head', mask);
      addToBone('Head', visor);
    }
  }

  if (faceId && !isFullSuit) {
    const fPrimary = resolve(faceId, 'primary');
    const fAccent = resolve(faceId, 'accent');
    if (faceId === 'bandana_mask') {
      const clothMask = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.11, 0.095, 0.1, 12)), fPrimary || bank.barrelRed);
      clothMask.position.set(0, 0.025 * s, 0.04);
      addToBone('Head', clothMask);
    } else if (faceId === 'respirator_mask') {
      const respBody = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.13, 0.085, 0.09)), fPrimary || metalMat);
      respBody.position.set(0, 0.035 * s, 0.105);
      const filter = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.038, 0.042, 0.055, 10)), fAccent || hazmatMat);
      filter.rotation.x = Math.PI * 0.45;
      filter.position.set(0, 0.015 * s, 0.145);
      const goggles = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.145, 0.048, 0.06)), visorBlue);
      goggles.position.set(0, 0.1 * s, 0.105);
      addToBone('Head', respBody);
      addToBone('Head', filter);
      addToBone('Head', goggles);
    }
  }

  if (armsId && !isFullSuit) {
    const aPrimary = resolve(armsId, 'primary');
    const aAccent = resolve(armsId, 'accent');
    for (const side of ['Left', 'Right'] as const) {
      const sSign = side === 'Left' ? 1 : -1;
      const brace = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.064 * wx, 0.052 * wx, 0.22 * s, 10)), aPrimary || woodArmorMat);
      brace.position.set(sSign * 0.014, -0.11 * s, 0.01);
      addToBone(`${side}Forearm`, brace);
      const cuff = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.072 * wx, 0.062 * wx, 0.14 * s, 10)), aAccent || metalMat);
      cuff.position.set(sSign * 0.016, -0.14 * s, 0);
      addToBone(`${side}UpperArm`, cuff);
    }
  }

  if (glovesId && !isFullSuit) {
    const gPrimary = resolve(glovesId, 'primary');
    for (const side of ['Left', 'Right'] as const) {
      const glove = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.082, 0.096, 0.088)), gPrimary || metalMat);
      glove.position.set(0, -0.046 * s, 0.008);
      addToBone(`${side}Hand`, glove);
    }
  }

  if (legsId && !isFullSuit) {
    const lPrimary = resolve(legsId, 'primary');
    const lAccent = resolve(legsId, 'accent');
    result.hideSwimwear = true;
    const pelMat = lPrimary || (legsId === 'roadsign_kilt' ? plateMat : burlapPantsMat);
    const hipMesh = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.184 * wx, 0.15 * wx, 0.23 * s, 14)), pelMat);
    hipMesh.scale.set(1.05, 1, 0.82 * wz);
    hipMesh.position.set(0, -0.02 * s, 0);
    addToBone('Hips', hipMesh);

    for (const side of ['Left', 'Right'] as const) {
      const sSign = side === 'Left' ? 1 : -1;
      const legMat = legsId === 'burlap_trousers' && lPrimary ? lPrimary : burlapPantsMat;
      const th = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.106 * wx, 0.084 * wx, 0.42 * s, 12)), legMat);
      th.position.set(sSign * 0.011, -0.195 * s, 0.003);
      th.rotation.z = sSign * 0.055;
      addToBone(`${side}UpLeg`, th);
      const sh = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.08 * wx, 0.064 * wx, 0.4 * s, 12)), legMat);
      sh.position.set(sSign * 0.01, -0.195 * s, -0.006);
      sh.rotation.z = sSign * 0.05;
      addToBone(`${side}Leg`, sh);

      if (legsId === 'roadsign_kilt') {
        const kiltPlate = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.145, 0.24 * s, 0.045)), lAccent || lPrimary || bank.barrelRed);
        kiltPlate.position.set(sSign * 0.045, -0.14 * s, 0.11);
        addToBone(`${side}UpLeg`, kiltPlate);
      }
    }
  }

  if (feetId && !isFullSuit) {
    const fPrimary = resolve(feetId, 'primary');
    for (const side of ['Left', 'Right'] as const) {
      const boot = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.122, 0.115, 0.255)), fPrimary || woodArmorMat);
      boot.position.set(0, -0.036 * s, 0.048);
      boot.castShadow = true;
      addToBone(`${side}Foot`, boot);
    }
  }

  if (extraId === 'tactical_backpack') {
    const bpMat = resolve('tactical_backpack', 'primary') || bank.tacticalFabric;
    const bpFlapMat = resolve('tactical_backpack', 'accent') || metalMat;
    const pack = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.28 * wx, 0.34 * s, 0.15)), bpMat);
    pack.position.set(0, 0.01 * s, -0.17 * wz);
    pack.castShadow = true;
    const flap = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.26 * wx, 0.1, 0.165)), bpFlapMat);
    flap.position.set(0, 0.13 * s, -0.175 * wz);
    addToBone('Chest', pack);
    addToBone('Chest', flap);
  }

  return result;
}

// =========================================================
// LIVE CHARACTER RIG CONTROLLER (Skeleton + Mixer + Armor + Held Weapon)
// =========================================================
export interface CharacterUpdateState {
  dt: number;
  moveSpeed: number;
  crouching: boolean;
  swimming: boolean;
  onGround?: boolean;
  verticalSpeed?: number;
  headYawOffset?: number;
  headPitch?: number;
  alive: boolean;
  hairStyle?: HairStyleId;
  heldItemId: string | null;
  armorItemId: string | null;
  equipment?: EquipmentAppearanceMap;
  equippedSkins?: Record<string, string>;
  skinResolver?: CharacterSkinResolver | null;
  lastActionTime: number;
  lastActionType: 'swing' | 'shoot' | 'none';
  lastHitTime?: number;
  isAiming?: boolean;
}

function buildCustomHairNode(
  hairStyle: HairStyleId,
  charId: CharacterModelId,
  heightScale: number,
): { node: THREE.Group; mat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const hairHex = charId === 'female_dark' ? 0x201917 : charId === 'male_bearded' ? 0x32231b : 0x473326;
  const mat = new THREE.MeshStandardMaterial({
    color: hairHex,
    roughness: 0.62,
    metalness: 0.04,
  });
  const s = heightScale;
  const wScale = charId === 'male_bearded' ? 1.07 : 1.0;

  if (hairStyle === 'short_crop') {
    const cap = new THREE.Mesh(
      ensureUv2(new THREE.SphereGeometry(0.094 * wScale, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      mat,
    );
    cap.scale.set(0.95, 0.92, 1.15);
    cap.position.set(0, 0.194 * s, -0.012);
    cap.rotation.x = -0.22;
    cap.castShadow = true;
    group.add(cap);

    // Textured fringe tufts along brow hairline
    for (let i = -3; i <= 3; i++) {
      const tuft = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.016, 0.042, 6)), mat);
      tuft.position.set(i * 0.019, 0.225 * s, 0.068 - Math.abs(i) * 0.008);
      tuft.rotation.set(Math.PI * 0.62, 0, -i * 0.12);
      group.add(tuft);
    }
  } else if (hairStyle === 'layered') {
    const crown = new THREE.Mesh(
      ensureUv2(new THREE.SphereGeometry(0.098 * wScale, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62)),
      mat,
    );
    crown.scale.set(0.98, 0.98, 1.18);
    crown.position.set(0, 0.192 * s, -0.014);
    crown.rotation.x = -0.26;
    crown.castShadow = true;
    group.add(crown);

    // Side & back layered locks draping past nape
    for (let i = -4; i <= 4; i++) {
      const ang = Math.PI + i * 0.34;
      const len = 0.13 + (4 - Math.abs(i)) * 0.014;
      const lock = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.019, 0.011, len, 7)), mat);
      lock.position.set(Math.sin(ang) * 0.082 * wScale, 0.135 * s, Math.cos(ang) * 0.095 - 0.01);
      lock.rotation.x = 0.18;
      lock.rotation.z = -Math.sin(ang) * 0.15;
      lock.castShadow = true;
      group.add(lock);
    }
  } else if (hairStyle === 'ponytail') {
    const scalp = new THREE.Mesh(
      ensureUv2(new THREE.SphereGeometry(0.092 * wScale, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54)),
      mat,
    );
    scalp.scale.set(0.95, 0.92, 1.14);
    scalp.position.set(0, 0.194 * s, -0.012);
    scalp.rotation.x = -0.24;
    group.add(scalp);

    const tie = new THREE.Mesh(
      ensureUv2(new THREE.TorusGeometry(0.022, 0.006, 6, 12)),
      new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 }),
    );
    tie.position.set(0, 0.175 * s, -0.112);
    group.add(tie);

    const tailUpper = new THREE.Mesh(ensureUv2(new THREE.CylinderGeometry(0.022, 0.026, 0.11, 8)), mat);
    tailUpper.position.set(0, 0.132 * s, -0.132);
    tailUpper.rotation.x = 0.42;
    tailUpper.castShadow = true;
    const tailTip = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.026, 0.11, 8)), mat);
    tailTip.position.set(0, 0.042 * s, -0.155);
    tailTip.rotation.x = Math.PI - 0.12;
    tailTip.castShadow = true;
    group.add(tailUpper, tailTip);
  } else if (hairStyle === 'mohawk') {
    const baseStrip = new THREE.Mesh(ensureUv2(new THREE.BoxGeometry(0.036, 0.035, 0.17)), mat);
    baseStrip.position.set(0, 0.258 * s, -0.012);
    baseStrip.rotation.x = -0.18;
    group.add(baseStrip);
    for (let i = 0; i < 6; i++) {
      const f = i / 5;
      const spike = new THREE.Mesh(ensureUv2(new THREE.ConeGeometry(0.018, 0.068 - f * 0.012, 6)), mat);
      const ang = -0.35 + f * 1.35;
      spike.position.set(0, 0.255 * s + Math.cos(ang) * 0.038, 0.055 - f * 0.145);
      spike.rotation.x = -ang * 0.85;
      spike.castShadow = true;
      group.add(spike);
    }
  }
  return { node: group, mat };
}

export class CharacterRigInstance {
  public readonly root = new THREE.Group();
  public readonly characterId: CharacterModelId;
  private modelRoot: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private currentBaseClip = 'Idle';

  private bones = new Map<string, THREE.Object3D>();
  private swimwearMesh: THREE.Object3D | null = null;
  private hairMesh: THREE.Object3D | null = null;
  private beardMesh: THREE.Object3D | null = null;
  private customHairNode: THREE.Group | null = null;
  private customHairMat: THREE.MeshStandardMaterial | null = null;
  private currentHairStyle: HairStyleId = DEFAULT_HAIR_STYLE;
  private hideHairByArmor = false;

  private weaponAttachBone: THREE.Object3D | null = null;
  private heldNode: THREE.Object3D | null = null;
  private currentHeldId: string | null = null;
  private currentHeldSkinKey = '';

  private armorAttachments: ArmorAttachments | null = null;
  private currentArmorId: string | null = null;
  private currentEquipmentMap: EquipmentAppearanceMap | undefined = undefined;
  private currentEquipKey = '';
  private currentSkins: Record<string, string> | undefined = undefined;
  private skinResolver: CharacterSkinResolver | null = null;

  private lastTriggeredActionAt = 0;
  private lastTriggeredHitAt = 0;
  private wasAlive = true;

  private curHeadYaw = 0;
  private curHeadPitch = 0;

  private readonly isMale: boolean;
  private readonly heightScale: number;

  constructor(characterId: CharacterModelId, private bank: MaterialBank) {
    this.characterId = characterId;
    this.isMale = characterId === 'male_bearded';
    this.heightScale = characterId === 'male_bearded' ? 1.055 : characterId === 'female_dark' ? 0.995 : 1.0;

    const cached = getCachedCharacterAsset(characterId);
    if (cached) {
      this.modelRoot = SkeletonUtils.clone(cached.scene);
      fixLoadedMaterials(this.modelRoot);
      this.root.add(this.modelRoot);
      this.mixer = new THREE.AnimationMixer(this.modelRoot);

      this.modelRoot.traverse((obj) => {
        if ((obj as THREE.Bone).isBone || obj.name === 'WeaponAttach') {
          this.bones.set(obj.name, obj);
        }
        if (obj.name === 'Swimwear') this.swimwearMesh = obj;
        if (obj.name === 'Hair') this.hairMesh = obj;
        if (obj.name === 'Beard') this.beardMesh = obj;
        if (obj.name === 'WeaponAttach') this.weaponAttachBone = obj;
      });

      for (const clip of cached.animations) {
        const action = this.mixer.clipAction(clip);
        if (clip.name === 'Death') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        } else if (clip.name === 'Shoot' || clip.name === 'Harvest' || clip.name === 'Hit') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = false;
        }
        this.actions.set(clip.name, action);
      }

      const idle = this.actions.get('Idle');
      if (idle) {
        idle.play();
      }
    } else {
      // Async fallback if asset wasn't preloaded yet (replaced seamlessly once promise resolves)
      this.modelRoot = new THREE.Group();
      this.root.add(this.modelRoot);
      this.mixer = new THREE.AnimationMixer(this.modelRoot);
      loadCharacterAsset(characterId).then((loaded) => {
        if (this.modelRoot.parent !== this.root) return;
        this.root.remove(this.modelRoot);
        this.modelRoot = SkeletonUtils.clone(loaded.scene);
        fixLoadedMaterials(this.modelRoot);
        this.root.add(this.modelRoot);
        this.mixer = new THREE.AnimationMixer(this.modelRoot);
        this.bones.clear();
        this.actions.clear();
        this.modelRoot.traverse((obj) => {
          if ((obj as THREE.Bone).isBone || obj.name === 'WeaponAttach') {
            this.bones.set(obj.name, obj);
          }
          if (obj.name === 'Swimwear') this.swimwearMesh = obj;
          if (obj.name === 'Hair') this.hairMesh = obj;
          if (obj.name === 'Beard') this.beardMesh = obj;
          if (obj.name === 'WeaponAttach') this.weaponAttachBone = obj;
        });
        for (const clip of loaded.animations) {
          const action = this.mixer.clipAction(clip);
          if (clip.name === 'Death') {
            action.setLoop(THREE.LoopOnce, 1);
            action.clampWhenFinished = true;
          } else if (clip.name === 'Shoot' || clip.name === 'Harvest' || clip.name === 'Hit') {
            action.setLoop(THREE.LoopOnce, 1);
          }
          this.actions.set(clip.name, action);
        }
        this.actions.get(this.currentBaseClip)?.play();
        const savedHair = this.currentHairStyle;
        this.currentHairStyle = '__reapply__' as HairStyleId;
        this.setHairStyle(savedHair);
        const savedArmor = this.currentArmorId;
        const savedEq = this.currentEquipmentMap;
        this.currentEquipKey = '__reapply__';
        this.setArmor(savedArmor, savedEq);
        const savedHeld = this.currentHeldId;
        this.currentHeldId = '__reapply__';
        this.setHeldItem(savedHeld);
      });
    }
  }

  public setHairStyle(style: HairStyleId) {
    if (this.currentHairStyle !== style) {
      this.currentHairStyle = style;
      if (this.customHairNode) {
        this.customHairNode.parent?.remove(this.customHairNode);
        this.customHairNode.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
        });
        this.customHairNode = null;
      }
      if (this.customHairMat) {
        this.customHairMat.dispose();
        this.customHairMat = null;
      }
      const headBone = this.bones.get('Head');
      if (headBone && style !== 'default' && style !== 'bald') {
        const built = buildCustomHairNode(style, this.characterId, this.heightScale);
        this.customHairNode = built.node;
        this.customHairMat = built.mat;
        headBone.add(this.customHairNode);
      }
    }
    this.syncHairVisibility();
  }

  private syncHairVisibility() {
    if (this.hairMesh) {
      this.hairMesh.visible = !this.hideHairByArmor && this.currentHairStyle === 'default';
    }
    if (this.customHairNode) {
      this.customHairNode.visible =
        !this.hideHairByArmor && this.currentHairStyle !== 'default' && this.currentHairStyle !== 'bald';
    }
  }

  public setBank(bank: MaterialBank) {
    this.bank = bank;
    const savedArmor = this.currentArmorId;
    const savedEq = this.currentEquipmentMap;
    this.currentEquipKey = '__reapply__';
    this.setArmor(savedArmor, savedEq);
    const savedHeld = this.currentHeldId;
    this.currentHeldId = '__reapply__';
    this.setHeldItem(savedHeld);
  }

  public setArmor(
    armorItemId: string | null,
    equipment?: EquipmentAppearanceMap,
    equippedSkins?: Record<string, string>,
    skinResolver?: CharacterSkinResolver | null,
  ) {
    if (skinResolver !== undefined) this.skinResolver = skinResolver;
    const skins = equippedSkins ?? this.currentSkins;
    const eqSkinSig = skins
      ? [
          equipment?.chest || armorItemId ? skins[equipment?.chest || armorItemId || ''] || '' : '',
          equipment?.head ? skins[equipment.head] || '' : '',
          equipment?.face ? skins[equipment.face] || '' : '',
          equipment?.arms ? skins[equipment.arms] || '' : '',
          equipment?.gloves ? skins[equipment.gloves] || '' : '',
          equipment?.legs ? skins[equipment.legs] || '' : '',
          equipment?.feet ? skins[equipment.feet] || '' : '',
          equipment?.extra ? skins[equipment.extra] || '' : '',
          skins['burlap_clothes'] || '',
          skins['wood_armor'] || '',
        ].join(':')
      : '';
    const sig = `${armorItemId || ''}|${equipment?.head || ''}|${equipment?.face || ''}|${equipment?.chest || ''}|${equipment?.arms || ''}|${equipment?.gloves || ''}|${equipment?.legs || ''}|${equipment?.feet || ''}|${equipment?.extra || ''}|${eqSkinSig}`;
    if (this.currentEquipKey === sig) return;
    this.currentArmorId = armorItemId;
    this.currentEquipmentMap = equipment;
    this.currentSkins = skins;
    this.currentEquipKey = sig;

    if (this.armorAttachments) {
      for (const item of this.armorAttachments.items) {
        item.bone.remove(item.node);
      }
      for (const m of this.armorAttachments.ownedMats) {
        m.dispose();
      }
      this.armorAttachments = null;
    }

    if (this.bones.size === 0) return;

    const att = attachArmorSet(
      armorItemId,
      this.bones,
      this.isMale,
      this.heightScale,
      this.bank,
      equipment,
      skins,
      this.skinResolver,
    );
    this.armorAttachments = att;

    this.hideHairByArmor = att.hideHair;
    if (this.swimwearMesh) this.swimwearMesh.visible = !att.hideSwimwear;
    this.syncHairVisibility();
    if (this.beardMesh) this.beardMesh.visible = !att.hideBeard;
  }

  public setHeldItem(
    itemId: string | null,
    equippedSkins?: Record<string, string>,
    skinResolver?: CharacterSkinResolver | null,
  ) {
    if (skinResolver !== undefined) this.skinResolver = skinResolver;
    const skins = equippedSkins ?? this.currentSkins;
    const skinId = itemId && skins ? skins[itemId] || '' : '';
    if (this.currentHeldId === itemId && this.currentHeldSkinKey === skinId) return;
    this.currentHeldId = itemId;
    this.currentHeldSkinKey = skinId;

    if (this.heldNode && this.weaponAttachBone) {
      this.weaponAttachBone.remove(this.heldNode);
      this.heldNode = null;
    }

    if (!itemId || !this.weaponAttachBone) return;
    const finish = skinId && this.skinResolver ? this.skinResolver(skinId) : null;
    this.heldNode = buildThirdPersonItemMesh(itemId, this.bank, finish);
    this.weaponAttachBone.add(this.heldNode);
  }

  private transitionBase(clipName: string, fadeSec = 0.18, timeScale = 1.0) {
    const next = this.actions.get(clipName);
    if (!next) return;
    if (this.currentBaseClip !== clipName) {
      const prev = this.actions.get(this.currentBaseClip);
      next.reset();
      next.enabled = true;
      next.setEffectiveTimeScale(timeScale);
      next.setEffectiveWeight(1);
      if (prev && prev !== next) {
        prev.crossFadeTo(next, fadeSec, true);
      }
      next.play();
      this.currentBaseClip = clipName;
    } else {
      next.setEffectiveTimeScale(timeScale);
    }
  }

  private playOneShot(clipName: string, weight = 0.85) {
    const act = this.actions.get(clipName);
    if (!act) return;
    act.reset();
    act.enabled = true;
    act.setEffectiveWeight(weight);
    act.play();
  }

  public update(state: CharacterUpdateState) {
    this.setArmor(state.armorItemId, state.equipment, state.equippedSkins, state.skinResolver);
    this.setHairStyle(state.hairStyle || DEFAULT_HAIR_STYLE);
    this.setHeldItem(state.heldItemId, state.equippedSkins, state.skinResolver);

    // Handle Death transition
    if (!state.alive) {
      if (this.wasAlive) {
        this.wasAlive = false;
        this.transitionBase('Death', 0.14, 1);
      }
      this.mixer.update(state.dt);
      return;
    } else if (!this.wasAlive) {
      this.wasAlive = true;
      this.transitionBase('Idle', 0.12, 1);
    }

    // Choose base locomotion clip
    let targetClip = 'Idle';
    let timeScale = 1.0;

    if (state.swimming) {
      targetClip = 'Swim';
      timeScale = state.moveSpeed > 0.5 ? 1.15 : 0.72;
    } else if (state.onGround === false) {
      targetClip = (state.verticalSpeed ?? 0) < -2.2 && this.actions.has('Fall') ? 'Fall' : 'Jump';
    } else if (state.crouching) {
      targetClip = state.moveSpeed > 0.35 ? 'CrouchWalk' : 'CrouchIdle';
      timeScale = state.moveSpeed > 0.35 ? Math.max(0.75, state.moveSpeed / 3.1) : 1;
    } else if (state.moveSpeed > 5.8) {
      targetClip = 'Run';
      timeScale = Math.max(0.85, state.moveSpeed / 7.8);
    } else if (state.moveSpeed > 0.35) {
      targetClip = 'Walk';
      timeScale = Math.max(0.7, state.moveSpeed / 4.2);
    } else if (state.isAiming) {
      targetClip = 'AimIdle';
    }

    this.transitionBase(targetClip, 0.16, timeScale);

    // Action overlays (Shoot / Harvest / Hit)
    if (state.lastActionTime > this.lastTriggeredActionAt && Date.now() - state.lastActionTime < 650) {
      this.lastTriggeredActionAt = state.lastActionTime;
      if (state.lastActionType === 'shoot') {
        this.playOneShot('Shoot', 0.9);
      } else if (state.lastActionType === 'swing') {
        this.playOneShot('Harvest', 0.95);
      }
    }

    if (state.lastHitTime && state.lastHitTime > this.lastTriggeredHitAt && Date.now() - state.lastHitTime < 550) {
      this.lastTriggeredHitAt = state.lastHitTime;
      this.playOneShot('Hit', 0.75);
    }

    this.mixer.update(state.dt);

    // Additive procedural Head FreeLook yaw & aim pitch after mixer sample
    const headBone = this.bones.get('Head');
    if (headBone) {
      this.curHeadYaw = THREE.MathUtils.damp(this.curHeadYaw, state.headYawOffset || 0, 14, state.dt);
      this.curHeadPitch = THREE.MathUtils.damp(this.curHeadPitch, (state.headPitch || 0) * 0.55, 14, state.dt);
      headBone.rotation.y += THREE.MathUtils.clamp(this.curHeadYaw, -1.35, 1.35);
      headBone.rotation.x += THREE.MathUtils.clamp(-this.curHeadPitch, -0.65, 0.65);
    }

    // Subtle upper-torso hold posture when carrying weapon while moving/standing
    if (state.heldItemId && !state.swimming && state.moveSpeed < 5.8) {
      const rUpper = this.bones.get('RightUpperArm');
      const rFore = this.bones.get('RightForearm');
      if (rUpper && rFore && !this.actions.get('Harvest')?.isRunning()) {
        rUpper.rotation.x -= 0.42;
        rFore.rotation.x -= 0.36;
      }
    }
  }

  public dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.modelRoot);
    if (this.heldNode && this.weaponAttachBone) {
      this.weaponAttachBone.remove(this.heldNode);
    }
    if (this.customHairNode) {
      this.customHairNode.parent?.remove(this.customHairNode);
      this.customHairNode.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
      });
    }
    this.customHairMat?.dispose();
    if (this.armorAttachments) {
      for (const item of this.armorAttachments.items) {
        item.bone.remove(item.node);
      }
      for (const m of this.armorAttachments.ownedMats) {
        m.dispose();
      }
    }
  }
}
