import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RotateCcw } from 'lucide-react';
import { BUILDING_CONFIG, ITEMS } from '../shared/items.ts';
import { DEFAULT_CHARACTER_ID, type CharacterModelId, type EquipmentAppearanceMap, type StructureType } from '../shared/types.ts';
import type { SkinCategory, SkinFinishConfig } from '../shared/skins.ts';
import { createMaterialBank, type MaterialBank } from '../game/materials.ts';
import { buildThirdPersonItemMesh, CharacterRigInstance } from '../game/characters.ts';
import { createStructureMesh } from '../game/models.ts';

interface WorkshopPreview3DProps {
  targetItemId: string;
  category: SkinCategory;
  finish: SkinFinishConfig;
  characterId?: CharacterModelId;
  heightClass?: string;
}

function disposeObjectTree(obj: THREE.Object3D, protectedMats?: Set<THREE.Material>) {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    const mat = mesh.material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        if (!protectedMats?.has(m)) {
          // Skinned materials come from shared skin material cache; only dispose non-cached materials if owned
        }
      }
    }
  });
}

export const WorkshopPreview3D: React.FC<WorkshopPreview3DProps> = ({
  targetItemId,
  category,
  finish,
  characterId = DEFAULT_CHARACTER_ID,
  heightClass = 'h-72',
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const bankRef = useRef<MaterialBank | null>(null);
  const previewRootRef = useRef<THREE.Group | null>(null);
  const rigRef = useRef<CharacterRigInstance | null>(null);
  const finishRef = useRef<SkinFinishConfig>(finish);
  const isSoftwareRef = useRef(false);

  const yawRef = useRef(0.55);
  const pitchRef = useRef(0.18);
  const zoomRef = useRef(2.4);
  const autoSpinRef = useRef(true);
  const [contextLost, setContextLost] = useState(false);

  finishRef.current = finish;

  const finishKey = useMemo(
    () =>
      [
        finish.baseColor,
        finish.secondaryColor,
        finish.accentColor,
        finish.pattern,
        finish.roughness.toFixed(2),
        finish.metalness.toFixed(2),
        finish.emissiveColor,
        finish.emissiveIntensity.toFixed(2),
        finish.textureDataUrl ? finish.textureDataUrl.slice(-24) : '',
      ].join('|'),
    [finish],
  );

  // Mount Three.js stage
  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const w = Math.max(240, container.clientWidth || 340);
    const h = Math.max(220, container.clientHeight || 280);

    let isSoftwareGl = false;
    const probeGl = document.createElement('canvas').getContext('webgl2');
    if (probeGl) {
      const ext = probeGl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER;
      const gpu = String(probeGl.getParameter(param));
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      probeGl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    isSoftwareRef.current = isSoftwareGl;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(w, h);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => setContextLost(false);
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0d1015);
    scene.fog = new THREE.FogExp2(0x0d1015, 0.06);
    sceneRef.current = scene;

    let pmremTex: THREE.Texture | null = null;
    if (!isSoftwareGl) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmremTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = pmremTex;
      pmrem.dispose();
    }

    const camera = new THREE.PerspectiveCamera(36, w / h, 0.05, 50);

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x262420, isSoftwareGl ? 1.2 : 0.85);
    scene.add(hemi);

    const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
    key.position.set(2.8, 4.2, 3.6);
    key.castShadow = !isSoftwareGl;
    scene.add(key);

    const rim = new THREE.DirectionalLight(0x7dd3fc, 1.05);
    rim.position.set(-2.8, 2.5, -3.2);
    scene.add(rim);

    // Subtle workbench plinth
    const plinthGeo = new THREE.CylinderGeometry(0.95, 1.04, 0.12, 40);
    const plinthMat = new THREE.MeshStandardMaterial({ color: 0x1a1e26, roughness: 0.78, metalness: 0.35 });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = -0.06;
    plinth.receiveShadow = true;
    scene.add(plinth);

    const ringGeo = new THREE.RingGeometry(0.86, 0.9, 48);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xcd412b, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.002;
    scene.add(ring);

    const previewRoot = new THREE.Group();
    scene.add(previewRoot);
    previewRootRef.current = previewRoot;

    const bank = createMaterialBank(1, 'low');
    bankRef.current = bank;

    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    const dom = renderer.domElement;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      autoSpinRef.current = false;
      lastX = e.clientX;
      lastY = e.clientY;
      dom.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      yawRef.current += dx * 0.012;
      pitchRef.current = THREE.MathUtils.clamp(pitchRef.current + dy * 0.009, -0.45, 0.85);
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      dom.releasePointerCapture?.(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomRef.current = THREE.MathUtils.clamp(zoomRef.current + e.deltaY * 0.0018, 1.35, 4.4);
    };

    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      const nw = Math.max(220, container.clientWidth || 340);
      const nh = Math.max(200, container.clientHeight || 280);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(container);

    let disposed = false;
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      if (autoSpinRef.current) {
        yawRef.current += dt * 0.42;
      }

      const d = zoomRef.current;
      const p = pitchRef.current;
      const y = yawRef.current;
      const lookY = rigRef.current ? 0.9 : 0.62;
      camera.position.set(
        Math.sin(y) * Math.cos(p) * d,
        lookY + Math.sin(p) * d * 0.85 + 0.15,
        Math.cos(y) * Math.cos(p) * d,
      );
      camera.lookAt(0, lookY, 0);

      if (rigRef.current) {
        const eqKey = ITEMS[targetItemId]?.equipSlot || 'chest';
        const eqMap: EquipmentAppearanceMap = { [eqKey]: targetItemId };
        rigRef.current.update({
          dt,
          moveSpeed: 0,
          crouching: false,
          swimming: false,
          onGround: true,
          alive: true,
          heldItemId: null,
          armorItemId: eqKey === 'chest' ? targetItemId : null,
          equipment: eqMap,
          equippedSkins: { [targetItemId]: '__studio_preview__' },
          skinResolver: () => finishRef.current,
          lastActionTime: 0,
          lastActionType: 'none',
        });
      }

      renderer.render(scene, camera);
      if (isSoftwareGl) {
        rafId = window.setTimeout(() => tick(performance.now()), 120);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      clearTimeout(rafId);
      ro.disconnect();
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      dom.removeEventListener('webglcontextlost', onContextLost);
      dom.removeEventListener('webglcontextrestored', onContextRestored);

      rigRef.current?.dispose();
      rigRef.current = null;
      if (previewRootRef.current) {
        disposeObjectTree(previewRootRef.current);
        scene.remove(previewRootRef.current);
      }
      plinthGeo.dispose();
      plinthMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      pmremTex?.dispose();
      bank.dispose();
      bankRef.current = null;
      sceneRef.current = null;
      renderer.dispose();
      if (dom.parentElement === container) {
        container.removeChild(dom);
      }
    };
  }, [targetItemId]);

  // Rebuild showcase mesh when target item, category, character, or finish edits change
  useEffect(() => {
    const previewRoot = previewRootRef.current;
    const bank = bankRef.current;
    if (!previewRoot || !bank) return;

    rigRef.current?.dispose();
    rigRef.current = null;
    while (previewRoot.children.length > 0) {
      const child = previewRoot.children[0];
      disposeObjectTree(child);
      previewRoot.remove(child);
    }

    const isWearable =
      category === 'clothing' || category === 'armor' || category === 'backpack' || Boolean(ITEMS[targetItemId]?.equipSlot);
    const isBuilding = category === 'building' || Boolean(BUILDING_CONFIG[targetItemId as StructureType]);

    if (isWearable) {
      const rig = new CharacterRigInstance(characterId, bank);
      const eqKey = ITEMS[targetItemId]?.equipSlot || 'chest';
      const eqMap: EquipmentAppearanceMap = { [eqKey]: targetItemId };
      rig.update({
        dt: 0.016,
        moveSpeed: 0,
        crouching: false,
        swimming: false,
        onGround: true,
        alive: true,
        heldItemId: null,
        armorItemId: eqKey === 'chest' ? targetItemId : null,
        equipment: eqMap,
        equippedSkins: { [targetItemId]: '__studio_preview__' },
        skinResolver: () => finishRef.current,
        lastActionTime: 0,
        lastActionType: 'none',
      });
      rigRef.current = rig;
      previewRoot.add(rig.root);
      return;
    }

    let obj: THREE.Object3D;
    if (isBuilding) {
      const tier = targetItemId === 'sleeping_bag' ? 'wood' : 'metal';
      obj = createStructureMesh(targetItemId as StructureType, tier, bank, {
        skinFinish: finishRef.current,
      });
    } else {
      obj = buildThirdPersonItemMesh(targetItemId, bank, finishRef.current);
    }

    // Center and normalize bounding box cleanly onto plinth
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const maxDim = Math.max(0.25, size.x, size.y, size.z);
    const targetSpan = isBuilding ? 1.55 : 1.35;
    const scale = targetSpan / maxDim;

    const holder = new THREE.Group();
    obj.position.set(-center.x, -box.min.y, -center.z);
    holder.add(obj);
    holder.scale.setScalar(scale);

    if (!isBuilding) {
      // Elevate non-building weapon/tool above pedestal for clear inspection
      holder.position.y = Math.max(0.18, 0.62 - (size.y * scale) * 0.5);
    } else {
      holder.position.y = 0.02;
    }

    previewRoot.add(holder);
  }, [targetItemId, category, characterId, finishKey]);

  return (
    <div className={`relative w-full ${heightClass} bg-[#0d1015] border border-zinc-800 overflow-hidden`}>
      {contextLost ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 text-xs text-zinc-400">
          <p className="font-semibold text-zinc-200 mb-1">3D-предпросмотр приостановлен</p>
          <p>Восстановление WebGL-контекста...</p>
        </div>
      ) : (
        <div ref={hostRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
      )}

      <button
        type="button"
        onClick={() => {
          yawRef.current = 0.55;
          pitchRef.current = 0.18;
          zoomRef.current = 2.4;
          autoSpinRef.current = true;
        }}
        className="absolute top-2.5 right-2.5 px-2 py-1 bg-zinc-900/90 hover:bg-zinc-800 border border-zinc-700 text-[11px] text-zinc-200 flex items-center gap-1 cursor-pointer"
      >
        <RotateCcw className="w-3 h-3" /> Сброс
      </button>

      <div className="pointer-events-none absolute bottom-2 left-2.5 text-[10px] text-zinc-400 bg-zinc-950/80 border border-zinc-800 px-2 py-0.5">
        ЛКМ — вращение · Колёсико — зум
      </div>
    </div>
  );
};
