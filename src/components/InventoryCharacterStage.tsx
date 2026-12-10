import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RotateCcw, Shield, Radiation, Snowflake, Eye, Swords } from 'lucide-react';
import { CharacterRigInstance, type CharacterSkinResolver } from '../game/characters.ts';
import { createMaterialBank } from '../game/materials.ts';
import {
  DEFAULT_HAIR_STYLE,
  EQUIP_SLOTS,
  type CharacterModelId,
  type EquipmentAppearanceMap,
  type EquipmentMap,
  type HairStyleId,
} from '../shared/types.ts';

interface InventoryCharacterStageProps {
  characterId: CharacterModelId;
  hairStyle?: HairStyleId;
  heldItemId: string | null;
  equipment: EquipmentMap;
  equippedSkins?: Record<string, string>;
  skinResolver?: CharacterSkinResolver;
  armorProtect: number;
  radProtect: number;
  coldProtect: number;
  biteProtect?: number;
  playerName: string;
  clanTag?: string | null;
  level: number;
}

function toAppearance(eq: EquipmentMap): EquipmentAppearanceMap {
  const out: EquipmentAppearanceMap = {};
  for (const slot of EQUIP_SLOTS) {
    out[slot.key] = eq[slot.key]?.itemId ?? null;
  }
  return out;
}

export const InventoryCharacterStage: React.FC<InventoryCharacterStageProps> = ({
  characterId,
  hairStyle = DEFAULT_HAIR_STYLE,
  heldItemId,
  equipment,
  equippedSkins,
  skinResolver,
  armorProtect,
  radProtect,
  coldProtect,
  biteProtect,
  playerName,
  clanTag,
  level,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rigRef = useRef<CharacterRigInstance | null>(null);
  const bankRef = useRef<ReturnType<typeof createMaterialBank> | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const yawRef = useRef<number>(0.22);
  const [contextLost, setContextLost] = useState(false);
  const [faceZoom, setFaceZoom] = useState(false);
  const faceZoomRef = useRef(false);
  faceZoomRef.current = faceZoom;

  const hairRef = useRef<HairStyleId>(hairStyle);
  const heldRef = useRef<string | null>(heldItemId);
  const equipRef = useRef<EquipmentAppearanceMap>(toAppearance(equipment));
  const skinsRef = useRef<Record<string, string> | undefined>(equippedSkins);
  const resolverRef = useRef<CharacterSkinResolver | undefined>(skinResolver);
  hairRef.current = hairStyle;
  heldRef.current = heldItemId;
  equipRef.current = toAppearance(equipment);
  skinsRef.current = equippedSkins;
  resolverRef.current = skinResolver;

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const w = Math.max(220, container.clientWidth || 300);
    const h = Math.max(300, container.clientHeight || 400);

    let isSoftwareGl = false;
    const probeGl = document.createElement('canvas').getContext('webgl2');
    if (probeGl) {
      const ext = probeGl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER;
      const gpu = String(probeGl.getParameter(param));
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      probeGl.getExtension('WEBGL_lose_context')?.loseContext();
    }

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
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
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    let pmremTex: THREE.Texture | null = null;
    if (!isSoftwareGl) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      pmremTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = pmremTex;
      pmrem.dispose();
    }

    const camera = new THREE.PerspectiveCamera(32, w / h, 0.05, 40);
    camera.position.set(0, 0.98, 3.05);
    const lookTarget = new THREE.Vector3(0, 0.88, 0);
    camera.lookAt(lookTarget);

    // Subtle Rust character stage lighting
    const fillLight = new THREE.HemisphereLight(0xdce9f7, 0x262420, isSoftwareGl ? 1.2 : 0.92);
    scene.add(fillLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.15);
    keyLight.position.set(2.6, 4.4, 3.8);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 14;
    keyLight.shadow.camera.left = -1.6;
    keyLight.shadow.camera.right = 1.6;
    keyLight.shadow.camera.top = 2.2;
    keyLight.shadow.camera.bottom = -1.2;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.95);
    rimLight.position.set(-2.5, 2.7, -3.1);
    scene.add(rimLight);

    // Subtle grounded shadow disc without garish neon rings
    const floorGeo = new THREE.CircleGeometry(0.68, 36);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0b0e12,
      roughness: 0.95,
      metalness: 0.05,
      transparent: true,
      opacity: 0.52,
    });
    const floorDisc = new THREE.Mesh(floorGeo, floorMat);
    floorDisc.rotation.x = -Math.PI * 0.5;
    floorDisc.position.y = 0.002;
    floorDisc.receiveShadow = true;
    scene.add(floorDisc);

    const bank = createMaterialBank(1, 'low');
    bankRef.current = bank;

    const rig = new CharacterRigInstance(characterId, bank);
    rig.root.rotation.y = yawRef.current;
    scene.add(rig.root);
    rigRef.current = rig;

    let dragging = false;
    let lastX = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      renderer.domElement.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      yawRef.current += dx * 0.013;
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      renderer.domElement.releasePointerCapture?.(e.pointerId);
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const ro = new ResizeObserver(() => {
      const nw = Math.max(200, container.clientWidth || 300);
      const nh = Math.max(280, container.clientHeight || 400);
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    });
    ro.observe(container);

    let disposed = false;
    let rafId = 0;
    let lastTime = performance.now();
    const hScale = characterId === 'male_bearded' ? 1.055 : characterId === 'female_dark' ? 0.995 : 1.0;

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const isFace = faceZoomRef.current;
      camera.position.y = THREE.MathUtils.damp(camera.position.y, isFace ? 1.63 * hScale : 0.98, 10, dt);
      camera.position.z = THREE.MathUtils.damp(camera.position.z, isFace ? 0.66 : 3.05, 10, dt);
      lookTarget.y = THREE.MathUtils.damp(lookTarget.y, isFace ? 1.59 * hScale : 0.88, 10, dt);
      camera.lookAt(lookTarget);

      const curRig = rigRef.current;
      if (curRig) {
        curRig.root.rotation.y = yawRef.current;
        curRig.update({
          dt,
          moveSpeed: 0,
          crouching: false,
          swimming: false,
          onGround: true,
          alive: true,
          hairStyle: hairRef.current,
          heldItemId: heldRef.current,
          armorItemId: equipRef.current.chest ?? null,
          equipment: equipRef.current,
          equippedSkins: skinsRef.current,
          skinResolver: resolverRef.current,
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
      dom.removeEventListener('webglcontextlost', onContextLost);
      dom.removeEventListener('webglcontextrestored', onContextRestored);

      rigRef.current?.dispose();
      rigRef.current = null;
      floorGeo.dispose();
      floorMat.dispose();
      pmremTex?.dispose();
      bank.dispose();
      bankRef.current = null;
      sceneRef.current = null;
      renderer.dispose();
      if (dom.parentElement === container) {
        container.removeChild(dom);
      }
    };
  }, [characterId]);

  const effectiveBite =
    biteProtect ?? Math.min(0.85, armorProtect * 0.72 + (armorProtect > 0 ? 0.04 : 0));

  const protectionRows = [
    {
      id: 'armor',
      label: 'Защита от пуль',
      pct: Math.round(armorProtect * 100),
      icon: Shield,
      color: 'text-zinc-200',
    },
    {
      id: 'cold',
      label: 'Холод',
      pct: Math.round(coldProtect * 100),
      icon: Snowflake,
      color: 'text-sky-300',
    },
    {
      id: 'rad',
      label: 'Радиация',
      pct: Math.round(radProtect * 100),
      icon: Radiation,
      color: 'text-amber-300',
    },
    {
      id: 'bite',
      label: 'Ближний бой',
      pct: Math.round(effectiveBite * 100),
      icon: Swords,
      color: 'text-emerald-300',
    },
  ];

  return (
    <div className="relative flex-1 min-h-[340px] flex flex-col">
      {/* Player Nameplate + Camera Controls (Rust Top-Right of Character Stage) */}
      <div className="flex items-start justify-between gap-2 px-1 pb-1">
        <div className="min-w-0">
          <div className="font-display text-base sm:text-lg font-bold tracking-wide text-zinc-100 truncate">
            {clanTag ? <span className="text-zinc-400 mr-1">[{clanTag}]</span> : null}
            {playerName}
          </div>
          <div className="text-[11px] text-zinc-400 font-mono-num">Ур. {level}</div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setFaceZoom((v) => !v)}
            title="Переключить ракурс: лицо / в полный рост"
            className={`px-2 py-1 text-[11px] flex items-center gap-1 transition-colors cursor-pointer border whitespace-nowrap ${
              faceZoom
                ? 'bg-[#cd412b] border-[#e1553e] text-white'
                : 'bg-black/35 border-white/10 hover:bg-black/55 text-zinc-200'
            }`}
          >
            <Eye className="w-3 h-3" /> {faceZoom ? 'Рост' : 'Лицо'}
          </button>
          <button
            type="button"
            onClick={() => {
              yawRef.current = 0.22;
              setFaceZoom(false);
            }}
            title="Сбросить ракурс"
            className="px-2 py-1 bg-black/35 border border-white/10 hover:bg-black/55 text-[11px] text-zinc-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" /> 360°
          </button>
        </div>
      </div>

      {/* 3D Character Viewport + Right-Aligned Protection Column */}
      <div className="relative flex-1 min-h-[300px]">
        {contextLost ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-4 text-xs text-zinc-400">
            <p className="font-semibold text-zinc-200 mb-1">3D-рендер временно приостановлен</p>
            <p>Ожидание восстановления графического контекста</p>
          </div>
        ) : (
          <div ref={hostRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
        )}

        {/* Protection Readout Matching Rust Reference Lower-Right of Character */}
        <div className="pointer-events-none absolute right-1 bottom-4 flex flex-col gap-1.5 items-end">
          {protectionRows.map((row) => {
            const Icon = row.icon;
            return (
              <div
                key={row.id}
                title={row.label}
                className="flex items-center gap-2 bg-black/30 px-2 py-1 border border-white/5"
              >
                <span className="font-mono-num text-xs font-bold text-zinc-100 min-w-[34px] text-right">
                  {row.pct} %
                </span>
                <Icon className={`w-4 h-4 ${row.color}`} />
              </div>
            );
          })}
        </div>

        <div className="pointer-events-none absolute bottom-1 left-2 text-[10px] text-zinc-400/80">
          Вращайте мышью
        </div>
      </div>
    </div>
  );
};
