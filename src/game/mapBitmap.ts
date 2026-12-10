import {
  getBiome,
  getRoadFactor,
  getTerrainHeight,
  getTerrainSlope,
  getWaterSurfaceAt,
  POIS,
  WORLD_HALF_SIZE,
} from '../shared/world.ts';

export const WORLD_MAP_PIXEL_SIZE = 650;

let cachedTerrainBitmap: HTMLCanvasElement | null = null;

export function getWorldTerrainBitmap(): HTMLCanvasElement {
  if (cachedTerrainBitmap) return cachedTerrainBitmap;

  const off = document.createElement('canvas');
  const size = WORLD_MAP_PIXEL_SIZE;
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d')!;
  const img = octx.createImageData(size, size);
  const step = (WORLD_HALF_SIZE * 2) / size;

  for (let py = 0; py < size; py++) {
    const wz = -WORLD_HALF_SIZE + py * step;
    for (let px = 0; px < size; px++) {
      const wx = -WORLD_HALF_SIZE + px * step;
      const biome = getBiome(wx, wz);
      const road = getRoadFactor(wx, wz);
      const water = getWaterSurfaceAt(wx, wz);
      const slope = getTerrainSlope(wx, wz);
      const h = getTerrainHeight(wx, wz);

      let r = 48;
      let g = 88;
      let b = 42;
      if (water.hasWater) {
        if (water.frozen) {
          r = 166;
          g = 205;
          b = 224;
        } else if (water.kind === 'swamp') {
          r = 34;
          g = 68;
          b = 60;
        } else {
          r = 22;
          g = 76;
          b = 112;
        }
      } else if (biome === 'ocean') {
        r = 18;
        g = 56;
        b = 84;
      } else if (biome === 'beach') {
        r = 194;
        g = 172;
        b = 120;
      } else if (biome === 'swamp') {
        r = 52;
        g = 70;
        b = 38;
      } else if (biome === 'plains') {
        r = 76;
        g = 118;
        b = 46;
      } else if (biome === 'snow') {
        r = 216;
        g = 228;
        b = 238;
      } else if (biome === 'desert') {
        r = 182;
        g = 148;
        b = 92;
      } else if (biome === 'mountain') {
        r = 104;
        g = 108;
        b = 114;
      }

      if (!water.hasWater && biome !== 'ocean') {
        const shade =
          1 +
          Math.min(0.24, Math.max(-0.22, (h - 14) * 0.006)) -
          Math.min(0.24, slope * 0.36);
        r = Math.max(0, Math.min(255, Math.round(r * shade)));
        g = Math.max(0, Math.min(255, Math.round(g * shade)));
        b = Math.max(0, Math.min(255, Math.round(b * shade)));
      }

      if (road > 0.25 && !water.hasWater && biome !== 'ocean') {
        r = 92;
        g = 86;
        b = 80;
      }

      const idx = (py * size + px) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = 255;
    }
  }

  octx.putImageData(img, 0, 0);
  cachedTerrainBitmap = off;
  return off;
}

const BIOME_LABELS_RU: Record<string, string> = {
  forest: 'Хвойный лес',
  plains: 'Равнины',
  swamp: 'Болота',
  snow: 'Снежный хребет',
  desert: 'Пустошь',
  mountain: 'Горы',
  beach: 'Побережье',
  ocean: 'Открытый океан',
};

export function getWorldLocationLabel(x: number, z: number): string {
  for (const poi of POIS) {
    const dist = Math.hypot(x - poi.x, z - poi.z);
    if (dist <= Math.max(40, poi.radius * 1.35)) {
      return poi.name;
    }
  }
  const biome = getBiome(x, z);
  return BIOME_LABELS_RU[biome] || biome;
}
