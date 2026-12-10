import * as THREE from 'three';
import type { BuildingTier } from '../shared/types.ts';
import type { TextureQuality } from './settings.ts';

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function ensureUv2(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geo.attributes.uv && !geo.attributes.uv2) {
    geo.setAttribute('uv2', geo.attributes.uv);
  }
  return geo;
}

interface PBRMapSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap?: THREE.CanvasTexture;
  metalnessMap?: THREE.CanvasTexture;
}

/**
 * Generates an albedo canvas plus matching heightmap, roughnessmap, metalnessmap, and AO canvas,
 * then computes a crisp tangent-space NormalMap using a tileable Sobel filter on the heightmap.
 */
function buildPbrMaps(
  size: number,
  maxAnisotropy: number,
  repeatX: number,
  repeatY: number,
  strength: number,
  paint: (ctx: {
    size: number;
    albedo: CanvasRenderingContext2D;
    height: Float32Array;
    rough: Float32Array;
    metal?: Float32Array;
    ao: Float32Array;
  }) => void,
  withMetalness = false,
): PBRMapSet {
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext('2d')!;

  const count = size * size;
  const height = new Float32Array(count);
  const rough = new Float32Array(count).fill(0.75);
  const ao = new Float32Array(count).fill(1.0);
  const metal = withMetalness ? new Float32Array(count).fill(0.0) : undefined;

  paint({ size, albedo: albedoCtx, height, rough, metal, ao });

  // 1. Albedo (sRGB)
  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;

  // 2. Normal Map (Linear, Sobel over wrapping heightfield)
  const normCanvas = document.createElement('canvas');
  normCanvas.width = size;
  normCanvas.height = size;
  const normCtx = normCanvas.getContext('2d')!;
  const normImg = normCtx.createImageData(size, size);
  const nd = normImg.data;
  const hAt = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = hAt(x - 1, y - 1);
      const t = hAt(x, y - 1);
      const tr = hAt(x + 1, y - 1);
      const l = hAt(x - 1, y);
      const r = hAt(x + 1, y);
      const bl = hAt(x - 1, y + 1);
      const b = hAt(x, y + 1);
      const br = hAt(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);
      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      nd[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nd[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nd[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nd[idx + 3] = 255;
    }
  }
  normCtx.putImageData(normImg, 0, 0);
  const normalMap = new THREE.CanvasTexture(normCanvas);

  // 3. Roughness Map (Linear grayscale)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const roughCtx = roughCanvas.getContext('2d')!;
  const roughImg = roughCtx.createImageData(size, size);
  const rd = roughImg.data;
  for (let i = 0; i < count; i++) {
    const v = Math.max(0, Math.min(255, Math.round(rough[i] * 255)));
    const p = i * 4;
    rd[p] = v;
    rd[p + 1] = v;
    rd[p + 2] = v;
    rd[p + 3] = 255;
  }
  roughCtx.putImageData(roughImg, 0, 0);
  const roughnessMap = new THREE.CanvasTexture(roughCanvas);

  // 4. AO Map (Linear grayscale)
  const aoCanvas = document.createElement('canvas');
  aoCanvas.width = size;
  aoCanvas.height = size;
  const aoCtx = aoCanvas.getContext('2d')!;
  const aoImg = aoCtx.createImageData(size, size);
  const ad = aoImg.data;
  for (let i = 0; i < count; i++) {
    const v = Math.max(0, Math.min(255, Math.round(ao[i] * 255)));
    const p = i * 4;
    ad[p] = v;
    ad[p + 1] = v;
    ad[p + 2] = v;
    ad[p + 3] = 255;
  }
  aoCtx.putImageData(aoImg, 0, 0);
  const aoMap = new THREE.CanvasTexture(aoCanvas);

  let metalnessMap: THREE.CanvasTexture | undefined;
  if (metal) {
    const metCanvas = document.createElement('canvas');
    metCanvas.width = size;
    metCanvas.height = size;
    const metCtx = metCanvas.getContext('2d')!;
    const metImg = metCtx.createImageData(size, size);
    const md = metImg.data;
    for (let i = 0; i < count; i++) {
      const v = Math.max(0, Math.min(255, Math.round(metal[i] * 255)));
      const p = i * 4;
      md[p] = v;
      md[p + 1] = v;
      md[p + 2] = v;
      md[p + 3] = 255;
    }
    metCtx.putImageData(metImg, 0, 0);
    metalnessMap = new THREE.CanvasTexture(metCanvas);
  }

  for (const t of [map, normalMap, roughnessMap, aoMap, metalnessMap]) {
    if (!t) continue;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = maxAnisotropy;
  }

  return { map, normalMap, roughnessMap, aoMap, metalnessMap };
}

export interface WaterShaderUniforms {
  uWaterTime: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSkyColor: { value: THREE.Color };
}

export interface MaterialBank {
  tiers: Record<BuildingTier, THREE.MeshStandardMaterial>;
  ghostValid: THREE.MeshStandardMaterial;
  ghostInvalid: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  rustMetal: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  crateWood: THREE.MeshStandardMaterial;
  crateMilitary: THREE.MeshStandardMaterial;
  crateElite: THREE.MeshStandardMaterial;
  crateMedical: THREE.MeshStandardMaterial;
  crateComponent: THREE.MeshStandardMaterial;
  crateSecret: THREE.MeshStandardMaterial;
  barrelRed: THREE.MeshStandardMaterial;
  barrelBlue: THREE.MeshStandardMaterial;
  airdropCrate: THREE.MeshStandardMaterial;
  terrain: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  waterUniforms: WaterShaderUniforms;
  waterNormal: THREE.CanvasTexture;
  ice: THREE.MeshStandardMaterial;
  waterfall: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  birchBark: THREE.MeshStandardMaterial;
  dryBark: THREE.MeshStandardMaterial;
  foliage: THREE.MeshStandardMaterial;
  snowFoliage: THREE.MeshStandardMaterial;
  dryFoliage: THREE.MeshStandardMaterial;
  swampFoliage: THREE.MeshStandardMaterial;
  moss: THREE.MeshStandardMaterial;
  reed: THREE.MeshStandardMaterial;
  flower: THREE.MeshStandardMaterial;
  rock: THREE.MeshStandardMaterial;
  metalOre: THREE.MeshStandardMaterial;
  hqmOre: THREE.MeshStandardMaterial;
  sulfurOre: THREE.MeshStandardMaterial;
  hempLeaf: THREE.MeshStandardMaterial;
  carBody: THREE.MeshStandardMaterial;
  carGlass: THREE.MeshStandardMaterial;
  tireRubber: THREE.MeshStandardMaterial;
  tarpCanvas: THREE.MeshStandardMaterial;
  skin: THREE.MeshStandardMaterial;
  tacticalFabric: THREE.MeshStandardMaterial;
  hazmatSuit: THREE.MeshStandardMaterial;
  scientistSuit: THREE.MeshStandardMaterial;
  traderCloth: THREE.MeshStandardMaterial;
  pantsFabric: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  walnutWood: THREE.MeshStandardMaterial;
  hazardYellow: THREE.MeshStandardMaterial;
  dispose: () => void;
}

export function getTextureResolution(quality: TextureQuality): number {
  return quality === 'low' ? 128 : quality === 'medium' ? 256 : 512;
}

export function createMaterialBank(maxAnisotropy: number, textureQuality: TextureQuality = 'high'): MaterialBank {
  const size = getTextureResolution(textureQuality);
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackSet = (set: PBRMapSet) => {
    textures.push(set.map, set.normalMap, set.roughnessMap);
    if (set.aoMap) textures.push(set.aoMap);
    if (set.metalnessMap) textures.push(set.metalnessMap);
    return set;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  // 1. Twig weave PBR
  const twigSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 2, 2, 2.8, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(101);
      albedo.fillStyle = '#8b683e';
      albedo.fillRect(0, 0, s, s);
      height.fill(0.25);
      rough.fill(0.92);
      ao.fill(0.55);

      const rods = Math.max(48, Math.floor(s * 0.45));
      for (let i = 0; i < rods; i++) {
        const y = rnd() * s;
        const h = 2 + rnd() * (s * 0.025);
        const shade = 0.8 + rnd() * 0.4;
        albedo.strokeStyle = `rgb(${Math.round(160 * shade)},${Math.round(118 * shade)},${Math.round(70 * shade)})`;
        albedo.lineWidth = h;
        albedo.beginPath();
        albedo.moveTo(0, y);
        albedo.lineTo(s, y + (rnd() - 0.5) * (s * 0.08));
        albedo.stroke();

        const row = Math.floor(y) % s;
        for (let dy = -1; dy <= 1; dy++) {
          const py = (row + dy + s) % s;
          for (let x = 0; x < s; x++) {
            const idx = py * s + x;
            height[idx] = Math.max(height[idx], 0.72 + rnd() * 0.2);
            ao[idx] = Math.min(1, 0.78 + rnd() * 0.22);
          }
        }
      }
    }),
  );

  // 2. Wood Planks PBR (knots, grain, plank gaps, nails)
  const woodSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 2, 2, 2.4, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(202);
      const planks = 8;
      const plankH = s / planks;
      for (let p = 0; p < planks; p++) {
        const y0 = Math.floor(p * plankH);
        const y1 = Math.floor((p + 1) * plankH);
        const tint = 0.86 + rnd() * 0.26;
        const rBase = Math.round(124 * tint);
        const gBase = Math.round(82 * tint);
        const bBase = Math.round(48 * tint);
        albedo.fillStyle = `rgb(${rBase},${gBase},${bBase})`;
        albedo.fillRect(0, y0, s, y1 - y0);

        // Seam groove
        albedo.fillStyle = '#2d1a0d';
        albedo.fillRect(0, y1 - Math.max(2, Math.floor(s * 0.012)), s, Math.max(2, Math.floor(s * 0.012)));

        // Fine wood grain + weathering dirt near edges
        for (let y = y0; y < y1; y++) {
          const edgeDist = Math.min(y - y0, y1 - 1 - y);
          const isGroove = edgeDist < Math.max(2, s * 0.012);
          for (let x = 0; x < s; x++) {
            const idx = y * s + x;
            const grain = Math.sin(y * 0.55 + Math.sin(x * 0.04 + p * 2.1) * 3.5) * 0.5 + 0.5;
            if (isGroove) {
              height[idx] = 0.08;
              ao[idx] = 0.35;
              rough[idx] = 0.96;
            } else {
              height[idx] = 0.55 + grain * 0.32 + (rnd() - 0.5) * 0.08;
              ao[idx] = 0.82 + grain * 0.16;
              rough[idx] = 0.72 + (1 - grain) * 0.2;
            }
          }
        }

        // Grain streaks on canvas
        for (let i = 0; i < 36; i++) {
          albedo.fillStyle = i % 3 === 0 ? 'rgba(35,18,8,0.16)' : 'rgba(210,165,115,0.08)';
          albedo.fillRect(rnd() * s, y0 + 2 + rnd() * (plankH - 4), s * (0.08 + rnd() * 0.22), Math.max(1, s * 0.008));
        }
      }
    }),
  );

  // 3. Stone Masonry PBR (mortar seams, chiseled blocks, lichen/dirt)
  const stoneSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 2, 2, 3.2, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(303);
      albedo.fillStyle = '#484b4f';
      albedo.fillRect(0, 0, s, s);
      height.fill(0.15);
      rough.fill(0.95);
      ao.fill(0.45);

      const rows = 6;
      const cols = 4;
      const rh = s / rows;
      const cw = s / cols;
      const mortar = Math.max(2, Math.floor(s * 0.015));

      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (cw * 0.5);
        for (let c = -1; c <= cols; c++) {
          const x0 = Math.floor(c * cw + offset);
          const y0 = Math.floor(r * rh);
          const shade = 98 + Math.floor(rnd() * 38);
          const warm = Math.floor((rnd() - 0.5) * 12);
          albedo.fillStyle = `rgb(${shade + warm},${shade + 2},${shade + 5 - warm})`;
          albedo.fillRect(x0 + mortar, y0 + mortar, cw - mortar * 2, rh - mortar * 2);

          // Micro speckles & cracks inside block
          for (let k = 0; k < 18; k++) {
            albedo.fillStyle = k % 2 === 0 ? 'rgba(25,28,32,0.16)' : 'rgba(210,215,220,0.1)';
            albedo.fillRect(
              x0 + mortar + rnd() * (cw - mortar * 3),
              y0 + mortar + rnd() * (rh - mortar * 3),
              2 + rnd() * (s * 0.03),
              2 + rnd() * (s * 0.025),
            );
          }

          for (let yy = Math.max(0, y0 + mortar); yy < Math.min(s, y0 + rh - mortar); yy++) {
            for (let xx = Math.max(0, x0 + mortar); xx < Math.min(s, x0 + cw - mortar); xx++) {
              const idx = yy * s + xx;
              const chip = Math.sin(xx * 0.14 + yy * 0.11) * 0.12 + (rnd() - 0.5) * 0.14;
              height[idx] = Math.max(0.25, Math.min(1, 0.78 + chip));
              rough[idx] = 0.84 + (rnd() - 0.5) * 0.14;
              ao[idx] = 0.85 + chip * 0.4;
            }
          }
        }
      }
    }),
  );

  // 4. Corrugated Sheet Metal PBR (ribbed sine profile, rust patches, scratches)
  const metalSet = trackSet(
    buildPbrMaps(
      size,
      maxAnisotropy,
      2,
      2,
      2.6,
      ({ size: s, albedo, height, rough, metal, ao }) => {
        const rnd = seeded(404);
        const ribs = 12;
        for (let y = 0; y < s; y++) {
          for (let x = 0; x < s; x++) {
            const wave = Math.sin((x / s) * Math.PI * 2 * ribs) * 0.5 + 0.5;
            const idx = y * s + x;
            height[idx] = 0.2 + wave * 0.7;
            rough[idx] = 0.36 + (1 - wave) * 0.2 + (rnd() - 0.5) * 0.08;
            ao[idx] = 0.72 + wave * 0.28;
            if (metal) metal[idx] = 0.82;

            const base = Math.round(92 + wave * 42 + (rnd() - 0.5) * 8);
            albedo.fillStyle = `rgb(${base - 4},${base + 2},${base + 9})`;
            albedo.fillRect(x, y, 1, 1);
          }
        }
        // Rust oxidation patches (high roughness, low metalness)
        for (let i = 0; i < 24; i++) {
          const rx = Math.floor(rnd() * s);
          const ry = Math.floor(rnd() * s);
          const rw = Math.floor(s * (0.04 + rnd() * 0.08));
          const rh = Math.floor(s * (0.04 + rnd() * 0.1));
          albedo.fillStyle = 'rgba(134, 62, 32, 0.48)';
          albedo.fillRect(rx, ry, rw, rh);
          for (let yy = ry; yy < Math.min(s, ry + rh); yy++) {
            for (let xx = rx; xx < Math.min(s, rx + rw); xx++) {
              const idx = yy * s + xx;
              rough[idx] = 0.88;
              if (metal) metal[idx] = 0.2;
            }
          }
        }
        // Bright scratches
        albedo.strokeStyle = 'rgba(215, 226, 236, 0.35)';
        albedo.lineWidth = Math.max(1, s * 0.004);
        for (let i = 0; i < 28; i++) {
          const sx = rnd() * s;
          const sy = rnd() * s;
          albedo.beginPath();
          albedo.moveTo(sx, sy);
          albedo.lineTo(sx + (rnd() - 0.5) * s * 0.18, sy + (rnd() - 0.5) * s * 0.08);
          albedo.stroke();
        }
      },
      true,
    ),
  );

  // 5. Armored Plate PBR (bolted steel panels, beveled seams, brushed finish)
  const armoredSet = trackSet(
    buildPbrMaps(
      size,
      maxAnisotropy,
      2,
      2,
      3.0,
      ({ size: s, albedo, height, rough, metal, ao }) => {
        const rnd = seeded(505);
        albedo.fillStyle = '#333b43';
        albedo.fillRect(0, 0, s, s);
        height.fill(0.65);
        rough.fill(0.32);
        ao.fill(0.95);
        if (metal) metal.fill(0.9);

        // Panel grid seams
        const half = Math.floor(s / 2);
        const pad = Math.max(3, Math.floor(s * 0.02));
        for (let y = 0; y < s; y++) {
          for (let x = 0; x < s; x++) {
            const onSeam = x < pad || y < pad || Math.abs(x - half) < pad || Math.abs(y - half) < pad || x > s - pad || y > s - pad;
            const idx = y * s + x;
            if (onSeam) {
              height[idx] = 0.15;
              ao[idx] = 0.38;
              rough[idx] = 0.65;
            } else {
              const brush = (Math.sin(x * 0.35) * 0.04 + (rnd() - 0.5) * 0.04);
              height[idx] = 0.68 + brush;
              rough[idx] = 0.28 + Math.abs(brush) * 1.6;
            }
          }
        }
        albedo.strokeStyle = '#181d22';
        albedo.lineWidth = pad * 1.4;
        albedo.strokeRect(0, 0, half, half);
        albedo.strokeRect(half, 0, half, half);
        albedo.strokeRect(0, half, half, half);
        albedo.strokeRect(half, half, half, half);

        // Rivets
        const rivetOffsets = [0.07, 0.43, 0.57, 0.93];
        for (const rxFrac of rivetOffsets) {
          for (const ryFrac of rivetOffsets) {
            const rx = Math.round(rxFrac * s);
            const ry = Math.round(ryFrac * s);
            const rad = Math.max(2, Math.round(s * 0.016));
            albedo.fillStyle = '#626f7c';
            albedo.beginPath();
            albedo.arc(rx, ry, rad, 0, Math.PI * 2);
            albedo.fill();
            for (let dy = -rad; dy <= rad; dy++) {
              for (let dx = -rad; dx <= rad; dx++) {
                if (dx * dx + dy * dy <= rad * rad) {
                  const px = (rx + dx + s) % s;
                  const py = (ry + dy + s) % s;
                  height[py * s + px] = 0.98;
                }
              }
            }
          }
        }
      },
      true,
    ),
  );

  // 6. Weathered Concrete PBR (monuments, bunkers, bridge)
  const concreteSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 3, 3, 2.2, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(606);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n = Math.sin(x * 0.07) * Math.cos(y * 0.09) * 0.5 + 0.5;
          const g = (rnd() - 0.5) * 0.25;
          const idx = y * s + x;
          height[idx] = Math.max(0, Math.min(1, 0.5 + n * 0.25 + g));
          rough[idx] = 0.84 + g * 0.3;
          ao[idx] = 0.82 + n * 0.18;
          const c = Math.round(118 + n * 24 + g * 28);
          albedo.fillStyle = `rgb(${c},${c + 1},${c - 1})`;
          albedo.fillRect(x, y, 1, 1);
        }
      }
      // Formwork tie lines & grime streaks
      albedo.fillStyle = 'rgba(42,46,40,0.22)';
      albedo.fillRect(0, Math.floor(s * 0.49), s, Math.max(1, Math.floor(s * 0.012)));
      for (let i = 0; i < 16; i++) {
        albedo.fillStyle = 'rgba(48,54,40,0.14)';
        albedo.fillRect(rnd() * s, 0, 2 + rnd() * (s * 0.025), s * (0.3 + rnd() * 0.7));
      }
    }),
  );

  // 7. Rust Industrial Metal PBR
  const rustSet = trackSet(
    buildPbrMaps(
      size,
      maxAnisotropy,
      2,
      2,
      2.8,
      ({ size: s, albedo, height, rough, metal, ao }) => {
        const rnd = seeded(707);
        for (let y = 0; y < s; y++) {
          for (let x = 0; x < s; x++) {
            const p = Math.sin(x * 0.08 + Math.cos(y * 0.06) * 2) * 0.5 + 0.5;
            const pit = rnd();
            const isRust = p > 0.42 || pit > 0.7;
            const idx = y * s + x;
            height[idx] = isRust ? 0.35 + rnd() * 0.3 : 0.72;
            rough[idx] = isRust ? 0.85 : 0.42;
            ao[idx] = 0.78 + (1 - height[idx]) * 0.2;
            if (metal) metal[idx] = isRust ? 0.28 : 0.82;
            if (isRust) {
              const r = Math.round(108 + rnd() * 38);
              const g = Math.round(56 + rnd() * 24);
              const b = Math.round(36 + rnd() * 16);
              albedo.fillStyle = `rgb(${r},${g},${b})`;
            } else {
              const c = Math.round(78 + rnd() * 22);
              albedo.fillStyle = `rgb(${c},${c + 4},${c + 8})`;
            }
            albedo.fillRect(x, y, 1, 1);
          }
        }
      },
      true,
    ),
  );

  // 8. Pine Bark PBR
  const barkSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 2, 3, 3.6, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(808);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const furrow = Math.sin(x * 0.22 + Math.sin(y * 0.06) * 2.5) * 0.5 + 0.5;
          const plate = Math.sin(y * 0.14 + x * 0.05) * 0.5 + 0.5;
          const h = furrow * 0.7 + plate * 0.3;
          const idx = y * s + x;
          height[idx] = h;
          rough[idx] = 0.88 + (1 - h) * 0.1;
          ao[idx] = 0.5 + h * 0.5;
          const shade = 0.65 + h * 0.55 + (rnd() - 0.5) * 0.08;
          albedo.fillStyle = `rgb(${Math.round(86 * shade)},${Math.round(56 * shade)},${Math.round(34 * shade)})`;
          albedo.fillRect(x, y, 1, 1);
        }
      }
    }),
  );

  // 9. Foliage Pine Needles PBR
  const foliageSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 2, 2, 2.4, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(909);
      albedo.fillStyle = '#20411e';
      albedo.fillRect(0, 0, s, s);
      height.fill(0.45);
      rough.fill(0.84);
      ao.fill(0.75);
      const needles = Math.max(250, s * 3);
      for (let i = 0; i < needles; i++) {
        const x = rnd() * s;
        const y = rnd() * s;
        const ang = rnd() * Math.PI * 2;
        const len = s * (0.04 + rnd() * 0.05);
        const shade = 0.75 + rnd() * 0.5;
        albedo.strokeStyle = `rgb(${Math.round(38 * shade)},${Math.round(78 * shade)},${Math.round(34 * shade)})`;
        albedo.lineWidth = Math.max(1.5, s * 0.008);
        albedo.beginPath();
        albedo.moveTo(x, y);
        albedo.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
        albedo.stroke();
        const px = Math.floor(x) % s;
        const py = Math.floor(y) % s;
        height[py * s + px] = 0.85;
      }
    }),
  );

  // 10. Natural Rock / Boulder PBR
  const rockSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 2, 2, 3.2, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(1010);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n1 = Math.sin(x * 0.09 + y * 0.07) * 0.5 + 0.5;
          const n2 = Math.cos(x * 0.21 - y * 0.19) * 0.5 + 0.5;
          const h = n1 * 0.6 + n2 * 0.25 + rnd() * 0.15;
          const idx = y * s + x;
          height[idx] = h;
          rough[idx] = 0.84 + (1 - h) * 0.14;
          ao[idx] = 0.65 + h * 0.35;
          const c = Math.round(92 + h * 46);
          albedo.fillStyle = `rgb(${c},${c + 2},${c + 5})`;
          albedo.fillRect(x, y, 1, 1);
        }
      }
    }),
  );

  // 11. Terrain Micro-Detail PBR (blended with Biome Vertex Colors!)
  const terrainSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 120, 120, 2.5, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(1111);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const n = Math.sin(x * 0.15) * Math.cos(y * 0.15) * 0.25 + 0.5;
          const grit = (rnd() - 0.5) * 0.3;
          const h = Math.max(0, Math.min(1, n + grit));
          const idx = y * s + x;
          height[idx] = h;
          rough[idx] = 0.86 + (1 - h) * 0.12;
          ao[idx] = 0.84 + h * 0.16;
          // Near-white neutral tint so vertexColors provide true biome hue while adding crisp grain!
          const v = Math.round(215 + h * 40);
          albedo.fillStyle = `rgb(${v},${v},${v})`;
          albedo.fillRect(x, y, 1, 1);
        }
      }
    }),
  );

  // 12. Water Ripple Normal Map
  const waterSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 48, 48, 1.8, ({ size: s, albedo, height, rough, ao }) => {
      albedo.fillStyle = '#18546b';
      albedo.fillRect(0, 0, s, s);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const w1 = Math.sin((x / s) * Math.PI * 6 + Math.cos((y / s) * Math.PI * 4));
          const w2 = Math.cos((y / s) * Math.PI * 8 - Math.sin((x / s) * Math.PI * 4));
          const idx = y * s + x;
          height[idx] = 0.5 + (w1 + w2) * 0.25;
          rough[idx] = 0.14;
          ao[idx] = 1.0;
        }
      }
    }),
  );

  // 13. Tactical Ripstop Fabric PBR (Characters & Viewmodel Sleeves)
  const fabricSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 3, 3, 1.8, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(1313);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const weave = ((x >> 1) + (y >> 1)) % 2 === 0 ? 0.72 : 0.42;
          const idx = y * s + x;
          height[idx] = weave + (rnd() - 0.5) * 0.08;
          rough[idx] = 0.85;
          ao[idx] = 0.84 + weave * 0.16;
          const v = Math.round(180 + weave * 45);
          albedo.fillStyle = `rgb(${v},${v},${v})`;
          albedo.fillRect(x, y, 1, 1);
        }
      }
    }),
  );

  // 14. Brushed Oiled Gunmetal PBR (Firearms & Tools)
  const gunmetalSet = trackSet(
    buildPbrMaps(
      size,
      maxAnisotropy,
      1,
      1,
      1.6,
      ({ size: s, albedo, height, rough, metal, ao }) => {
        const rnd = seeded(1414);
        for (let y = 0; y < s; y++) {
          for (let x = 0; x < s; x++) {
            const brush = Math.sin(y * 0.6) * 0.08 + (rnd() - 0.5) * 0.06;
            const idx = y * s + x;
            height[idx] = 0.55 + brush;
            rough[idx] = 0.28 + Math.abs(brush) * 1.4;
            ao[idx] = 0.94;
            if (metal) metal[idx] = 0.9;
            const c = Math.round(54 + brush * 140);
            albedo.fillStyle = `rgb(${c},${c + 4},${c + 9})`;
            albedo.fillRect(x, y, 1, 1);
          }
        }
      },
      true,
    ),
  );

  // 15. Birch Bark PBR (pale silver-white bark with dark horizontal lenticels)
  const birchSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 1, 2, 2.2, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(1515);
      albedo.fillStyle = '#d8d5cc';
      albedo.fillRect(0, 0, s, s);
      height.fill(0.65);
      rough.fill(0.82);
      ao.fill(0.92);
      for (let i = 0; i < Math.max(40, Math.floor(s * 0.45)); i++) {
        const y = rnd() * s;
        const x = rnd() * s;
        const w = s * (0.08 + rnd() * 0.25);
        const h = Math.max(1, s * (0.008 + rnd() * 0.018));
        albedo.fillStyle = i % 4 === 0 ? '#2b2824' : '#534e47';
        albedo.fillRect(x, y, w, h);
        const py = Math.floor(y) % s;
        for (let px = Math.floor(x); px < Math.min(s, Math.floor(x + w)); px++) {
          height[py * s + (px % s)] = 0.25;
          ao[py * s + (px % s)] = 0.45;
        }
      }
    }),
  );

  // 16. Moss & Forest Floor Cushion PBR
  const mossSet = trackSet(
    buildPbrMaps(size, maxAnisotropy, 2, 2, 2.6, ({ size: s, albedo, height, rough, ao }) => {
      const rnd = seeded(1616);
      for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
          const clump = Math.sin(x * 0.14) * Math.cos(y * 0.14) * 0.35 + 0.5;
          const h = Math.max(0, Math.min(1, clump + (rnd() - 0.5) * 0.3));
          const idx = y * s + x;
          height[idx] = h;
          rough[idx] = 0.94;
          ao[idx] = 0.65 + h * 0.35;
          const r = Math.round(42 + h * 26);
          const g = Math.round(78 + h * 44);
          const b = Math.round(28 + h * 18);
          albedo.fillStyle = `rgb(${r},${g},${b})`;
          albedo.fillRect(x, y, 1, 1);
        }
      }
    }),
  );

  const waterUniforms: WaterShaderUniforms = {
    uWaterTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.4).normalize() },
    uSkyColor: { value: new THREE.Color(0x9bc0d9) },
  };

  const waterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x124b60,
      normalMap: waterSet.normalMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.08,
      metalness: 0.62,
      envMapIntensity: 1.45,
      transparent: true,
      opacity: 0.84,
      side: THREE.DoubleSide,
    }),
  );
  waterMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
    shader.uniforms.uSunDir = waterUniforms.uSunDir;
    shader.uniforms.uSkyColor = waterUniforms.uSkyColor;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWaterTime;
         varying vec3 vWaterWorldPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 wp = modelMatrix * vec4(transformed, 1.0);
         float seaFactor = smoothstep(740.0, 960.0, length(wp.xz));
         float wave1 = sin(wp.x * 0.22 + uWaterTime * 1.8) * cos(wp.z * 0.19 - uWaterTime * 1.4);
         float wave2 = sin((wp.x + wp.z) * 0.48 - uWaterTime * 2.5);
         float oceanSwell = sin(wp.x * 0.055 + wp.z * 0.042 + uWaterTime * 1.15) * cos(wp.z * 0.065 - uWaterTime * 0.9);
         transformed.y += (wave1 * 0.065 + wave2 * 0.03) + seaFactor * oceanSwell * 0.24;
         vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWaterTime;
         uniform vec3 uSunDir;
         uniform vec3 uSkyColor;
         varying vec3 vWaterWorldPos;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 viewDirW = normalize(cameraPosition - vWaterWorldPos);
         float fresnel = pow(1.0 - max(dot(viewDirW, vec3(0.0, 1.0, 0.0)), 0.0), 3.4);
         float shimmer = sin(vWaterWorldPos.x * 0.9 + uWaterTime * 2.7) * cos(vWaterWorldPos.z * 0.85 - uWaterTime * 2.1);
         float seaF = smoothstep(740.0, 980.0, length(vWaterWorldPos.xz));
         vec3 skyRefl = mix(gl_FragColor.rgb, uSkyColor * 0.95, clamp(fresnel * 0.72 + 0.08, 0.0, 0.82));
         float foamCrest = smoothstep(0.68 - seaF * 0.12, 0.98, shimmer);
         skyRefl = mix(skyRefl, vec3(0.84, 0.93, 0.97), foamCrest * (0.16 + seaF * 0.14));
         gl_FragColor.rgb = skyRefl;
         #include <dithering_fragment>`,
      );
  };

  const waterfallMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xcbeaf7,
      normalMap: waterSet.normalMap,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.22,
      metalness: 0.18,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  waterfallMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterTime = waterUniforms.uWaterTime;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWaterTime;
         varying vec2 vWfUv;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vWfUv = uv;
         transformed.z += sin(uv.y * 12.0 + uWaterTime * 8.5 + uv.x * 6.0) * 0.12;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform float uWaterTime;
         varying vec2 vWfUv;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `float streak1 = sin(vWfUv.x * 26.0 + sin(vWfUv.y * 8.0 + uWaterTime * 7.0) * 1.4);
         float streak2 = cos(vWfUv.x * 42.0 - uWaterTime * 3.0 + vWfUv.y * 18.0 + uWaterTime * 11.0);
         float foam = smoothstep(0.15, 0.9, streak1 * 0.5 + streak2 * 0.5 + 0.35);
         float bottomFoam = 1.0 - smoothstep(0.0, 0.28, vWfUv.y);
         gl_FragColor.rgb = mix(vec3(0.32, 0.64, 0.78), vec3(0.92, 0.97, 1.0), clamp(foam * 0.75 + bottomFoam * 0.85, 0.0, 1.0));
         gl_FragColor.a = clamp(0.62 + foam * 0.26 + bottomFoam * 0.12, 0.45, 0.94);
         #include <dithering_fragment>`,
      );
  };

  const tiers: Record<BuildingTier, THREE.MeshStandardMaterial> = {
    twig: trackMat(
      new THREE.MeshStandardMaterial({
        map: twigSet.map,
        normalMap: twigSet.normalMap,
        roughnessMap: twigSet.roughnessMap,
        aoMap: twigSet.aoMap,
        roughness: 0.95,
        metalness: 0.02,
      }),
    ),
    wood: trackMat(
      new THREE.MeshStandardMaterial({
        map: woodSet.map,
        normalMap: woodSet.normalMap,
        roughnessMap: woodSet.roughnessMap,
        aoMap: woodSet.aoMap,
        roughness: 0.85,
        metalness: 0.04,
      }),
    ),
    stone: trackMat(
      new THREE.MeshStandardMaterial({
        map: stoneSet.map,
        normalMap: stoneSet.normalMap,
        roughnessMap: stoneSet.roughnessMap,
        aoMap: stoneSet.aoMap,
        roughness: 0.92,
        metalness: 0.05,
      }),
    ),
    metal: trackMat(
      new THREE.MeshStandardMaterial({
        map: metalSet.map,
        normalMap: metalSet.normalMap,
        roughnessMap: metalSet.roughnessMap,
        metalnessMap: metalSet.metalnessMap,
        aoMap: metalSet.aoMap,
        roughness: 0.85,
        metalness: 0.9,
      }),
    ),
    armored: trackMat(
      new THREE.MeshStandardMaterial({
        map: armoredSet.map,
        normalMap: armoredSet.normalMap,
        roughnessMap: armoredSet.roughnessMap,
        metalnessMap: armoredSet.metalnessMap,
        aoMap: armoredSet.aoMap,
        roughness: 0.8,
        metalness: 0.95,
      }),
    ),
  };

  return {
    tiers,
    ghostValid: trackMat(
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.45, depthWrite: false }),
    ),
    ghostInvalid: trackMat(
      new THREE.MeshStandardMaterial({ color: 0xef4444, transparent: true, opacity: 0.45, depthWrite: false }),
    ),
    concrete: trackMat(
      new THREE.MeshStandardMaterial({
        map: concreteSet.map,
        normalMap: concreteSet.normalMap,
        roughnessMap: concreteSet.roughnessMap,
        aoMap: concreteSet.aoMap,
        roughness: 0.94,
        metalness: 0.04,
      }),
    ),
    rustMetal: trackMat(
      new THREE.MeshStandardMaterial({
        map: rustSet.map,
        normalMap: rustSet.normalMap,
        roughnessMap: rustSet.roughnessMap,
        metalnessMap: rustSet.metalnessMap,
        aoMap: rustSet.aoMap,
        roughness: 0.92,
        metalness: 0.85,
      }),
    ),
    darkSteel: trackMat(
      new THREE.MeshStandardMaterial({
        map: gunmetalSet.map,
        normalMap: gunmetalSet.normalMap,
        roughnessMap: gunmetalSet.roughnessMap,
        metalnessMap: gunmetalSet.metalnessMap,
        roughness: 0.85,
        metalness: 0.92,
      }),
    ),
    crateWood: trackMat(
      new THREE.MeshStandardMaterial({
        map: woodSet.map,
        normalMap: woodSet.normalMap,
        roughnessMap: woodSet.roughnessMap,
        aoMap: woodSet.aoMap,
        color: 0xcba675,
        roughness: 0.85,
        metalness: 0.04,
      }),
    ),
    crateMilitary: trackMat(
      new THREE.MeshStandardMaterial({
        map: armoredSet.map,
        normalMap: armoredSet.normalMap,
        roughnessMap: armoredSet.roughnessMap,
        color: 0x4b5f41,
        roughness: 0.65,
        metalness: 0.38,
      }),
    ),
    crateElite: trackMat(
      new THREE.MeshStandardMaterial({
        map: armoredSet.map,
        normalMap: armoredSet.normalMap,
        roughnessMap: armoredSet.roughnessMap,
        color: 0x2c4239,
        emissive: 0x1e2b12,
        roughness: 0.38,
        metalness: 0.68,
      }),
    ),
    crateMedical: trackMat(
      new THREE.MeshStandardMaterial({
        map: armoredSet.map,
        normalMap: armoredSet.normalMap,
        roughnessMap: armoredSet.roughnessMap,
        color: 0xe2e8f0,
        roughness: 0.52,
        metalness: 0.15,
      }),
    ),
    crateComponent: trackMat(
      new THREE.MeshStandardMaterial({
        map: armoredSet.map,
        normalMap: armoredSet.normalMap,
        roughnessMap: armoredSet.roughnessMap,
        color: 0xc28a2d,
        roughness: 0.56,
        metalness: 0.44,
      }),
    ),
    crateSecret: trackMat(
      new THREE.MeshStandardMaterial({
        map: armoredSet.map,
        normalMap: armoredSet.normalMap,
        roughnessMap: armoredSet.roughnessMap,
        color: 0x2a2733,
        emissive: 0x220d12,
        roughness: 0.42,
        metalness: 0.72,
      }),
    ),
    barrelRed: trackMat(
      new THREE.MeshStandardMaterial({
        map: rustSet.map,
        normalMap: rustSet.normalMap,
        roughnessMap: rustSet.roughnessMap,
        color: 0xb8352d,
        roughness: 0.58,
        metalness: 0.55,
      }),
    ),
    barrelBlue: trackMat(
      new THREE.MeshStandardMaterial({
        map: rustSet.map,
        normalMap: rustSet.normalMap,
        roughnessMap: rustSet.roughnessMap,
        color: 0x35699b,
        roughness: 0.58,
        metalness: 0.55,
      }),
    ),
    airdropCrate: trackMat(
      new THREE.MeshStandardMaterial({
        map: armoredSet.map,
        normalMap: armoredSet.normalMap,
        roughnessMap: armoredSet.roughnessMap,
        color: 0x325847,
        roughness: 0.5,
        metalness: 0.55,
      }),
    ),
    terrain: trackMat(
      new THREE.MeshStandardMaterial({
        map: terrainSet.map,
        normalMap: terrainSet.normalMap,
        normalScale: new THREE.Vector2(0.92, 0.92),
        roughnessMap: terrainSet.roughnessMap,
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
      }),
    ),
    water: waterMat,
    waterUniforms,
    waterNormal: waterSet.normalMap,
    ice: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xbfe2f2,
        normalMap: rockSet.normalMap,
        normalScale: new THREE.Vector2(0.28, 0.28),
        roughness: 0.16,
        metalness: 0.18,
        envMapIntensity: 1.25,
        transparent: true,
        opacity: 0.88,
      }),
    ),
    waterfall: waterfallMat,
    bark: trackMat(
      new THREE.MeshStandardMaterial({
        map: barkSet.map,
        normalMap: barkSet.normalMap,
        roughnessMap: barkSet.roughnessMap,
        aoMap: barkSet.aoMap,
        roughness: 0.94,
        metalness: 0.02,
      }),
    ),
    birchBark: trackMat(
      new THREE.MeshStandardMaterial({
        map: birchSet.map,
        normalMap: birchSet.normalMap,
        roughnessMap: birchSet.roughnessMap,
        aoMap: birchSet.aoMap,
        roughness: 0.84,
        metalness: 0.02,
      }),
    ),
    dryBark: trackMat(
      new THREE.MeshStandardMaterial({
        map: barkSet.map,
        normalMap: barkSet.normalMap,
        roughnessMap: barkSet.roughnessMap,
        color: 0x9b9085,
        roughness: 0.96,
        metalness: 0.01,
      }),
    ),
    foliage: trackMat(
      new THREE.MeshStandardMaterial({
        map: foliageSet.map,
        normalMap: foliageSet.normalMap,
        roughnessMap: foliageSet.roughnessMap,
        aoMap: foliageSet.aoMap,
        roughness: 0.86,
        metalness: 0.02,
      }),
    ),
    snowFoliage: trackMat(
      new THREE.MeshStandardMaterial({
        map: foliageSet.map,
        normalMap: foliageSet.normalMap,
        roughnessMap: foliageSet.roughnessMap,
        color: 0xcfe0dc,
        roughness: 0.78,
        metalness: 0.03,
      }),
    ),
    dryFoliage: trackMat(
      new THREE.MeshStandardMaterial({
        map: foliageSet.map,
        normalMap: foliageSet.normalMap,
        roughnessMap: foliageSet.roughnessMap,
        color: 0xc29e4c,
        roughness: 0.9,
        metalness: 0.01,
      }),
    ),
    swampFoliage: trackMat(
      new THREE.MeshStandardMaterial({
        map: foliageSet.map,
        normalMap: foliageSet.normalMap,
        roughnessMap: foliageSet.roughnessMap,
        color: 0x62743b,
        roughness: 0.88,
        metalness: 0.02,
      }),
    ),
    moss: trackMat(
      new THREE.MeshStandardMaterial({
        map: mossSet.map,
        normalMap: mossSet.normalMap,
        roughnessMap: mossSet.roughnessMap,
        aoMap: mossSet.aoMap,
        roughness: 0.95,
        metalness: 0.01,
      }),
    ),
    reed: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6f7f3f,
        roughness: 0.88,
        metalness: 0.01,
        side: THREE.DoubleSide,
      }),
    ),
    flower: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.75,
        metalness: 0.01,
        side: THREE.DoubleSide,
      }),
    ),
    rock: trackMat(
      new THREE.MeshStandardMaterial({
        map: rockSet.map,
        normalMap: rockSet.normalMap,
        roughnessMap: rockSet.roughnessMap,
        aoMap: rockSet.aoMap,
        roughness: 0.92,
        metalness: 0.05,
      }),
    ),
    metalOre: trackMat(
      new THREE.MeshStandardMaterial({
        map: rustSet.map,
        normalMap: rustSet.normalMap,
        roughnessMap: rustSet.roughnessMap,
        color: 0xc96c3b,
        roughness: 0.42,
        metalness: 0.78,
      }),
    ),
    hqmOre: trackMat(
      new THREE.MeshStandardMaterial({
        map: gunmetalSet.map,
        normalMap: gunmetalSet.normalMap,
        roughnessMap: gunmetalSet.roughnessMap,
        color: 0x7dd3fc,
        roughness: 0.25,
        metalness: 0.92,
      }),
    ),
    sulfurOre: trackMat(
      new THREE.MeshStandardMaterial({
        map: rockSet.map,
        normalMap: rockSet.normalMap,
        roughnessMap: rockSet.roughnessMap,
        color: 0xe6c32e,
        roughness: 0.48,
        metalness: 0.18,
      }),
    ),
    hempLeaf: trackMat(
      new THREE.MeshStandardMaterial({
        map: foliageSet.map,
        normalMap: foliageSet.normalMap,
        color: 0x56a33e,
        roughness: 0.8,
        metalness: 0.02,
      }),
    ),
    carBody: trackMat(
      new THREE.MeshStandardMaterial({
        map: rustSet.map,
        normalMap: rustSet.normalMap,
        roughnessMap: rustSet.roughnessMap,
        metalnessMap: rustSet.metalnessMap,
        color: 0x8f9aa3,
        roughness: 0.68,
        metalness: 0.62,
      }),
    ),
    carGlass: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x22333f,
        roughness: 0.18,
        metalness: 0.35,
        transparent: true,
        opacity: 0.62,
      }),
    ),
    tireRubber: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1b1d1f,
        roughness: 0.94,
        metalness: 0.04,
      }),
    ),
    tarpCanvas: trackMat(
      new THREE.MeshStandardMaterial({
        map: fabricSet.map,
        normalMap: fabricSet.normalMap,
        roughnessMap: fabricSet.roughnessMap,
        color: 0x627358,
        roughness: 0.88,
        metalness: 0.03,
        side: THREE.DoubleSide,
      }),
    ),
    skin: trackMat(
      new THREE.MeshStandardMaterial({
        normalMap: fabricSet.normalMap,
        normalScale: new THREE.Vector2(0.18, 0.18),
        color: 0xc99c7a,
        roughness: 0.76,
        metalness: 0.02,
      }),
    ),
    tacticalFabric: trackMat(
      new THREE.MeshStandardMaterial({
        map: fabricSet.map,
        normalMap: fabricSet.normalMap,
        roughnessMap: fabricSet.roughnessMap,
        color: 0x4b5744,
        roughness: 0.88,
        metalness: 0.05,
      }),
    ),
    hazmatSuit: trackMat(
      new THREE.MeshStandardMaterial({
        map: fabricSet.map,
        normalMap: fabricSet.normalMap,
        roughnessMap: fabricSet.roughnessMap,
        color: 0xeab308,
        roughness: 0.48,
        metalness: 0.12,
      }),
    ),
    scientistSuit: trackMat(
      new THREE.MeshStandardMaterial({
        map: fabricSet.map,
        normalMap: fabricSet.normalMap,
        roughnessMap: fabricSet.roughnessMap,
        color: 0x2f7ea3,
        roughness: 0.55,
        metalness: 0.18,
      }),
    ),
    traderCloth: trackMat(
      new THREE.MeshStandardMaterial({
        map: fabricSet.map,
        normalMap: fabricSet.normalMap,
        roughnessMap: fabricSet.roughnessMap,
        color: 0x73563a,
        roughness: 0.86,
        metalness: 0.04,
      }),
    ),
    pantsFabric: trackMat(
      new THREE.MeshStandardMaterial({
        map: fabricSet.map,
        normalMap: fabricSet.normalMap,
        roughnessMap: fabricSet.roughnessMap,
        color: 0x2d3238,
        roughness: 0.9,
        metalness: 0.04,
      }),
    ),
    gunmetal: trackMat(
      new THREE.MeshStandardMaterial({
        map: gunmetalSet.map,
        normalMap: gunmetalSet.normalMap,
        roughnessMap: gunmetalSet.roughnessMap,
        metalnessMap: gunmetalSet.metalnessMap,
        roughness: 0.82,
        metalness: 0.92,
      }),
    ),
    walnutWood: trackMat(
      new THREE.MeshStandardMaterial({
        map: woodSet.map,
        normalMap: woodSet.normalMap,
        roughnessMap: woodSet.roughnessMap,
        color: 0x6b4226,
        roughness: 0.68,
        metalness: 0.05,
      }),
    ),
    hazardYellow: trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd99b1e,
        roughness: 0.6,
        metalness: 0.25,
      }),
    ),
    dispose: () => {
      textures.forEach((t) => t.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
