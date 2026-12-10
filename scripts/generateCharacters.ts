import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import * as THREE from 'three';

export type CharacterId = 'female_bald' | 'female_dark' | 'male_bearded';

interface CharacterConfig {
  id: CharacterId;
  isMale: boolean;
  heightScale: number;
  skinBase: [number, number, number];
  skinShadow: [number, number, number];
  lipColor: [number, number, number];
  browColor: [number, number, number];
  irisColor: [number, number, number];
  eyeAsian: boolean;
  hasHair: boolean;
  hairStyle: 'none' | 'short_layered' | 'long_parted';
  hasBeard: boolean;
  hairColor: [number, number, number];
  hairHighlight: [number, number, number];
  swimwearType: 'onepiece' | 'boardshorts';
}

const CHARACTERS: CharacterConfig[] = [
  {
    id: 'female_bald',
    isMale: false,
    heightScale: 1.0,
    skinBase: [204, 157, 130],
    skinShadow: [152, 108, 86],
    lipColor: [164, 102, 92],
    browColor: [68, 52, 42],
    irisColor: [62, 46, 36],
    eyeAsian: false,
    hasHair: false,
    hairStyle: 'none',
    hasBeard: false,
    hairColor: [30, 23, 20],
    hairHighlight: [58, 44, 38],
    swimwearType: 'onepiece',
  },
  {
    id: 'female_dark',
    isMale: false,
    heightScale: 0.995,
    skinBase: [199, 152, 121],
    skinShadow: [148, 104, 79],
    lipColor: [158, 96, 86],
    browColor: [36, 26, 22],
    irisColor: [42, 30, 24],
    eyeAsian: true,
    hasHair: true,
    hairStyle: 'short_layered',
    hasBeard: false,
    hairColor: [28, 21, 18],
    hairHighlight: [60, 44, 36],
    swimwearType: 'onepiece',
  },
  {
    id: 'male_bearded',
    isMale: true,
    heightScale: 1.055,
    skinBase: [193, 143, 114],
    skinShadow: [138, 94, 71],
    lipColor: [150, 92, 82],
    browColor: [34, 24, 20],
    irisColor: [50, 38, 30],
    eyeAsian: false,
    hasHair: true,
    hairStyle: 'long_parted',
    hasBeard: true,
    hairColor: [24, 19, 17],
    hairHighlight: [56, 42, 35],
    swimwearType: 'boardshorts',
  },
];

// =========================================================
// PURE NODE PNG ENCODER (RGBA -> PNG Buffer)
// =========================================================
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length, false);
  out[4] = type.charCodeAt(0);
  out[5] = type.charCodeAt(1);
  out[6] = type.charCodeAt(2);
  out[7] = type.charCodeAt(3);
  out.set(data, 8);
  const crcVal = crc32(out.subarray(4, 8 + data.length));
  dv.setUint32(8 + data.length, crcVal, false);
  return out;
}

function encodePngRgba(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }
  const compressed = zlib.deflateSync(raw, { level: 6 });

  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const c1 = pngChunk('IHDR', ihdr);
  const c2 = pngChunk('IDAT', compressed);
  const c3 = pngChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(sig.length + c1.length + c2.length + c3.length);
  let off = 0;
  out.set(sig, off); off += sig.length;
  out.set(c1, off); off += c1.length;
  out.set(c2, off); off += c2.length;
  out.set(c3, off);
  return out;
}

// =========================================================
// MATH & PROCEDURAL TEXTURE HELPERS
// =========================================================
function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function valueNoise2(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}
function fbm2(x: number, y: number): number {
  return valueNoise2(x, y) * 0.55 + valueNoise2(x * 2.13, y * 2.13) * 0.3 + valueNoise2(x * 4.41, y * 4.41) * 0.15;
}

// UV Atlas Layout for Skin Texture (512x512):
// - Left half (u: 0..0.5, v: 0..0.55): Torso & Pelvis front/back cylindrical UV (u=0.25 front center, u=0.0/0.5 back)
// - Left top (u: 0..0.5, v: 0.55..1.0): Face & Head cylindrical UV (u=0.25 front center of face!)
// - Right bottom (u: 0.5..1.0, v: 0..0.5): Arms & Hands (with fingernails near v=0.42..0.48)
// - Right top (u: 0.5..1.0, v: 0.5..1.0): Legs & Bare Feet (with toenails near v=0.92..0.98)
function generateSkinTextures(cfg: CharacterConfig): {
  albedoPng: Uint8Array;
  normalPng: Uint8Array;
  roughnessPng: Uint8Array;
} {
  const W = 512;
  const H = 512;
  const albedo = new Uint8Array(W * H * 4);
  const heightMap = new Float32Array(W * H);
  const roughMap = new Float32Array(W * H);

  for (let py = 0; py < H; py++) {
    const v = 1 - (py + 0.5) / H; // v=1 top, v=0 bottom
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W;
      const idx = py * W + px;

      const grain = fbm2(u * 48, v * 48);
      const pore = valueNoise2(u * 165, v * 165);
      let r = lerp(cfg.skinBase[0], cfg.skinShadow[0], (1 - grain) * 0.18);
      let g = lerp(cfg.skinBase[1], cfg.skinShadow[1], (1 - grain) * 0.18);
      let b = lerp(cfg.skinBase[2], cfg.skinShadow[2], (1 - grain) * 0.18);
      let hVal = 0.5 + (pore - 0.5) * 0.12 + (grain - 0.5) * 0.08;
      let rough = 0.66 + (grain - 0.5) * 0.08;

      if (u < 0.5 && v >= 0.55) {
        // HEAD & FACE REGION (u in [0..0.5], v in [0.55..1.0])
        // Center of face is u=0.25; v_head in [0..1]
        const fu = (u - 0.25) / 0.25; // -1..1 (front is around -0.45..+0.45)
        const fv = (v - 0.55) / 0.45; // 0 = neck/chin, 1 = skull crown

        // Forehead & cheek warmth + specular sheen
        const cheekL = Math.hypot((fu + 0.17) * 1.4, (fv - 0.43) * 1.8);
        const cheekR = Math.hypot((fu - 0.17) * 1.4, (fv - 0.43) * 1.8);
        const blush = Math.max(smoothstep(0.28, 0.0, cheekL), smoothstep(0.28, 0.0, cheekR));
        r = lerp(r, r + 14, blush * 0.45);
        g = lerp(g, g - 2, blush * 0.45);
        b = lerp(b, b - 4, blush * 0.45);

        // Subtle under-chin modeling that fades cleanly to 0 at neck seam
        const jawShad =
          smoothstep(0.02, 0.11, fv) *
          smoothstep(0.24, 0.09, fv) *
          smoothstep(0.58, 0.0, Math.abs(fu));
        r = lerp(r, cfg.skinShadow[0], jawShad * 0.34);
        g = lerp(g, cfg.skinShadow[1], jawShad * 0.34);
        b = lerp(b, cfg.skinShadow[2], jawShad * 0.34);

        // Eye sockets & eyelid crease
        for (const side of [-1, 1]) {
          const ex = side * 0.125;
          const ey = 0.535;
          const dx = (fu - ex) / 0.068;
          const dy = (fv - ey) / (cfg.eyeAsian ? 0.026 : 0.032);
          const tilt = cfg.eyeAsian ? side * -0.14 : side * -0.05;
          const rdx = dx * Math.cos(tilt) - dy * Math.sin(tilt);
          const rdy = dx * Math.sin(tilt) + dy * Math.cos(tilt);
          const orbit = Math.hypot(rdx * 0.85, rdy * 0.65);

          // Subtle orbital shading around eyes
          const orbMask = smoothstep(1.65, 0.7, orbit);
          r = lerp(r, cfg.skinShadow[0], orbMask * 0.42);
          g = lerp(g, cfg.skinShadow[1], orbMask * 0.42);
          b = lerp(b, cfg.skinShadow[2], orbMask * 0.42);

          // Upper eyelid dark lash line
          const lashDist = Math.abs(rdy - 0.35 + rdx * rdx * 0.25) + Math.max(0, Math.abs(rdx) - 0.85) * 2.0;
          const lashMask = smoothstep(0.24, 0.04, lashDist);
          r = lerp(r, 34, lashMask * 0.78);
          g = lerp(g, 24, lashMask * 0.78);
          b = lerp(b, 20, lashMask * 0.78);

          // Eyebrow arc
          const browY = ey + 0.072 - Math.pow(Math.abs(fu - side * 0.13) / 0.09, 1.8) * 0.016;
          const browMask =
            smoothstep(0.088, 0.01, Math.abs(fu - side * 0.13)) *
            smoothstep(0.017, 0.004, Math.abs(fv - browY));
          const hairNoise = 0.75 + 0.25 * valueNoise2(u * 240, v * 120);
          r = lerp(r, cfg.browColor[0] * hairNoise, browMask * 0.88);
          g = lerp(g, cfg.browColor[1] * hairNoise, browMask * 0.88);
          b = lerp(b, cfg.browColor[2] * hairNoise, browMask * 0.88);
          hVal += browMask * 0.12;
        }

        // Nose bridge highlight & under-nose/nostril shadow
        const noseBridge = smoothstep(0.045, 0.0, Math.abs(fu)) * smoothstep(0.56, 0.45, fv) * smoothstep(0.37, 0.44, fv);
        r = lerp(r, r + 15, noseBridge * 0.35);
        g = lerp(g, g + 12, noseBridge * 0.35);
        b = lerp(b, b + 10, noseBridge * 0.35);
        rough = lerp(rough, 0.45, noseBridge * 0.6);

        const nostrilL = smoothstep(0.025, 0.005, Math.hypot(fu + 0.036, (fv - 0.385) * 1.4));
        const nostrilR = smoothstep(0.025, 0.005, Math.hypot(fu - 0.036, (fv - 0.385) * 1.4));
        const nost = Math.max(nostrilL, nostrilR);
        r = lerp(r, cfg.skinShadow[0] * 0.65, nost * 0.75);
        g = lerp(g, cfg.skinShadow[1] * 0.65, nost * 0.75);
        b = lerp(b, cfg.skinShadow[2] * 0.65, nost * 0.75);

        // Lips (fv ~ 0.295)
        const mouthDistX = Math.abs(fu) / 0.088;
        const lipShape = Math.max(0, 1 - mouthDistX * mouthDistX);
        const lipThickness = (cfg.isMale ? 0.02 : 0.024) * lipShape;
        const lipMask = smoothstep(lipThickness, lipThickness * 0.25, Math.abs(fv - 0.292));
        const mouthCrease = smoothstep(0.006, 0.001, Math.abs(fv - 0.292)) * smoothstep(0.082, 0.01, Math.abs(fu));
        r = lerp(r, cfg.lipColor[0], lipMask * 0.82);
        g = lerp(g, cfg.lipColor[1], lipMask * 0.82);
        b = lerp(b, cfg.lipColor[2], lipMask * 0.82);
        r = lerp(r, cfg.skinShadow[0] * 0.55, mouthCrease * 0.75);
        g = lerp(g, cfg.skinShadow[1] * 0.55, mouthCrease * 0.75);
        b = lerp(b, cfg.skinShadow[2] * 0.55, mouthCrease * 0.75);
        rough = lerp(rough, 0.46, lipMask * 0.65);

        // Male subtle facial stubble base under 3D beard
        if (cfg.hasBeard) {
          const stubbleArea =
            smoothstep(0.36, 0.22, fv) *
            smoothstep(0.02, 0.14, fv) *
            smoothstep(0.45, 0.25, Math.abs(fu));
          const mouthGap = smoothstep(0.035, 0.06, Math.hypot(fu * 0.9, (fv - 0.295) * 1.6));
          const st = stubbleArea * mouthGap * (0.55 + 0.45 * valueNoise2(u * 260, v * 260));
          r = lerp(r, cfg.hairColor[0] + 28, st * 0.52);
          g = lerp(g, cfg.hairColor[1] + 22, st * 0.52);
          b = lerp(b, cfg.hairColor[2] + 18, st * 0.52);
        }

        // Bald head warm crown specular variation
        if (!cfg.hasHair && fv > 0.72) {
          rough = lerp(rough, 0.44, smoothstep(0.72, 0.95, fv) * 0.65);
        }
      } else if (u < 0.5 && v < 0.55) {
        // TORSO & NECK REGION (u in [0..0.5], v in [0..0.55])
        const tu = (u - 0.25) / 0.25; // 0 = front center, +-1 = back
        const tv = v / 0.55; // 0 = crotch/hips, 1 = neck top

        // Clavicle & sternum shading
        const clav =
          smoothstep(0.04, 0.0, Math.abs(tv - 0.74 - Math.abs(tu) * 0.06)) *
          smoothstep(0.45, 0.08, Math.abs(tu));
        r = lerp(r, cfg.skinShadow[0], clav * 0.35);
        g = lerp(g, cfg.skinShadow[1], clav * 0.35);
        b = lerp(b, cfg.skinShadow[2], clav * 0.35);

        if (cfg.isMale) {
          // Pectoral lower crease + areola/nipple shading + 6-pack abs & linea alba
          const pecFold =
            smoothstep(0.026, 0.0, Math.abs(tv - 0.555 - Math.abs(tu) * 0.03)) *
            smoothstep(0.32, 0.05, Math.abs(tu)) *
            smoothstep(0.02, 0.08, Math.abs(tu));
          const lineaAlba =
            smoothstep(0.025, 0.0, Math.abs(tu)) *
            smoothstep(0.18, 0.26, tv) *
            smoothstep(0.64, 0.52, tv);
          let abShad = pecFold * 0.58 + lineaAlba * 0.42;
          for (const ay of [0.46, 0.37, 0.28]) {
            const band =
              smoothstep(0.022, 0.0, Math.abs(tv - ay)) *
              smoothstep(0.2, 0.03, Math.abs(tu));
            abShad = Math.max(abShad, band * 0.45);
          }
          // Navel
          const navel = smoothstep(0.022, 0.005, Math.hypot(tu * 1.4, (tv - 0.21) * 1.2));
          abShad = Math.max(abShad, navel * 0.8);

          r = lerp(r, cfg.skinShadow[0], abShad);
          g = lerp(g, cfg.skinShadow[1], abShad);
          b = lerp(b, cfg.skinShadow[2], abShad);

          // Male nipples
          for (const side of [-1, 1]) {
            const dNip = Math.hypot((tu - side * 0.175) * 1.8, (tv - 0.585) * 2.1);
            const nip = smoothstep(0.042, 0.015, dNip);
            r = lerp(r, cfg.skinShadow[0] * 0.78, nip * 0.75);
            g = lerp(g, cfg.skinShadow[1] * 0.72, nip * 0.75);
            b = lerp(b, cfg.skinShadow[2] * 0.72, nip * 0.75);
          }
        }

        // Back spine groove shading
        const spineDist = Math.min(Math.abs(tu - 1), Math.abs(tu + 1));
        const spine = smoothstep(0.12, 0.0, spineDist) * smoothstep(0.08, 0.2, tv) * smoothstep(0.85, 0.7, tv);
        r = lerp(r, cfg.skinShadow[0], spine * 0.5);
        g = lerp(g, cfg.skinShadow[1], spine * 0.5);
        b = lerp(b, cfg.skinShadow[2], spine * 0.5);
      } else {
        // ARMS / LEGS / HANDS / FEET (u in [0.5..1.0])
        // Subtle anatomical knee/elbow warmth & joint creases + light nail tint at very top of hand/foot bands
        const subV = v < 0.5 ? v / 0.5 : (v - 0.5) / 0.5;
        if (subV > 0.88) {
          // Fingertips / Toetips nail sheen band
          const nailMask = smoothstep(0.91, 0.96, subV) * smoothstep(0.12, 0.45, Math.sin(u * Math.PI * 24) * 0.5 + 0.5);
          r = lerp(r, Math.min(245, r + 26), nailMask * 0.55);
          g = lerp(g, Math.min(230, g + 22), nailMask * 0.55);
          b = lerp(b, Math.min(225, b + 20), nailMask * 0.55);
          rough = lerp(rough, 0.34, nailMask);
        }
        // Subtle knee / elbow warmth
        const jointZone = smoothstep(0.14, 0.0, Math.abs(subV - 0.48));
        r = lerp(r, r + 8, jointZone * 0.28);
        g = lerp(g, g - 2, jointZone * 0.28);
      }

      albedo[idx * 4] = clamp(Math.round(r), 0, 255);
      albedo[idx * 4 + 1] = clamp(Math.round(g), 0, 255);
      albedo[idx * 4 + 2] = clamp(Math.round(b), 0, 255);
      albedo[idx * 4 + 3] = 255;
      heightMap[idx] = hVal;
      roughMap[idx] = rough;
    }
  }

  return {
    albedoPng: encodePngRgba(W, H, albedo),
    normalPng: encodeNormalPng(W, H, heightMap, 2.4),
    roughnessPng: encodeGrayPng(W, H, roughMap),
  };
}

function generateSwimwearTextures(): {
  albedoPng: Uint8Array;
  normalPng: Uint8Array;
  roughnessPng: Uint8Array;
} {
  const W = 512;
  const H = 512;
  const albedo = new Uint8Array(W * H * 4);
  const heightMap = new Float32Array(W * H);
  const roughMap = new Float32Array(W * H);

  // Purple-indigo base (#483da8) + diagonal cyan/violet criss-cross lattice + bright neon lime (#48eb46) & cyan-teal (#28d6b8) splashes
  for (let py = 0; py < H; py++) {
    const v = 1 - (py + 0.5) / H;
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W;
      const idx = py * W + px;

      const weave = (Math.sin(px * 1.6) * 0.5 + 0.5) * 0.5 + (Math.sin(py * 1.6) * 0.5 + 0.5) * 0.5;
      let r = 68 + weave * 10;
      let g = 58 + weave * 8;
      let b = 166 + weave * 14;
      let hVal = 0.5 + (weave - 0.5) * 0.14;
      let rough = 0.44 + (weave - 0.5) * 0.08;

      // Criss-cross diagonal grid lines
      const d1 = Math.abs(((u * 9 + v * 9) % 1) - 0.5);
      const d2 = Math.abs(((u * 9 - v * 9 + 12) % 1) - 0.5);
      const line1 = smoothstep(0.055, 0.015, d1);
      const line2 = smoothstep(0.045, 0.012, d2);
      if (line1 > 0.01) {
        r = lerp(r, 126, line1 * 0.72);
        g = lerp(g, 134, line1 * 0.72);
        b = lerp(b, 245, line1 * 0.72);
      }
      if (line2 > 0.01) {
        r = lerp(r, 82, line2 * 0.65);
        g = lerp(g, 206, line2 * 0.65);
        b = lerp(b, 218, line2 * 0.65);
      }

      // Organic angular teal-cyan splashes
      const warpX = fbm2(u * 5.2 + 1.3, v * 5.2 + 4.1) * 0.28;
      const warpY = fbm2(u * 5.2 + 8.7, v * 5.2 + 2.4) * 0.28;
      const nTeal = fbm2((u + warpX) * 6.4, (v + warpY) * 6.4);
      const tealMask = smoothstep(0.56, 0.62, nTeal);
      if (tealMask > 0.01) {
        r = lerp(r, 40, tealMask * 0.92);
        g = lerp(g, 210, tealMask * 0.92);
        b = lerp(b, 186, tealMask * 0.92);
      }

      // Jagged neon lime-green camo bursts
      const nLime = fbm2((u - warpY * 0.8) * 7.5 + 14.2, (v + warpX * 0.8) * 7.5 + 6.9);
      const limeMask = smoothstep(0.60, 0.65, nLime);
      if (limeMask > 0.01) {
        r = lerp(r, 76, limeMask * 0.96);
        g = lerp(g, 236, limeMask * 0.96);
        b = lerp(b, 72, limeMask * 0.96);
        rough = lerp(rough, 0.4, limeMask);
      }

      // Dark trim band on top edge (waistband / strap trim when v > 0.86)
      if (v > 0.86) {
        const trim = smoothstep(0.86, 0.89, v);
        r = lerp(r, 34, trim);
        g = lerp(g, 37, trim);
        b = lerp(b, 50, trim);
        rough = lerp(rough, 0.65, trim);
        hVal += trim * 0.18;
      }

      albedo[idx * 4] = clamp(Math.round(r), 0, 255);
      albedo[idx * 4 + 1] = clamp(Math.round(g), 0, 255);
      albedo[idx * 4 + 2] = clamp(Math.round(b), 0, 255);
      albedo[idx * 4 + 3] = 255;
      heightMap[idx] = hVal;
      roughMap[idx] = rough;
    }
  }

  return {
    albedoPng: encodePngRgba(W, H, albedo),
    normalPng: encodeNormalPng(W, H, heightMap, 2.0),
    roughnessPng: encodeGrayPng(W, H, roughMap),
  };
}

function generateHairTextures(cfg: CharacterConfig): {
  albedoPng: Uint8Array;
  normalPng: Uint8Array;
} {
  const W = 256;
  const H = 256;
  const albedo = new Uint8Array(W * H * 4);
  const heightMap = new Float32Array(W * H);

  for (let py = 0; py < H; py++) {
    const v = 1 - (py + 0.5) / H;
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W;
      const idx = py * W + px;
      const strand = Math.sin(u * 190 + valueNoise2(u * 14, v * 5) * 4.5) * 0.5 + 0.5;
      const clumping = fbm2(u * 26, v * 6);
      const t = strand * 0.55 + clumping * 0.45;
      const tipFade = smoothstep(0.0, 0.25, v);
      const r = lerp(cfg.hairColor[0] * 0.82, cfg.hairHighlight[0], t) * (0.78 + 0.22 * tipFade);
      const g = lerp(cfg.hairColor[1] * 0.82, cfg.hairHighlight[1], t) * (0.78 + 0.22 * tipFade);
      const b = lerp(cfg.hairColor[2] * 0.82, cfg.hairHighlight[2], t) * (0.78 + 0.22 * tipFade);
      albedo[idx * 4] = clamp(Math.round(r), 0, 255);
      albedo[idx * 4 + 1] = clamp(Math.round(g), 0, 255);
      albedo[idx * 4 + 2] = clamp(Math.round(b), 0, 255);
      albedo[idx * 4 + 3] = 255;
      heightMap[idx] = 0.5 + (t - 0.5) * 0.45;
    }
  }
  return {
    albedoPng: encodePngRgba(W, H, albedo),
    normalPng: encodeNormalPng(W, H, heightMap, 3.0),
  };
}

function generateEyeTexture(iris: [number, number, number]): Uint8Array {
  const W = 128;
  const H = 128;
  const albedo = new Uint8Array(W * H * 4);
  for (let py = 0; py < H; py++) {
    const v = 1 - (py + 0.5) / H;
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W;
      const idx = py * W + px;
      const dist = Math.hypot(u - 0.5, v - 0.5);
      // Warm realistic sclera with subtle pink corner tint
      let r = 236;
      let g = 231;
      let b = 226;
      const edgeTint = smoothstep(0.28, 0.5, dist);
      r = lerp(r, 214, edgeTint * 0.35);
      g = lerp(g, 192, edgeTint * 0.35);
      b = lerp(b, 188, edgeTint * 0.35);

      if (dist < 0.23) {
        const angle = Math.atan2(v - 0.5, u - 0.5);
        const fiber = 0.82 + 0.32 * valueNoise2(Math.cos(angle) * 14, Math.sin(angle) * 14);
        const limbal = smoothstep(0.18, 0.23, dist);
        r = lerp(iris[0] * fiber, 24, limbal * 0.8);
        g = lerp(iris[1] * fiber, 18, limbal * 0.8);
        b = lerp(iris[2] * fiber, 16, limbal * 0.8);
      }
      if (dist < 0.095) {
        const pup = smoothstep(0.095, 0.075, dist);
        r = lerp(r, 10, pup);
        g = lerp(g, 10, pup);
        b = lerp(b, 12, pup);
      }
      albedo[idx * 4] = clamp(Math.round(r), 0, 255);
      albedo[idx * 4 + 1] = clamp(Math.round(g), 0, 255);
      albedo[idx * 4 + 2] = clamp(Math.round(b), 0, 255);
      albedo[idx * 4 + 3] = 255;
    }
  }
  return encodePngRgba(W, H, albedo);
}

function generateSolidTexture(rgb: [number, number, number]): Uint8Array {
  const rgba = new Uint8Array([rgb[0], rgb[1], rgb[2], 255, rgb[0], rgb[1], rgb[2], 255, rgb[0], rgb[1], rgb[2], 255, rgb[0], rgb[1], rgb[2], 255]);
  return encodePngRgba(2, 2, rgba);
}

function encodeNormalPng(w: number, h: number, heightMap: Float32Array, strength: number): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const xm = (x - 1 + w) % w;
      const xp = (x + 1) % w;
      const ym = Math.max(0, y - 1);
      const yp = Math.min(h - 1, y + 1);
      const dx = (heightMap[y * w + xp] - heightMap[y * w + xm]) * strength;
      const dy = (heightMap[yp * w + x] - heightMap[ym * w + x]) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const nx = -dx * invLen;
      const ny = dy * invLen;
      const nz = invLen;
      const idx = (y * w + x) * 4;
      rgba[idx] = clamp(Math.round((nx * 0.5 + 0.5) * 255), 0, 255);
      rgba[idx + 1] = clamp(Math.round((ny * 0.5 + 0.5) * 255), 0, 255);
      rgba[idx + 2] = clamp(Math.round((nz * 0.5 + 0.5) * 255), 0, 255);
      rgba[idx + 3] = 255;
    }
  }
  return encodePngRgba(w, h, rgba);
}

function encodeGrayPng(w: number, h: number, vals: Float32Array): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const g = clamp(Math.round(vals[i] * 255), 0, 255);
    rgba[i * 4] = g;
    rgba[i * 4 + 1] = g;
    rgba[i * 4 + 2] = g;
    rgba[i * 4 + 3] = 255;
  }
  return encodePngRgba(w, h, rgba);
}

// =========================================================
// SKELETON DEFINITION (25 Standardized Humanoid Bones)
// =========================================================
const BONE_NAMES = [
  'Root',           // 0
  'Hips',           // 1
  'Spine',          // 2
  'Chest',          // 3
  'Neck',           // 4
  'Head',           // 5
  'LeftShoulder',   // 6
  'LeftUpperArm',   // 7
  'LeftForearm',    // 8
  'LeftHand',       // 9
  'LeftFingers',    // 10
  'LeftThumb',      // 11
  'RightShoulder',  // 12
  'RightUpperArm',  // 13
  'RightForearm',   // 14
  'RightHand',      // 15
  'RightFingers',   // 16
  'RightThumb',     // 17
  'WeaponAttach',   // 18
  'LeftUpLeg',      // 19
  'LeftLeg',        // 20
  'LeftFoot',       // 21
  'RightUpLeg',     // 22
  'RightLeg',       // 23
  'RightFoot',      // 24
] as const;

type BoneName = (typeof BONE_NAMES)[number];
const BONE_INDEX: Record<BoneName, number> = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i])) as Record<BoneName, number>;

interface BoneDef {
  name: BoneName;
  parent: number;
  worldPos: [number, number, number];
}

function buildSkeletonDefs(cfg: CharacterConfig): BoneDef[] {
  const s = cfg.heightScale;
  const shX = cfg.isMale ? 0.215 : 0.175;
  const hipX = cfg.isMale ? 0.105 : 0.102;
  const armOutX = cfg.isMale ? 0.258 : 0.215;
  const handX = cfg.isMale ? 0.295 : 0.255;

  // Character faces +Z (+Y up): anatomical Left is +X, anatomical Right is -X
  return [
    { name: 'Root', parent: -1, worldPos: [0, 0, 0] },
    { name: 'Hips', parent: 0, worldPos: [0, 0.90 * s, 0] },
    { name: 'Spine', parent: 1, worldPos: [0, 1.07 * s, 0] },
    { name: 'Chest', parent: 2, worldPos: [0, 1.28 * s, 0] },
    { name: 'Neck', parent: 3, worldPos: [0, 1.44 * s, 0.005] },
    { name: 'Head', parent: 4, worldPos: [0, 1.54 * s, 0.01] },
    { name: 'LeftShoulder', parent: 3, worldPos: [shX * 0.48, 1.38 * s, 0] },
    { name: 'LeftUpperArm', parent: 6, worldPos: [shX, 1.37 * s, -0.005] },
    { name: 'LeftForearm', parent: 7, worldPos: [armOutX, 1.11 * s, -0.01] },
    { name: 'LeftHand', parent: 8, worldPos: [handX, 0.88 * s, 0.025] },
    { name: 'LeftFingers', parent: 9, worldPos: [handX + 0.008, 0.80 * s, 0.035] },
    { name: 'LeftThumb', parent: 9, worldPos: [handX - 0.024, 0.835 * s, 0.055] },
    { name: 'RightShoulder', parent: 3, worldPos: [-shX * 0.48, 1.38 * s, 0] },
    { name: 'RightUpperArm', parent: 12, worldPos: [-shX, 1.37 * s, -0.005] },
    { name: 'RightForearm', parent: 13, worldPos: [-armOutX, 1.11 * s, -0.01] },
    { name: 'RightHand', parent: 14, worldPos: [-handX, 0.88 * s, 0.025] },
    { name: 'RightFingers', parent: 15, worldPos: [-handX - 0.008, 0.80 * s, 0.035] },
    { name: 'RightThumb', parent: 15, worldPos: [-handX + 0.024, 0.835 * s, 0.055] },
    { name: 'WeaponAttach', parent: 15, worldPos: [-handX + 0.005, 0.82 * s, 0.045] },
    { name: 'LeftUpLeg', parent: 1, worldPos: [hipX, 0.86 * s, 0] },
    { name: 'LeftLeg', parent: 19, worldPos: [hipX + 0.022, 0.47 * s, 0.006] },
    { name: 'LeftFoot', parent: 20, worldPos: [hipX + 0.042, 0.075 * s, -0.01] },
    { name: 'RightUpLeg', parent: 1, worldPos: [-hipX, 0.86 * s, 0] },
    { name: 'RightLeg', parent: 22, worldPos: [-hipX - 0.022, 0.47 * s, 0.006] },
    { name: 'RightFoot', parent: 23, worldPos: [-hipX - 0.042, 0.075 * s, -0.01] },
  ];
}

// =========================================================
// SKINNED MESH ACCUMULATOR
// =========================================================
class SkinnedMeshBuilder {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  joints: number[] = [];
  weights: number[] = [];
  indices: number[] = [];

  addVertex(
    px: number, py: number, pz: number,
    nx: number, ny: number, nz: number,
    u: number, v: number,
    j0: number, w0: number,
    j1 = 0, w1 = 0,
    j2 = 0, w2 = 0,
    j3 = 0, w3 = 0,
  ): number {
    const idx = this.positions.length / 3;
    this.positions.push(px, py, pz);
    const len = Math.hypot(nx, ny, nz) || 1;
    this.normals.push(nx / len, ny / len, nz / len);
    this.uvs.push(u, v);
    const sum = w0 + w1 + w2 + w3 || 1;
    this.joints.push(j0, j1, j2, j3);
    this.weights.push(w0 / sum, w1 / sum, w2 / sum, w3 / sum);
    return idx;
  }

  addTri(a: number, b: number, c: number) {
    this.indices.push(a, b, c);
  }

  addQuad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d);
  }

  computeSmoothNormals() {
    const count = this.positions.length / 3;
    const acc = new Float32Array(count * 3);
    for (let i = 0; i < this.indices.length; i += 3) {
      const i0 = this.indices[i] * 3;
      const i1 = this.indices[i + 1] * 3;
      const i2 = this.indices[i + 2] * 3;
      const ax = this.positions[i1] - this.positions[i0];
      const ay = this.positions[i1 + 1] - this.positions[i0 + 1];
      const az = this.positions[i1 + 2] - this.positions[i0 + 2];
      const bx = this.positions[i2] - this.positions[i0];
      const by = this.positions[i2 + 1] - this.positions[i0 + 1];
      const bz = this.positions[i2 + 2] - this.positions[i0 + 2];
      const cx = ay * bz - az * by;
      const cy = az * bx - ax * bz;
      const cz = ax * by - ay * bx;
      acc[i0] += cx; acc[i0 + 1] += cy; acc[i0 + 2] += cz;
      acc[i1] += cx; acc[i1 + 1] += cy; acc[i1 + 2] += cz;
      acc[i2] += cx; acc[i2 + 1] += cy; acc[i2 + 2] += cz;
    }
    for (let i = 0; i < count; i++) {
      const k = i * 3;
      const l = Math.hypot(acc[k], acc[k + 1], acc[k + 2]) || 1;
      this.normals[k] = acc[k] / l;
      this.normals[k + 1] = acc[k + 1] / l;
      this.normals[k + 2] = acc[k + 2] / l;
    }
  }
}

// =========================================================
// ANATOMICAL BODY + HEAD + HANDS + FEET BUILDER
// =========================================================
function buildBodyMesh(cfg: CharacterConfig, bones: BoneDef[]): {
  body: SkinnedMeshBuilder;
  eyes: SkinnedMeshBuilder;
  swimwear: SkinnedMeshBuilder;
  drawstring: SkinnedMeshBuilder | null;
} {
  const s = cfg.heightScale;
  const body = new SkinnedMeshBuilder();
  const eyes = new SkinnedMeshBuilder();
  const swimwear = new SkinnedMeshBuilder();
  const drawstring = cfg.swimwearType === 'boardshorts' ? new SkinnedMeshBuilder() : null;

  // -------------------------------------------------------
  // 1. CONTINUOUS SCULPTED TORSO + PELVIS + NECK
  // -------------------------------------------------------
  const torsoSlices = 34;
  const torsoRadial = 32;
  const torsoRings: { verts: number[]; pts: [number, number, number][]; t: number }[] = [];

  for (let iy = 0; iy <= torsoSlices; iy++) {
    const t = iy / torsoSlices; // 0 = pelvis crotch/bottom (0.79*s), 1 = upper neck (1.55*s)
    const y = lerp(0.79 * s, 1.55 * s, t);

    // Anatomical width (rx) and depth (rz) along torso height
    let rx: number;
    let rz: number;
    let zOff = 0;
    if (cfg.isMale) {
      if (t < 0.20) {
        // Pelvis / Hips
        const k = t / 0.20;
        rx = lerp(0.115, 0.168, smoothstep(0, 1, k));
        rz = lerp(0.092, 0.116, smoothstep(0, 1, k));
      } else if (t < 0.48) {
        // Waist to lower ribcage
        const k = (t - 0.20) / 0.28;
        rx = lerp(0.168, 0.165, Math.sin(k * Math.PI * 0.5)) + k * 0.015;
        rz = lerp(0.116, 0.118, k);
      } else if (t < 0.78) {
        // Ribcage / Pecs / Deltoid flare
        const k = (t - 0.48) / 0.30;
        rx = lerp(0.180, 0.228, smoothstep(0, 0.85, k));
        rz = lerp(0.118, 0.132, Math.sin(k * Math.PI * 0.65));
      } else if (t < 0.86) {
        // Trapezius shoulder slope into neck
        const k = (t - 0.78) / 0.08;
        rx = lerp(0.228, 0.072, smoothstep(0, 1, k));
        rz = lerp(0.130, 0.068, smoothstep(0, 1, k));
        zOff = lerp(0, 0.008, k);
      } else {
        // Muscular neck column
        const k = (t - 0.86) / 0.14;
        rx = lerp(0.072, 0.064, k);
        rz = lerp(0.068, 0.064, k);
        zOff = lerp(0.008, 0.012, k);
      }
    } else {
      // Athletic Female Proportions
      if (t < 0.22) {
        // Hips & glutes flare
        const k = t / 0.22;
        rx = lerp(0.105, 0.172, smoothstep(0, 1, k));
        rz = lerp(0.088, 0.118, smoothstep(0, 1, k));
      } else if (t < 0.45) {
        // Slimmer athletic waist taper
        const k = (t - 0.22) / 0.23;
        rx = lerp(0.172, 0.132, Math.sin(k * Math.PI * 0.7));
        rz = lerp(0.118, 0.098, Math.sin(k * Math.PI * 0.7));
      } else if (t < 0.76) {
        // Ribcage, bust, and athletic shoulders
        const k = (t - 0.45) / 0.31;
        rx = lerp(0.132, 0.184, smoothstep(0, 0.9, k));
        rz = lerp(0.098, 0.116, Math.sin(k * Math.PI * 0.65));
      } else if (t < 0.85) {
        // Collarbone / trapezius taper
        const k = (t - 0.76) / 0.09;
        rx = lerp(0.184, 0.056, smoothstep(0, 1, k));
        rz = lerp(0.112, 0.056, smoothstep(0, 1, k));
        zOff = lerp(0, 0.008, k);
      } else {
        // Slender neck
        const k = (t - 0.85) / 0.15;
        rx = lerp(0.056, 0.052, k);
        rz = lerp(0.056, 0.052, k);
        zOff = lerp(0.008, 0.012, k);
      }
    }

    // Bone blending weights for this torso height
    let j0 = BONE_INDEX.Hips;
    let w0 = 1;
    let j1 = BONE_INDEX.Spine;
    let w1 = 0;
    if (t < 0.28) {
      j0 = BONE_INDEX.Hips; j1 = BONE_INDEX.Spine;
      w1 = smoothstep(0.12, 0.28, t); w0 = 1 - w1;
    } else if (t < 0.56) {
      j0 = BONE_INDEX.Spine; j1 = BONE_INDEX.Chest;
      w1 = smoothstep(0.35, 0.56, t); w0 = 1 - w1;
    } else if (t < 0.82) {
      j0 = BONE_INDEX.Chest; j1 = BONE_INDEX.Neck;
      w1 = smoothstep(0.72, 0.84, t); w0 = 1 - w1;
    } else {
      j0 = BONE_INDEX.Neck; j1 = BONE_INDEX.Head;
      w1 = smoothstep(0.88, 1.0, t) * 0.65; w0 = 1 - w1;
    }

    const verts: number[] = [];
    const pts: [number, number, number][] = [];
    for (let ir = 0; ir <= torsoRadial; ir++) {
      const frac = ir / torsoRadial; // 0 = back (-Z), 0.5 = front (+Z), 1 = back (-Z)
      const angle = frac * Math.PI * 2 - Math.PI; // -PI (+back) -> 0 (front +Z) -> +PI (back)
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);

      let localRx = rx;
      let localRz = rz;
      let localZOff = zOff;

      // Anatomical shaping around front/back
      // 1. Spine hollow at back (cosA < -0.6)
      if (cosA < -0.5 && t > 0.15 && t < 0.8) {
        const backDip = smoothstep(-0.5, -0.98, cosA) * 0.014;
        localRz -= backDip;
      }
      // 2. Glutes fullness at back pelvis
      if (cosA < -0.2 && t > 0.05 && t < 0.26) {
        const glute = Math.sin(smoothstep(0.05, 0.26, t) * Math.PI) * Math.abs(sinA) * 0.022;
        localRz += glute;
      }
      // 3. Chest / Bust / Pecs on front (cosA > 0.2)
      if (cosA > 0.1 && t > 0.50 && t < 0.74) {
        const chestBand = Math.sin(((t - 0.50) / 0.24) * Math.PI);
        const sideLobe = Math.pow(Math.max(0, Math.sin(Math.abs(angle) * 2.2)), 1.2);
        if (cfg.isMale) {
          // Broad pectoral plates + center sternum groove
          const pec = chestBand * (0.018 * sideLobe + 0.012 * cosA);
          const sternumDip = smoothstep(0.28, 0.0, Math.abs(sinA)) * chestBand * 0.008;
          localRz += pec - sternumDip;
        } else {
          // Feminine bust contour
          const bust = chestBand * (0.032 * sideLobe + 0.008 * cosA);
          const sternumDip = smoothstep(0.25, 0.0, Math.abs(sinA)) * chestBand * 0.014;
          localRz += bust - sternumDip;
        }
      }
      // 4. Male 6-pack abdominal definition
      if (cfg.isMale && cosA > 0.35 && t > 0.22 && t < 0.50) {
        const abBand = Math.sin(((t - 0.22) / 0.28) * Math.PI * 3);
        const abRidge = Math.max(0, abBand) * smoothstep(0.55, 0.15, Math.abs(sinA)) * smoothstep(0.15, 0.0, Math.abs(sinA) - 0.02) * 0.006;
        localRz += abRidge;
      }
      // 5. Close bottom cap of pelvis smoothly
      if (iy === 0) {
        localRx *= 0.35;
        localRz *= 0.35;
      }

      const px = sinA * localRx;
      const pz = cosA * localRz + localZOff;
      pts.push([px, y, pz]);

      // UV in torso atlas region: u in [0.0..0.5], v in [0.0..0.55]
      const u = frac * 0.5;
      const v = t * 0.55;
      const vi = body.addVertex(px, y, pz, sinA, 0, cosA, u, v, j0, w0, j1, w1);
      verts.push(vi);
    }
    torsoRings.push({ verts, pts, t });
  }

  for (let iy = 0; iy < torsoSlices; iy++) {
    for (let ir = 0; ir < torsoRadial; ir++) {
      const a = torsoRings[iy].verts[ir];
      const b = torsoRings[iy].verts[ir + 1];
      const c = torsoRings[iy + 1].verts[ir + 1];
      const d = torsoRings[iy + 1].verts[ir];
      body.addQuad(a, b, c, d);
    }
  }

  // -------------------------------------------------------
  // 2. SWIMWEAR MESH (Built cleanly over exact body surface)
  // -------------------------------------------------------
  if (cfg.swimwearType === 'onepiece') {
    // One-piece swimsuit covers torsoRings iy from t=0.01..0.78 with scoop neck & high-cut leg openings + shoulder straps
    const strapOffset = 0.0045;
    // Generate grid around torso from t=0.02 to t=0.77, matching scoop neckline & armholes
    const swRings: number[][] = [];
    const swSlices = 22;
    const swRad = 32;
    for (let iy = 0; iy <= swSlices; iy++) {
      const k = iy / swSlices; // 0 = crotch bottom (t=0.02), 1 = shoulder top (t=0.77)
      const tTarget = lerp(0.02, 0.77, k);
      const srcIdx = Math.min(torsoSlices - 1, Math.floor(tTarget * torsoSlices));
      const nextIdx = Math.min(torsoSlices, srcIdx + 1);
      const fracY = tTarget * torsoSlices - srcIdx;

      const row: number[] = [];
      for (let ir = 0; ir <= swRad; ir++) {
        const p0 = torsoRings[srcIdx].pts[ir];
        const p1 = torsoRings[nextIdx].pts[ir];
        let px = lerp(p0[0], p1[0], fracY);
        let py = lerp(p0[1], p1[1], fracY);
        let pz = lerp(p0[2], p1[2], fracY);
        const angle = (ir / swRad) * Math.PI * 2 - Math.PI;
        const sinA = Math.sin(angle);
        const cosA = Math.cos(angle);

        // High-cut leg openings on sides (lower t curves up on hips)
        if (k < 0.25 && Math.abs(sinA) > 0.35) {
          const lift = smoothstep(0.35, 0.95, Math.abs(sinA)) * (1 - k / 0.25) * 0.095;
          py += lift;
        }
        // Scoop neckline on front & back when k > 0.75 (narrows into two shoulder straps!)
        if (k > 0.74) {
          const strapK = (k - 0.74) / 0.26;
          // Center front & center back pull down below neckline while straps at |sinA| ~ 0.55..0.82 reach top!
          const isStrap = smoothstep(0.36, 0.52, Math.abs(sinA)) * smoothstep(0.95, 0.76, Math.abs(sinA));
          const drop = (1 - isStrap) * strapK * (cosA > 0 ? 0.145 : 0.17);
          py -= drop;
          // Also tighten straps slightly inward over clavicle
          if (isStrap > 0.2) {
            px *= lerp(1.0, 0.88, strapK);
          }
        }

        // Push radially outward along surface normal so swimsuit never z-fights skin
        const lenXZ = Math.hypot(px, pz) || 1;
        px += (px / lenXZ) * strapOffset;
        pz += (pz / lenXZ) * strapOffset;

        let j0 = BONE_INDEX.Hips;
        let w0 = 1;
        let j1 = BONE_INDEX.Spine;
        let w1 = 0;
        if (tTarget < 0.28) {
          w1 = smoothstep(0.12, 0.28, tTarget); w0 = 1 - w1;
        } else if (tTarget < 0.56) {
          j0 = BONE_INDEX.Spine; j1 = BONE_INDEX.Chest;
          w1 = smoothstep(0.35, 0.56, tTarget); w0 = 1 - w1;
        } else {
          j0 = BONE_INDEX.Chest; j1 = BONE_INDEX.Neck;
          w1 = smoothstep(0.72, 0.84, tTarget); w0 = 1 - w1;
        }

        const u = ir / swRad;
        const v = lerp(0.05, 0.84, k);
        row.push(swimwear.addVertex(px, py, pz, sinA, 0, cosA, u, v, j0, w0, j1, w1));
      }
      swRings.push(row);
    }

    for (let iy = 0; iy < swSlices; iy++) {
      for (let ir = 0; ir < swRad; ir++) {
        const angle = ((ir + 0.5) / swRad) * Math.PI * 2 - Math.PI;
        const sinA = Math.sin(angle);
        const cosA = Math.cos(angle);
        // Cut out open neck & armholes at upper rings (iy >= 17) leaving sleek straps!
        const k = (iy + 0.5) / swSlices;
        if (k > 0.78) {
          const inStrapBand = Math.abs(sinA) > 0.42 && Math.abs(sinA) < 0.84 && (cosA > -0.65);
          if (!inStrapBand) continue;
        }
        const a = swRings[iy][ir];
        const b = swRings[iy][ir + 1];
        const c = swRings[iy + 1][ir + 1];
        const d = swRings[iy + 1][ir];
        swimwear.addQuad(a, b, c, d);
      }
    }
  } else {
    // Male Boardshorts: Waistband (y = 0.94*s down to 0.78*s) + Two loose knee-length legs (y=0.84*s down to 0.52*s)
    // Waist / Hip upper shorts shell
    const wbSlices = 8;
    const wbRad = 32;
    const wbRings: number[][] = [];
    for (let iy = 0; iy <= wbSlices; iy++) {
      const k = iy / wbSlices; // 0 = 0.79*s, 1 = 0.945*s (waistband top)
      const y = lerp(0.79 * s, 0.945 * s, k);
      const rx = lerp(0.178, 0.172, k);
      const rz = lerp(0.128, 0.124, k);
      const row: number[] = [];
      for (let ir = 0; ir <= wbRad; ir++) {
        const angle = (ir / wbRad) * Math.PI * 2 - Math.PI;
        const sinA = Math.sin(angle);
        const cosA = Math.cos(angle);
        const px = sinA * rx;
        const pz = cosA * rz;
        const v = lerp(0.60, 0.98, k); // top band v > 0.86 triggers dark waistband in texture!
        row.push(swimwear.addVertex(px, y, pz, sinA, 0, cosA, ir / wbRad, v, BONE_INDEX.Hips, 0.85, BONE_INDEX.Spine, 0.15));
      }
      wbRings.push(row);
    }
    for (let iy = 0; iy < wbSlices; iy++) {
      for (let ir = 0; ir < wbRad; ir++) {
        swimwear.addQuad(wbRings[iy][ir], wbRings[iy][ir + 1], wbRings[iy + 1][ir + 1], wbRings[iy + 1][ir]);
      }
    }

    // Two wide athletic boardshort pant legs down to just above knee (y=0.52*s)
    for (const side of [-1, 1]) {
      const boneTop = side < 0 ? BONE_INDEX.RightUpLeg : BONE_INDEX.LeftUpLeg;
      const boneKnee = side < 0 ? BONE_INDEX.RightLeg : BONE_INDEX.LeftLeg;
      const hipPos = bones[boneTop].worldPos;
      const legRings: number[][] = [];
      const lSlices = 8;
      const lRad = 20;
      for (let iy = 0; iy <= lSlices; iy++) {
        const k = iy / lSlices; // 0 = hem at 0.51*s, 1 = hip join at 0.86*s
        const y = lerp(0.51 * s, 0.86 * s, k);
        const cx = lerp(hipPos[0] + side * 0.024, hipPos[0] * 0.86, k);
        const rx = lerp(0.095, 0.106, k);
        const rz = lerp(0.098, 0.114, k);
        const wKnee = smoothstep(0.4, 0.0, k) * 0.25;
        const row: number[] = [];
        for (let ir = 0; ir <= lRad; ir++) {
          const angle = (ir / lRad) * Math.PI * 2 - Math.PI;
          const sinA = Math.sin(angle);
          const cosA = Math.cos(angle);
          // Slight outward flare at hem
          const hemFlare = iy === 0 ? 1.04 : 1.0;
          const px = cx + sinA * rx * hemFlare;
          const pz = cosA * rz * hemFlare;
          row.push(swimwear.addVertex(px, y, pz, sinA, 0, cosA, ir / lRad, lerp(0.05, 0.62, k), boneTop, 1 - wKnee, boneKnee, wKnee));
        }
        legRings.push(row);
      }
      for (let iy = 0; iy < lSlices; iy++) {
        for (let ir = 0; ir < lRad; ir++) {
          swimwear.addQuad(legRings[iy][ir], legRings[iy][ir + 1], legRings[iy + 1][ir + 1], legRings[iy + 1][ir]);
        }
      }
    }

    // White knotted drawstring hanging at center waist front!
    if (drawstring) {
      const addTube = (pts: [number, number, number][], rad: number) => {
        const segs = 6;
        const rings: number[][] = [];
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const row: number[] = [];
          for (let j = 0; j <= segs; j++) {
            const a = (j / segs) * Math.PI * 2;
            row.push(
              drawstring.addVertex(
                p[0] + Math.cos(a) * rad,
                p[1],
                p[2] + Math.sin(a) * rad,
                Math.cos(a),
                0,
                Math.sin(a),
                j / segs,
                i / (pts.length - 1),
                BONE_INDEX.Hips,
                0.85,
                BONE_INDEX.Spine,
                0.15,
              ),
            );
          }
          rings.push(row);
        }
        for (let i = 0; i < pts.length - 1; i++) {
          for (let j = 0; j < segs; j++) {
            drawstring.addQuad(rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]);
          }
        }
      };
      // Left and right hanging cords + central knot
      addTube(
        [
          [-0.008, 0.922 * s, 0.130],
          [-0.013, 0.892 * s, 0.133],
          [-0.017, 0.858 * s, 0.134],
        ],
        0.0045,
      );
      addTube(
        [
          [0.008, 0.922 * s, 0.130],
          [0.013, 0.892 * s, 0.133],
          [0.017, 0.858 * s, 0.134],
        ],
        0.0045,
      );
      addTube(
        [
          [-0.014, 0.926 * s, 0.128],
          [0, 0.924 * s, 0.134],
          [0.014, 0.926 * s, 0.128],
        ],
        0.006,
      );
    }
  }

  // -------------------------------------------------------
  // 3. SCULPTED HEAD + DETAILED 3D FACE + EARS + EYEBALLS
  // -------------------------------------------------------
  const headCy = 1.625 * s;
  const headScaleX = cfg.isMale ? 0.088 : cfg.eyeAsian ? 0.085 : 0.081;
  const headScaleY = cfg.isMale ? 0.122 : 0.114;
  const headScaleZ = cfg.isMale ? 0.105 : 0.098;
  const hRingsCount = 28;
  const hRadCount = 36;
  const hRings: number[][] = [];

  for (let iy = 0; iy <= hRingsCount; iy++) {
    const t = iy / hRingsCount; // 0 = chin/neck base, 1 = top crown
    const phi = lerp(Math.PI * 0.96, 0.02, t);
    const sinP = Math.sin(phi);
    const cosP = Math.cos(phi);
    const row: number[] = [];

    for (let ir = 0; ir <= hRadCount; ir++) {
      const frac = ir / hRadCount;
      const theta = frac * Math.PI * 2 - Math.PI; // 0 = front (+Z)
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let px = sinP * sinT * headScaleX;
      let py = headCy + cosP * headScaleY;
      let pz = sinP * cosT * headScaleZ + 0.012;

      // Anatomical skull narrowing at jaw + broader cranium at temples
      if (t < 0.45) {
        const jawT = smoothstep(0.0, 0.45, t);
        const jawWidth = cfg.isMale ? lerp(0.68, 0.96, jawT) : lerp(0.56, 0.92, jawT);
        px *= jawWidth;
        // Chin protrusion forward
        if (cosT > 0.4 && t > 0.08 && t < 0.25) {
          pz += smoothstep(0.4, 0.95, cosT) * Math.sin(((t - 0.08) / 0.17) * Math.PI) * (cfg.isMale ? 0.018 : 0.013);
        }
      } else if (t > 0.65) {
        // Cranium back rounding
        if (cosT < 0) pz -= 0.01 * smoothstep(0.65, 0.9, t);
      }

      // Facial 3D sculpted relief (front face: cosT > 0.3)
      if (cosT > 0.25) {
        const absAz = Math.abs(sinT);
        // Cheekbones
        if (t > 0.36 && t < 0.56 && absAz > 0.22 && absAz < 0.62) {
          const ck = Math.sin(((t - 0.36) / 0.2) * Math.PI) * smoothstep(0.62, 0.4, absAz) * smoothstep(0.22, 0.4, absAz);
          pz += ck * (cfg.eyeAsian ? 0.014 : 0.010);
        }
        // Orbital Eye Sockets recessed slightly
        for (const side of [-1, 1]) {
          const ex = side * 0.28;
          const et = 0.54;
          const dEye = Math.hypot((sinT - ex) / 0.14, (t - et) / 0.065);
          if (dEye < 1.0) {
            pz -= (1 - dEye * dEye) * 0.011;
          }
        }
        // Brow ridge
        if (t > 0.58 && t < 0.68 && absAz < 0.45) {
          const br = Math.sin(((t - 0.58) / 0.10) * Math.PI) * smoothstep(0.45, 0.05, absAz);
          pz += br * (cfg.isMale ? 0.011 : 0.006);
        }
        // Protruding 3D Nose Bridge & Tip
        if (absAz < 0.16 && t > 0.36 && t < 0.58) {
          const noseProfile = smoothstep(0.16, 0.0, absAz) * Math.pow(smoothstep(0.58, 0.39, t), 0.75) * smoothstep(0.35, 0.39, t);
          pz += noseProfile * (cfg.eyeAsian ? 0.019 : 0.023);
        }
        // Protruding Upper & Lower Lips
        if (absAz < 0.20 && t > 0.24 && t < 0.35) {
          const mouthW = smoothstep(0.20, 0.0, absAz);
          const upper = Math.sin(smoothstep(0.295, 0.34, t) * Math.PI);
          const lower = Math.sin(smoothstep(0.245, 0.292, t) * Math.PI);
          pz += mouthW * (upper * 0.010 + lower * 0.009);
        }
      }

      // Neck socket smooth join at bottom (iy === 0)
      const headWeight = smoothstep(0.0, 0.22, t);
      const u = frac * 0.5; // [0..0.5], front center at u=0.25
      const v = 0.55 + t * 0.45; // [0.55..1.0]
      row.push(body.addVertex(px, py, pz, sinP * sinT, cosP, sinP * cosT, u, v, BONE_INDEX.Head, headWeight, BONE_INDEX.Neck, 1 - headWeight));
    }
    hRings.push(row);
  }
  for (let iy = 0; iy < hRingsCount; iy++) {
    for (let ir = 0; ir < hRadCount; ir++) {
      body.addQuad(hRings[iy][ir], hRings[iy][ir + 1], hRings[iy + 1][ir + 1], hRings[iy + 1][ir]);
    }
  }

  // Ears (Left & Right sculpted helices)
  for (const side of [-1, 1]) {
    const earX = side * (headScaleX * 0.96);
    const earY = headCy - 0.004;
    const earZ = 0.002;
    const earU = side < 0 ? 0.08 : 0.42;
    const earV = 0.78;
    const center = body.addVertex(earX + side * 0.006, earY, earZ, side, 0, 0, earU, earV, BONE_INDEX.Head, 1);
    const ePts = 10;
    const ring: number[] = [];
    for (let i = 0; i <= ePts; i++) {
      const a = (i / ePts) * Math.PI * 2;
      const ex = earX + (Math.cos(a) < 0 ? side * 0.012 : side * 0.002);
      const ey = earY + Math.sin(a) * 0.028;
      const ez = earZ + Math.cos(a) * 0.015;
      ring.push(body.addVertex(ex, ey, ez, side, Math.sin(a) * 0.3, Math.cos(a) * 0.3, earU, earV, BONE_INDEX.Head, 1));
    }
    for (let i = 0; i < ePts; i++) {
      if (side > 0) body.addTri(center, ring[i], ring[i + 1]);
      else body.addTri(center, ring[i + 1], ring[i]);
    }
  }

  // Eyeballs (Left & Right spherical spheres inside orbital sockets)
  for (const side of [-1, 1]) {
    const ex = side * (headScaleX * 0.36);
    const ey = headCy + headScaleY * 0.11;
    const ez = headScaleZ * 0.78 + 0.008;
    const rEye = 0.0135;
    const eRows = 10;
    const eCols = 14;
    const eGrid: number[][] = [];
    for (let i = 0; i <= eRows; i++) {
      const p = (i / eRows) * Math.PI;
      const row: number[] = [];
      for (let j = 0; j <= eCols; j++) {
        const th = (j / eCols) * Math.PI * 2 - Math.PI;
        const nx = Math.sin(p) * Math.sin(th);
        const ny = Math.cos(p);
        const nz = Math.sin(p) * Math.cos(th);
        // Map front hemisphere (+Z) into circular eye texture (0.5, 0.5)
        const u = 0.5 + nx * 0.48;
        const v = 0.5 + ny * 0.48;
        row.push(eyes.addVertex(ex + nx * rEye, ey + ny * rEye, ez + nz * rEye, nx, ny, nz, u, v, BONE_INDEX.Head, 1));
      }
      eGrid.push(row);
    }
    for (let i = 0; i < eRows; i++) {
      for (let j = 0; j < eCols; j++) {
        eyes.addQuad(eGrid[i][j], eGrid[i][j + 1], eGrid[i + 1][j + 1], eGrid[i + 1][j]);
      }
    }
  }

  // -------------------------------------------------------
  // 4. ARMS, SCULPTED PALMS & 5 ARTICULATED FINGERS
  // -------------------------------------------------------
  for (const side of [-1, 1]) {
    const bShoulder = side < 0 ? BONE_INDEX.RightShoulder : BONE_INDEX.LeftShoulder;
    const bUpper = side < 0 ? BONE_INDEX.RightUpperArm : BONE_INDEX.LeftUpperArm;
    const bForearm = side < 0 ? BONE_INDEX.RightForearm : BONE_INDEX.LeftForearm;
    const bHand = side < 0 ? BONE_INDEX.RightHand : BONE_INDEX.LeftHand;
    const bFingers = side < 0 ? BONE_INDEX.RightFingers : BONE_INDEX.LeftFingers;
    const bThumb = side < 0 ? BONE_INDEX.RightThumb : BONE_INDEX.LeftThumb;

    const pSho = bones[bUpper].worldPos;
    const pElb = bones[bForearm].worldPos;
    const pWri = bones[bHand].worldPos;

    // Continuous Shoulder -> Deltoid -> Bicep -> Elbow -> Forearm -> Wrist
    const aSlices = 18;
    const aRad = 16;
    const aRings: number[][] = [];
    for (let iy = 0; iy <= aSlices; iy++) {
      const t = iy / aSlices; // 0 = shoulder joint, 0.5 = elbow, 1 = wrist
      let cx: number; let cy: number; let cz: number;
      if (t < 0.5) {
        const k = t / 0.5;
        cx = lerp(pSho[0], pElb[0], k);
        cy = lerp(pSho[1], pElb[1], k);
        cz = lerp(pSho[2], pElb[2], k);
      } else {
        const k = (t - 0.5) / 0.5;
        cx = lerp(pElb[0], pWri[0], k);
        cy = lerp(pElb[1], pWri[1], k);
        cz = lerp(pElb[2], pWri[2], k);
      }
      // Muscular profile: deltoid bulge at t=0.08, bicep bulge at t=0.25, forearm bulge at t=0.65, slim wrist at 1.0
      const baseR = cfg.isMale ? 0.055 : 0.044;
      const radScale =
        iy === 0
          ? 0.85
          : t < 0.18
            ? lerp(1.05, 1.15, Math.sin((t / 0.18) * Math.PI * 0.6))
            : t < 0.5
              ? lerp(1.08, 0.86, smoothstep(0.18, 0.5, t))
              : t < 0.72
                ? lerp(0.86, 0.94, Math.sin(((t - 0.5) / 0.22) * Math.PI * 0.7))
                : lerp(0.92, 0.58, smoothstep(0.72, 1.0, t));
      const r = baseR * radScale;

      let j0 = bUpper; let w0 = 1; let j1 = bForearm; let w1 = 0;
      if (t < 0.14) {
        j0 = bShoulder; j1 = bUpper; w1 = smoothstep(0, 0.14, t); w0 = 1 - w1;
      } else if (t < 0.55) {
        j0 = bUpper; j1 = bForearm; w1 = smoothstep(0.38, 0.58, t); w0 = 1 - w1;
      } else {
        j0 = bForearm; j1 = bHand; w1 = smoothstep(0.84, 1.0, t); w0 = 1 - w1;
      }

      const row: number[] = [];
      for (let ir = 0; ir <= aRad; ir++) {
        const a = (ir / aRad) * Math.PI * 2;
        const px = cx + Math.cos(a) * r;
        const pz = cz + Math.sin(a) * r;
        const py = cy + (iy === 0 ? Math.max(0, Math.cos(a * 0.5)) * 0.015 : 0);
        const u = 0.5 + (ir / aRad) * 0.5;
        const v = lerp(0.05, 0.38, t);
        row.push(body.addVertex(px, py, pz, Math.cos(a), 0, Math.sin(a), u, v, j0, w0, j1, w1));
      }
      aRings.push(row);
    }
    for (let iy = 0; iy < aSlices; iy++) {
      for (let ir = 0; ir < aRad; ir++) {
        if (side > 0) body.addQuad(aRings[iy][ir], aRings[iy + 1][ir], aRings[iy + 1][ir + 1], aRings[iy][ir + 1]);
        else body.addQuad(aRings[iy][ir], aRings[iy][ir + 1], aRings[iy + 1][ir + 1], aRings[iy + 1][ir]);
      }
    }

    // Sculpted Palm (connecting wrist -> knuckle arch)
    const pScale = cfg.isMale ? 1.08 : 0.94;
    const palmSlices = 6;
    const palmRad = 14;
    const palmRings: number[][] = [];
    for (let iy = 0; iy <= palmSlices; iy++) {
      const k = iy / palmSlices; // 0 = wrist, 1 = knuckles
      const px0 = pWri[0] + side * (k * 0.006);
      const py0 = pWri[1] - k * 0.082 * pScale;
      const pz0 = pWri[2] + k * 0.014;
      const rx = lerp(0.025, 0.016, k) * pScale; // palm thickness
      const rz = lerp(0.032, 0.044, smoothstep(0, 0.85, k)) * pScale; // palm width across knuckles
      const row: number[] = [];
      for (let ir = 0; ir <= palmRad; ir++) {
        const a = (ir / palmRad) * Math.PI * 2;
        const u = 0.5 + (ir / palmRad) * 0.5;
        const v = lerp(0.38, 0.44, k);
        row.push(
          body.addVertex(
            px0 + Math.cos(a) * rx,
            py0,
            pz0 + Math.sin(a) * rz,
            Math.cos(a),
            0,
            Math.sin(a),
            u,
            v,
            bHand,
            1 - k * 0.25,
            bFingers,
            k * 0.25,
          ),
        );
      }
      palmRings.push(row);
    }
    for (let iy = 0; iy < palmSlices; iy++) {
      for (let ir = 0; ir < palmRad; ir++) {
        body.addQuad(palmRings[iy][ir], palmRings[iy][ir + 1], palmRings[iy + 1][ir + 1], palmRings[iy + 1][ir]);
      }
    }

    // Helper for sculpted curved 3-segment finger / thumb
    const addFinger = (
      baseX: number, baseY: number, baseZ: number,
      dirX: number, dirY: number, dirZ: number,
      curlDirX: number,
      len: number, radius: number,
      jRoot: number, jTip: number,
    ) => {
      const fSlices = 6;
      const fRad = 8;
      const fRings: number[][] = [];
      for (let iy = 0; iy <= fSlices; iy++) {
        const k = iy / fSlices;
        // Natural relaxed gentle inward curl toward palm matching reference screenshot!
        const curl = k * k * curlDirX;
        const cx = baseX + (dirX * k + curl) * len;
        const cy = baseY + dirY * k * len;
        const cz = baseZ + dirZ * k * len;
        const r = radius * lerp(1.0, 0.62, k) * (iy === fSlices ? 0.3 : 1.0);
        const wTip = smoothstep(0.15, 0.85, k);
        const row: number[] = [];
        for (let ir = 0; ir <= fRad; ir++) {
          const a = (ir / fRad) * Math.PI * 2;
          const u = 0.5 + (ir / fRad) * 0.5;
          const v = lerp(0.44, 0.495, k); // top hits fingernail region!
          row.push(
            body.addVertex(
              cx + Math.cos(a) * r,
              cy,
              cz + Math.sin(a) * r,
              Math.cos(a),
              iy === fSlices ? -0.5 : 0,
              Math.sin(a),
              u,
              v,
              jRoot,
              1 - wTip,
              jTip,
              wTip,
            ),
          );
        }
        fRings.push(row);
      }
      for (let iy = 0; iy < fSlices; iy++) {
        for (let ir = 0; ir < fRad; ir++) {
          body.addQuad(fRings[iy][ir], fRings[iy][ir + 1], fRings[iy + 1][ir + 1], fRings[iy + 1][ir]);
        }
      }
    };

    // 4 Fingers (Index, Middle, Ring, Pinky) + Opposable Thumb
    const knuckleY = pWri[1] - 0.080 * pScale;
    const fingerSpecs = [
      { zOff: 0.031, len: 0.078, rad: 0.0085 },  // Index
      { zOff: 0.011, len: 0.085, rad: 0.0090 },  // Middle
      { zOff: -0.009, len: 0.079, rad: 0.0084 }, // Ring
      { zOff: -0.028, len: 0.064, rad: 0.0074 }, // Pinky
    ];
    for (const fsSpec of fingerSpecs) {
      addFinger(
        pWri[0] + side * 0.004,
        knuckleY,
        pWri[2] + 0.014 + fsSpec.zOff * pScale,
        -side * 0.08,
        -0.98,
        0.04,
        -side * 0.24, // natural curled fingertips inward like screenshot
        fsSpec.len * pScale,
        fsSpec.rad * pScale,
        bHand,
        bFingers,
      );
    }
    // Thumb pointing forward/down-inward
    addFinger(
      pWri[0] - side * 0.008,
      pWri[1] - 0.036 * pScale,
      pWri[2] + 0.038 * pScale,
      -side * 0.28,
      -0.82,
      0.52,
      -side * 0.16,
      0.062 * pScale,
      0.0098 * pScale,
      bHand,
      bThumb,
    );
  }

  // -------------------------------------------------------
  // 5. LEGS & BARE FEET WITH 5 SCULPTED TOES
  // -------------------------------------------------------
  for (const side of [-1, 1]) {
    const bUpLeg = side < 0 ? BONE_INDEX.RightUpLeg : BONE_INDEX.LeftUpLeg;
    const bLeg = side < 0 ? BONE_INDEX.RightLeg : BONE_INDEX.LeftLeg;
    const bFoot = side < 0 ? BONE_INDEX.RightFoot : BONE_INDEX.LeftFoot;

    const pHip = bones[bUpLeg].worldPos;
    const pKnee = bones[bLeg].worldPos;
    const pAnk = bones[bFoot].worldPos;

    // Continuous Thigh -> Knee -> Calf -> Ankle
    const lSlices = 20;
    const lRad = 18;
    const lRings: number[][] = [];
    for (let iy = 0; iy <= lSlices; iy++) {
      const t = iy / lSlices; // 0 = hip socket, 0.5 = knee, 1 = ankle
      let cx: number; let cy: number; let cz: number;
      if (t < 0.5) {
        const k = t / 0.5;
        cx = lerp(pHip[0], pKnee[0], k);
        cy = lerp(pHip[1], pKnee[1], k);
        cz = lerp(pHip[2], pKnee[2], k);
      } else {
        const k = (t - 0.5) / 0.5;
        cx = lerp(pKnee[0], pAnk[0], k);
        cy = lerp(pKnee[1], pAnk[1], k);
        cz = lerp(pKnee[2], pAnk[2], k);
      }

      const thighBase = cfg.isMale ? 0.088 : 0.084;
      const rad =
        t < 0.5
          ? thighBase * lerp(1.06, 0.68, smoothstep(0.05, 0.5, t))
          : thighBase * (t < 0.72
              ? lerp(0.68, 0.76, Math.sin(((t - 0.5) / 0.22) * Math.PI * 0.7))
              : lerp(0.75, 0.44, smoothstep(0.72, 1.0, t)));

      let j0 = BONE_INDEX.Hips; let w0 = 1; let j1 = bUpLeg; let w1 = 0;
      if (t < 0.14) {
        j0 = BONE_INDEX.Hips; j1 = bUpLeg; w1 = smoothstep(0, 0.14, t); w0 = 1 - w1;
      } else if (t < 0.55) {
        j0 = bUpLeg; j1 = bLeg; w1 = smoothstep(0.40, 0.58, t); w0 = 1 - w1;
      } else {
        j0 = bLeg; j1 = bFoot; w1 = smoothstep(0.86, 1.0, t); w0 = 1 - w1;
      }

      const row: number[] = [];
      for (let ir = 0; ir <= lRad; ir++) {
        const a = (ir / lRad) * Math.PI * 2;
        const sinA = Math.sin(a);
        const cosA = Math.cos(a);
        // Sculpt calf fullness backward (sinA < 0 -> -Z) and knee cap forward
        let rzMod = 1.0;
        if (t > 0.55 && t < 0.85 && sinA < 0) rzMod = 1.12;
        const px = cx + cosA * rad;
        const pz = cz + sinA * rad * rzMod;
        const u = 0.5 + (ir / lRad) * 0.5;
        const v = lerp(0.52, 0.88, t);
        row.push(body.addVertex(px, cy, pz, cosA, 0, sinA, u, v, j0, w0, j1, w1));
      }
      lRings.push(row);
    }
    for (let iy = 0; iy < lSlices; iy++) {
      for (let ir = 0; ir < lRad; ir++) {
        if (side > 0) body.addQuad(lRings[iy][ir], lRings[iy + 1][ir], lRings[iy + 1][ir + 1], lRings[iy][ir + 1]);
        else body.addQuad(lRings[iy][ir], lRings[iy][ir + 1], lRings[iy + 1][ir + 1], lRings[iy + 1][ir]);
      }
    }

    // Bare Foot Sole + Arch + Instep (from ankle down to y=0.0, forward to z=+0.17)
    const fSlices = 7;
    const fRad = 14;
    const fRings: number[][] = [];
    for (let iz = 0; iz <= fSlices; iz++) {
      const k = iz / fSlices; // 0 = heel (-0.065), 1 = ball of foot (+0.125)
      const fz = pAnk[2] + lerp(-0.062, 0.125, k);
      const fx = pAnk[0] + side * k * 0.008;
      const rx = lerp(0.036, 0.048, smoothstep(0.1, 0.85, k)) * (iz === 0 ? 0.55 : 1.0);
      const ry = lerp(0.044, 0.022, k) * (iz === 0 ? 0.6 : 1.0);
      const cy = ry; // flat sole sits cleanly at y = 0!
      const row: number[] = [];
      for (let ir = 0; ir <= fRad; ir++) {
        const a = (ir / fRad) * Math.PI * 2;
        const rawY = cy + Math.sin(a) * ry;
        const py = Math.max(0, rawY);
        const px = fx + Math.cos(a) * rx;
        const u = 0.5 + (ir / fRad) * 0.5;
        const v = lerp(0.88, 0.94, k);
        row.push(body.addVertex(px, py, fz, Math.cos(a), Math.sin(a), iz === 0 ? -0.5 : 0, u, v, bFoot, 1));
      }
      fRings.push(row);
    }
    for (let iz = 0; iz < fSlices; iz++) {
      for (let ir = 0; ir < fRad; ir++) {
        body.addQuad(fRings[iz][ir], fRings[iz + 1][ir], fRings[iz + 1][ir + 1], fRings[iz][ir + 1]);
      }
    }

    // 5 Sculpted Toes on each Bare Foot
    const toeSpecs = [
      { xOff: -side * 0.028, len: 0.044, r: 0.0115 }, // Big toe (inner side)
      { xOff: -side * 0.009, len: 0.042, r: 0.0085 },
      { xOff: side * 0.009, len: 0.038, r: 0.0078 },
      { xOff: side * 0.025, len: 0.032, r: 0.0072 },
      { xOff: side * 0.039, len: 0.026, r: 0.0064 }, // Little toe
    ];
    for (const ts of toeSpecs) {
      const tSlices = 4;
      const tRad = 8;
      const tRings: number[][] = [];
      for (let iz = 0; iz <= tSlices; iz++) {
        const k = iz / tSlices;
        const zPos = pAnk[2] + 0.120 + k * ts.len;
        const r = ts.r * lerp(1.0, 0.65, k) * (iz === tSlices ? 0.35 : 1.0);
        const row: number[] = [];
        for (let ir = 0; ir <= tRad; ir++) {
          const a = (ir / tRad) * Math.PI * 2;
          const py = Math.max(0, r + Math.sin(a) * r * 0.85);
          const px = pAnk[0] + side * 0.008 + ts.xOff + Math.cos(a) * r;
          row.push(
            body.addVertex(
              px,
              py,
              zPos,
              Math.cos(a),
              Math.sin(a),
              iz === tSlices ? 0.6 : 0,
              0.5 + (ir / tRad) * 0.5,
              lerp(0.94, 0.99, k), // hits toenail UV band!
              bFoot,
              1,
            ),
          );
        }
        tRings.push(row);
      }
      for (let iz = 0; iz < tSlices; iz++) {
        for (let ir = 0; ir < tRad; ir++) {
          body.addQuad(tRings[iz][ir], tRings[iz + 1][ir], tRings[iz + 1][ir + 1], tRings[iz][ir + 1]);
        }
      }
    }
  }

  body.computeSmoothNormals();
  eyes.computeSmoothNormals();
  swimwear.computeSmoothNormals();
  drawstring?.computeSmoothNormals();

  return { body, eyes, swimwear, drawstring };
}

// =========================================================
// SEPARATE 3D HAIR & BEARD GEOMETRY BUILDER
// =========================================================
function buildHairAndBeard(cfg: CharacterConfig): {
  hair: SkinnedMeshBuilder | null;
  beard: SkinnedMeshBuilder | null;
} {
  const s = cfg.heightScale;
  const headCy = 1.625 * s;
  const headScaleX = cfg.isMale ? 0.088 : cfg.eyeAsian ? 0.085 : 0.081;
  const headScaleY = cfg.isMale ? 0.122 : 0.114;
  const headScaleZ = cfg.isMale ? 0.105 : 0.098;

  let hair: SkinnedMeshBuilder | null = null;
  let beard: SkinnedMeshBuilder | null = null;

  // Helper to sculpt a tapered 3D curved hair lock/ribbon skinned to Head (and optionally Neck)
  const addHairLock = (
    target: SkinnedMeshBuilder,
    pts: [number, number, number][],
    widths: number[],
    thickness: number,
    neckWeightEnd = 0,
  ) => {
    const segs = 6;
    const rings: number[][] = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const w = widths[i];
      const th = thickness * lerp(1.0, 0.45, i / (pts.length - 1));
      const wn = (i / (pts.length - 1)) * neckWeightEnd;
      // Tangent direction for perpendicular width cross-section
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const tx = next[0] - prev[0];
      const ty = next[1] - prev[1];
      const tz = next[2] - prev[2];
      // Outward radial normal from skull center
      const ox = p[0];
      const oy = (p[1] - headCy) * 0.4;
      const oz = p[2] - 0.012;
      const oLen = Math.hypot(ox, oy, oz) || 1;
      const nx = ox / oLen; const ny = oy / oLen; const nz = oz / oLen;
      // Side binormal = cross(tangent, normal)
      let bx = ty * nz - tz * ny;
      let by = tz * nx - tx * nz;
      let bz = tx * ny - ty * nx;
      const bLen = Math.hypot(bx, by, bz) || 1;
      bx /= bLen; by /= bLen; bz /= bLen;

      const row: number[] = [];
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        const c = Math.cos(a) * w;
        const si = Math.sin(a) * th;
        const vx = p[0] + bx * c + nx * si;
        const vy = p[1] + by * c + ny * si;
        const vz = p[2] + bz * c + nz * si;
        row.push(
          target.addVertex(
            vx, vy, vz,
            nx * Math.sin(a) + bx * Math.cos(a),
            ny * Math.sin(a) + by * Math.cos(a),
            nz * Math.sin(a) + bz * Math.cos(a),
            j / segs,
            1 - i / (pts.length - 1),
            BONE_INDEX.Head,
            1 - wn,
            BONE_INDEX.Neck,
            wn,
          ),
        );
      }
      rings.push(row);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      for (let j = 0; j < segs; j++) {
        target.addQuad(rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]);
      }
    }
  };

  if (cfg.hasHair && cfg.hairStyle === 'short_layered') {
    hair = new SkinnedMeshBuilder();
    // 1. Fitted Hair Cap around upper skull & back
    const cRows = 12;
    const cCols = 24;
    const capGrid: number[][] = [];
    for (let iy = 0; iy <= cRows; iy++) {
      const k = iy / cRows;
      const phi = lerp(Math.PI * 0.56, 0.02, k);
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const row: number[] = [];
      for (let ir = 0; ir <= cCols; ir++) {
        const theta = (ir / cCols) * Math.PI * 2 - Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        // Recess forehead edge up slightly so face is clean while nape goes low
        const frontLift = cosT > 0.15 ? smoothstep(0.15, 0.85, cosT) * (1 - k) * 0.025 : 0;
        const napeDrop = cosT < -0.25 ? smoothstep(-0.25, -0.85, cosT) * (1 - k) * 0.032 : 0;
        const thick = 0.0085 + 0.004 * Math.sin(k * Math.PI);
        const px = sinP * sinT * (headScaleX + thick);
        const py = headCy + cosP * (headScaleY + thick) + frontLift - napeDrop;
        const pz = sinP * cosT * (headScaleZ + thick) + 0.012;
        row.push(hair.addVertex(px, py, pz, sinP * sinT, cosP, sinP * cosT, ir / cCols, k, BONE_INDEX.Head, 1));
      }
      capGrid.push(row);
    }
    for (let iy = 0; iy < cRows; iy++) {
      for (let ir = 0; ir < cCols; ir++) {
        hair.addQuad(capGrid[iy][ir], capGrid[iy][ir + 1], capGrid[iy + 1][ir + 1], capGrid[iy + 1][ir]);
      }
    }

    // 2. Sculpted 3D side-swept bangs & layered temple/nape locks matching Female 2!
    for (let i = 0; i < 22; i++) {
      const frac = i / 21;
      const ang = lerp(-Math.PI * 0.96, Math.PI * 0.96, frac);
      const isFront = Math.cos(ang) > 0.25;
      const pts: [number, number, number][] = [];
      const widths: number[] = [];
      const steps = 6;
      for (let st = 0; st <= steps; st++) {
        const u = st / steps;
        const phi = lerp(0.32, isFront ? 0.92 : 1.56, u);
        // Side-swept diagonal bangs across forehead
        const sweep = isFront ? u * 0.28 : 0;
        const rBump = 0.009 + Math.sin(u * Math.PI) * 0.006;
        const px = Math.sin(phi) * Math.sin(ang + sweep) * (headScaleX + rBump);
        const py = headCy + Math.cos(phi) * (headScaleY + rBump);
        const pz = Math.sin(phi) * Math.cos(ang + sweep) * (headScaleZ + rBump) + 0.012;
        pts.push([px, py, pz]);
        widths.push(lerp(0.021, 0.005, Math.pow(u, 1.3)));
      }
      addHairLock(hair, pts, widths, 0.0065, isFront ? 0 : 0.12);
    }
    hair.computeSmoothNormals();
  } else if (cfg.hasHair && cfg.hairStyle === 'long_parted') {
    hair = new SkinnedMeshBuilder();
    // 1. Crown & nape hair shell (middle-parted top + fuller nape back)
    const cRows = 14;
    const cCols = 28;
    const capGrid: number[][] = [];
    for (let iy = 0; iy <= cRows; iy++) {
      const k = iy / cRows;
      const row: number[] = [];
      for (let ir = 0; ir <= cCols; ir++) {
        const theta = (ir / cCols) * Math.PI * 2 - Math.PI;
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const maxPhi = cosT < -0.15 ? lerp(Math.PI * 0.52, Math.PI * 0.68, smoothstep(-0.15, -0.75, cosT)) : Math.PI * 0.50;
        const phi = lerp(maxPhi, 0.02, k);
        const sinP = Math.sin(phi);
        const cosP = Math.cos(phi);
        // Subtle center-part valley on crown
        const partDip = cosT > 0 ? smoothstep(0.18, 0.0, Math.abs(sinT)) * 0.005 : 0;
        const thick = 0.009 + 0.005 * (1 - k) - partDip;
        const frontLift = cosT > 0.2 ? smoothstep(0.2, 0.9, cosT) * (1 - k) * 0.022 : 0;
        const px = sinP * sinT * (headScaleX + thick);
        const py = headCy + cosP * (headScaleY + thick) + frontLift;
        const pz = sinP * cosT * (headScaleZ + thick) + 0.012;
        row.push(hair.addVertex(px, py, pz, sinP * sinT, cosP, sinP * cosT, ir / cCols, k, BONE_INDEX.Head, 1));
      }
      capGrid.push(row);
    }
    for (let iy = 0; iy < cRows; iy++) {
      for (let ir = 0; ir < cCols; ir++) {
        hair.addQuad(capGrid[iy][ir], capGrid[iy][ir + 1], capGrid[iy + 1][ir + 1], capGrid[iy + 1][ir]);
      }
    }

    // 2. Long parted hair locks draping down sides of face, jawline, and neck/shoulders (32 smoothly overlapping locks!)
    for (let i = 0; i < 32; i++) {
      // Leave clean parted gap directly over center face while wrapping smoothly across back/nape
      const sideSign = i < 16 ? -1 : 1;
      const localFrac = (i % 16) / 15; // 0 = front temple near center part -> 1 = center back nape
      const startAng = sideSign * lerp(0.32, Math.PI * 0.99, localFrac);
      const pts: [number, number, number][] = [];
      const widths: number[] = [];
      const steps = 7;
      const dropLen = lerp(0.22, 0.265, localFrac) * s + (i % 2) * 0.014;
      for (let st = 0; st <= steps; st++) {
        const u = st / steps;
        const ang = startAng + sideSign * Math.sin(u * Math.PI * 0.75) * 0.12;
        const rOut = headScaleX + lerp(0.010, 0.026, Math.pow(u, 0.85));
        const rZ = headScaleZ + lerp(0.010, 0.022, Math.pow(u, 0.85));
        const startY = headCy + headScaleY * 0.62;
        const py = startY - u * dropLen;
        const px = Math.sin(ang) * rOut;
        const pz = Math.cos(ang) * rZ + 0.010 - u * 0.016;
        pts.push([px, py, pz]);
        widths.push(lerp(0.024, 0.006, Math.pow(u, 1.35)));
      }
      addHairLock(hair, pts, widths, 0.0085, 0.28);
    }
    hair.computeSmoothNormals();
  }

  // Male Beard & Mustache Geometry
  if (cfg.hasBeard) {
    beard = new SkinnedMeshBuilder();
    const bSlices = 9;
    const bRad = 18;
    const bGrid: number[][] = [];
    for (let iy = 0; iy <= bSlices; iy++) {
      const k = iy / bSlices; // 0 = under chin bottom (tHead=0.05), 1 = upper cheek/sideburn (tHead=0.40)
      const tHead = lerp(0.05, 0.40, k);
      const phi = lerp(Math.PI * 0.94, Math.PI * 0.62, tHead / 0.45);
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const jawWidth = lerp(0.68, 0.96, smoothstep(0.0, 0.45, tHead));
      const row: number[] = [];
      for (let ir = 0; ir <= bRad; ir++) {
        const theta = lerp(-1.28, 1.28, ir / bRad); // wraps from left sideburn across chin to right sideburn
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        const thick = 0.0065 + (1 - k) * 0.0055 * smoothstep(1.1, 0.2, Math.abs(theta));
        let px = sinP * sinT * (headScaleX * jawWidth + thick);
        let py = headCy + cosP * headScaleY - (1 - k) * 0.008;
        let pz = sinP * cosT * (headScaleZ + thick) + 0.012;
        if (cosT > 0.4 && tHead > 0.08 && tHead < 0.25) {
          pz += smoothstep(0.4, 0.95, cosT) * Math.sin(((tHead - 0.08) / 0.17) * Math.PI) * 0.020;
        }
        // Dip below lower lip in center so mouth remains clean
        if (k > 0.58 && Math.abs(theta) < 0.36) {
          py -= (k - 0.58) * 0.042 * smoothstep(0.36, 0.05, Math.abs(theta));
        }
        row.push(beard.addVertex(px, py, pz, sinT, -0.35, cosT, ir / bRad, k, BONE_INDEX.Head, 1));
      }
      bGrid.push(row);
    }
    for (let iy = 0; iy < bSlices; iy++) {
      for (let ir = 0; ir < bRad; ir++) {
        beard.addQuad(bGrid[iy][ir], bGrid[iy][ir + 1], bGrid[iy + 1][ir + 1], bGrid[iy + 1][ir]);
      }
    }

    // Separate sculpted Mustache bridging upper lip
    addHairLock(
      beard,
      [
        [-0.036, headCy - headScaleY * 0.43, headScaleZ * 0.88],
        [-0.016, headCy - headScaleY * 0.37, headScaleZ * 0.99],
        [0, headCy - headScaleY * 0.36, headScaleZ * 1.02],
        [0.016, headCy - headScaleY * 0.37, headScaleZ * 0.99],
        [0.036, headCy - headScaleY * 0.43, headScaleZ * 0.88],
      ],
      [0.005, 0.009, 0.008, 0.009, 0.005],
      0.006,
      0,
    );
    beard.computeSmoothNormals();
  }

  return { hair, beard };
}

// =========================================================
// ANIMATION KEYFRAME SYNTHESIS (12 Gameplay Clips)
// =========================================================
type BonePose = Partial<Record<BoneName, [number, number, number]>>; // Euler XYZ radians

function eulerToQuatArray(rx: number, ry: number, rz: number): [number, number, number, number] {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  return [q.x, q.y, q.z, q.w];
}

interface ClipDef {
  name: string;
  times: number[];
  poses: BonePose[];
  hipsOffsetY?: number[];
  hipsOffsetZ?: number[];
}

function buildAnimationClips(cfg: CharacterConfig): ClipDef[] {
  const s = cfg.heightScale;

  // Base natural arms-slightly-away stance matching screenshot!
  const restArmZ = cfg.isMale ? 0.14 : 0.13;
  const restElbowX = -0.14;

  const idle: ClipDef = {
    name: 'Idle',
    times: [0, 1.1, 2.2],
    hipsOffsetY: [0, 0.006 * s, 0],
    poses: [
      {
        Spine: [0.015, 0, 0],
        Chest: [0.02, 0, 0],
        RightUpperArm: [0.03, 0, -restArmZ],
        RightForearm: [restElbowX, 0, 0.04],
        LeftUpperArm: [0.03, 0, restArmZ],
        LeftForearm: [restElbowX, 0, -0.04],
        RightUpLeg: [0, 0, -0.045],
        LeftUpLeg: [0, 0, 0.045],
      },
      {
        Spine: [0.005, 0.02, 0],
        Chest: [0.035, 0.015, 0],
        Head: [-0.015, -0.02, 0],
        RightUpperArm: [0.02, 0, -restArmZ - 0.02],
        RightForearm: [restElbowX - 0.03, 0, 0.04],
        LeftUpperArm: [0.02, 0, restArmZ + 0.02],
        LeftForearm: [restElbowX - 0.03, 0, -0.04],
        RightUpLeg: [0, 0, -0.045],
        LeftUpLeg: [0, 0, 0.045],
      },
      {
        Spine: [0.015, 0, 0],
        Chest: [0.02, 0, 0],
        RightUpperArm: [0.03, 0, -restArmZ],
        RightForearm: [restElbowX, 0, 0.04],
        LeftUpperArm: [0.03, 0, restArmZ],
        LeftForearm: [restElbowX, 0, -0.04],
        RightUpLeg: [0, 0, -0.045],
        LeftUpLeg: [0, 0, 0.045],
      },
    ],
  };

  const walk: ClipDef = {
    name: 'Walk',
    times: [0, 0.25, 0.5, 0.75, 1.0],
    hipsOffsetY: [0, 0.025 * s, -0.01 * s, 0.025 * s, 0],
    poses: [
      {
        Hips: [0, 0.08, 0], Spine: [0.05, -0.06, 0], Chest: [0.03, -0.08, 0],
        RightUpLeg: [-0.48, 0, -0.03], RightLeg: [0.18, 0, 0], RightFoot: [-0.15, 0, 0],
        LeftUpLeg: [0.42, 0, 0.03], LeftLeg: [0.45, 0, 0], LeftFoot: [0.12, 0, 0],
        RightUpperArm: [0.36, 0, -restArmZ], RightForearm: [-0.32, 0, 0],
        LeftUpperArm: [-0.38, 0, restArmZ], LeftForearm: [-0.48, 0, 0],
      },
      {
        Hips: [0, 0, 0.02], Spine: [0.04, 0, 0], Chest: [0.02, 0, 0],
        RightUpLeg: [-0.08, 0, -0.03], RightLeg: [0.12, 0, 0], RightFoot: [0, 0, 0],
        LeftUpLeg: [0.18, 0, 0.03], LeftLeg: [0.68, 0, 0], LeftFoot: [-0.22, 0, 0],
        RightUpperArm: [0.06, 0, -restArmZ], RightForearm: [-0.25, 0, 0],
        LeftUpperArm: [-0.06, 0, restArmZ], LeftForearm: [-0.30, 0, 0],
      },
      {
        Hips: [0, -0.08, 0], Spine: [0.05, 0.06, 0], Chest: [0.03, 0.08, 0],
        RightUpLeg: [0.42, 0, -0.03], RightLeg: [0.45, 0, 0], RightFoot: [0.12, 0, 0],
        LeftUpLeg: [-0.48, 0, 0.03], LeftLeg: [0.18, 0, 0], LeftFoot: [-0.15, 0, 0],
        RightUpperArm: [-0.38, 0, -restArmZ], RightForearm: [-0.48, 0, 0],
        LeftUpperArm: [0.36, 0, restArmZ], LeftForearm: [-0.32, 0, 0],
      },
      {
        Hips: [0, 0, -0.02], Spine: [0.04, 0, 0], Chest: [0.02, 0, 0],
        RightUpLeg: [0.18, 0, -0.03], RightLeg: [0.68, 0, 0], RightFoot: [-0.22, 0, 0],
        LeftUpLeg: [-0.08, 0, 0.03], LeftLeg: [0.12, 0, 0], LeftFoot: [0, 0, 0],
        RightUpperArm: [-0.06, 0, -restArmZ], RightForearm: [-0.30, 0, 0],
        LeftUpperArm: [0.06, 0, restArmZ], LeftForearm: [-0.25, 0, 0],
      },
      {
        Hips: [0, 0.08, 0], Spine: [0.05, -0.06, 0], Chest: [0.03, -0.08, 0],
        RightUpLeg: [-0.48, 0, -0.03], RightLeg: [0.18, 0, 0], RightFoot: [-0.15, 0, 0],
        LeftUpLeg: [0.42, 0, 0.03], LeftLeg: [0.45, 0, 0], LeftFoot: [0.12, 0, 0],
        RightUpperArm: [0.36, 0, -restArmZ], RightForearm: [-0.32, 0, 0],
        LeftUpperArm: [-0.38, 0, restArmZ], LeftForearm: [-0.48, 0, 0],
      },
    ],
  };

  const run: ClipDef = {
    name: 'Run',
    times: [0, 0.16, 0.32, 0.48, 0.64],
    hipsOffsetY: [-0.04 * s, 0.04 * s, -0.04 * s, 0.04 * s, -0.04 * s],
    poses: [
      {
        Hips: [0.08, 0.14, 0], Spine: [0.14, -0.1, 0], Chest: [0.12, -0.12, 0],
        RightUpLeg: [-0.85, 0, -0.02], RightLeg: [0.22, 0, 0],
        LeftUpLeg: [0.65, 0, 0.02], LeftLeg: [0.95, 0, 0],
        RightUpperArm: [0.68, 0, -restArmZ - 0.05], RightForearm: [-1.15, 0, 0],
        LeftUpperArm: [-0.75, 0, restArmZ + 0.05], LeftForearm: [-1.35, 0, 0],
      },
      {
        Hips: [0.06, 0, 0], Spine: [0.12, 0, 0], Chest: [0.1, 0, 0],
        RightUpLeg: [-0.15, 0, -0.02], RightLeg: [0.28, 0, 0],
        LeftUpLeg: [-0.28, 0, 0.02], LeftLeg: [1.18, 0, 0],
        RightUpperArm: [0.08, 0, -restArmZ - 0.05], RightForearm: [-1.18, 0, 0],
        LeftUpperArm: [-0.08, 0, restArmZ + 0.05], LeftForearm: [-1.18, 0, 0],
      },
      {
        Hips: [0.08, -0.14, 0], Spine: [0.14, 0.1, 0], Chest: [0.12, 0.12, 0],
        RightUpLeg: [0.65, 0, -0.02], RightLeg: [0.95, 0, 0],
        LeftUpLeg: [-0.85, 0, 0.02], LeftLeg: [0.22, 0, 0],
        RightUpperArm: [-0.75, 0, -restArmZ - 0.05], RightForearm: [-1.35, 0, 0],
        LeftUpperArm: [0.68, 0, restArmZ + 0.05], LeftForearm: [-1.15, 0, 0],
      },
      {
        Hips: [0.06, 0, 0], Spine: [0.12, 0, 0], Chest: [0.1, 0, 0],
        RightUpLeg: [-0.28, 0, -0.02], RightLeg: [1.18, 0, 0],
        LeftUpLeg: [-0.15, 0, 0.02], LeftLeg: [0.28, 0, 0],
        RightUpperArm: [-0.08, 0, -restArmZ - 0.05], RightForearm: [-1.18, 0, 0],
        LeftUpperArm: [0.08, 0, restArmZ + 0.05], LeftForearm: [-1.18, 0, 0],
      },
      {
        Hips: [0.08, 0.14, 0], Spine: [0.14, -0.1, 0], Chest: [0.12, -0.12, 0],
        RightUpLeg: [-0.85, 0, -0.02], RightLeg: [0.22, 0, 0],
        LeftUpLeg: [0.65, 0, 0.02], LeftLeg: [0.95, 0, 0],
        RightUpperArm: [0.68, 0, -restArmZ - 0.05], RightForearm: [-1.15, 0, 0],
        LeftUpperArm: [-0.75, 0, restArmZ + 0.05], LeftForearm: [-1.35, 0, 0],
      },
    ],
  };

  const jump: ClipDef = {
    name: 'Jump',
    times: [0, 0.35, 0.7],
    hipsOffsetY: [0.04 * s, 0.08 * s, 0.04 * s],
    poses: [
      {
        Spine: [0.1, 0, 0],
        RightUpLeg: [-0.55, 0, -0.06], RightLeg: [0.85, 0, 0],
        LeftUpLeg: [-0.28, 0, 0.06], LeftLeg: [0.48, 0, 0],
        RightUpperArm: [-0.45, 0, -0.45], RightForearm: [-0.65, 0, 0],
        LeftUpperArm: [-0.45, 0, 0.45], LeftForearm: [-0.65, 0, 0],
      },
      {
        Spine: [0.05, 0, 0],
        RightUpLeg: [-0.45, 0, -0.06], RightLeg: [0.72, 0, 0],
        LeftUpLeg: [-0.38, 0, 0.06], LeftLeg: [0.62, 0, 0],
        RightUpperArm: [-0.32, 0, -0.55], RightForearm: [-0.55, 0, 0],
        LeftUpperArm: [-0.32, 0, 0.55], LeftForearm: [-0.55, 0, 0],
      },
      {
        Spine: [0.1, 0, 0],
        RightUpLeg: [-0.55, 0, -0.06], RightLeg: [0.85, 0, 0],
        LeftUpLeg: [-0.28, 0, 0.06], LeftLeg: [0.48, 0, 0],
        RightUpperArm: [-0.45, 0, -0.45], RightForearm: [-0.65, 0, 0],
        LeftUpperArm: [-0.45, 0, 0.45], LeftForearm: [-0.65, 0, 0],
      },
    ],
  };

  const crouchIdle: ClipDef = {
    name: 'CrouchIdle',
    times: [0, 1.0, 2.0],
    hipsOffsetY: [-0.28 * s, -0.272 * s, -0.28 * s],
    poses: [
      {
        Hips: [0.18, 0, 0], Spine: [0.22, 0, 0], Chest: [0.14, 0, 0], Head: [-0.28, 0, 0],
        RightUpLeg: [-1.05, -0.1, -0.08], RightLeg: [1.45, 0, 0], RightFoot: [-0.52, 0, 0],
        LeftUpLeg: [-0.88, 0.1, 0.08], LeftLeg: [1.28, 0, 0], LeftFoot: [-0.48, 0, 0],
        RightUpperArm: [-0.15, 0, -0.2], RightForearm: [-0.55, 0, 0],
        LeftUpperArm: [-0.15, 0, 0.2], LeftForearm: [-0.55, 0, 0],
      },
      {
        Hips: [0.18, 0, 0], Spine: [0.24, 0, 0], Chest: [0.16, 0, 0], Head: [-0.30, 0, 0],
        RightUpLeg: [-1.03, -0.1, -0.08], RightLeg: [1.43, 0, 0], RightFoot: [-0.52, 0, 0],
        LeftUpLeg: [-0.86, 0.1, 0.08], LeftLeg: [1.26, 0, 0], LeftFoot: [-0.48, 0, 0],
        RightUpperArm: [-0.16, 0, -0.22], RightForearm: [-0.58, 0, 0],
        LeftUpperArm: [-0.16, 0, 0.22], LeftForearm: [-0.58, 0, 0],
      },
      {
        Hips: [0.18, 0, 0], Spine: [0.22, 0, 0], Chest: [0.14, 0, 0], Head: [-0.28, 0, 0],
        RightUpLeg: [-1.05, -0.1, -0.08], RightLeg: [1.45, 0, 0], RightFoot: [-0.52, 0, 0],
        LeftUpLeg: [-0.88, 0.1, 0.08], LeftLeg: [1.28, 0, 0], LeftFoot: [-0.48, 0, 0],
        RightUpperArm: [-0.15, 0, -0.2], RightForearm: [-0.55, 0, 0],
        LeftUpperArm: [-0.15, 0, 0.2], LeftForearm: [-0.55, 0, 0],
      },
    ],
  };

  const crouchWalk: ClipDef = {
    name: 'CrouchWalk',
    times: [0, 0.35, 0.7, 1.05, 1.4],
    hipsOffsetY: [-0.29 * s, -0.27 * s, -0.29 * s, -0.27 * s, -0.29 * s],
    poses: [
      {
        Hips: [0.18, 0.08, 0], Spine: [0.22, -0.08, 0], Head: [-0.28, 0, 0],
        RightUpLeg: [-1.25, 0, -0.06], RightLeg: [1.35, 0, 0],
        LeftUpLeg: [-0.62, 0, 0.06], LeftLeg: [1.45, 0, 0],
        RightUpperArm: [0.05, 0, -0.22], RightForearm: [-0.62, 0, 0],
        LeftUpperArm: [-0.35, 0, 0.22], LeftForearm: [-0.68, 0, 0],
      },
      {
        Hips: [0.18, 0, 0], Spine: [0.22, 0, 0], Head: [-0.28, 0, 0],
        RightUpLeg: [-0.95, 0, -0.06], RightLeg: [1.35, 0, 0],
        LeftUpLeg: [-0.95, 0, 0.06], LeftLeg: [1.35, 0, 0],
        RightUpperArm: [-0.15, 0, -0.22], RightForearm: [-0.6, 0, 0],
        LeftUpperArm: [-0.15, 0, 0.22], LeftForearm: [-0.6, 0, 0],
      },
      {
        Hips: [0.18, -0.08, 0], Spine: [0.22, 0.08, 0], Head: [-0.28, 0, 0],
        RightUpLeg: [-0.62, 0, -0.06], RightLeg: [1.45, 0, 0],
        LeftUpLeg: [-1.25, 0, 0.06], LeftLeg: [1.35, 0, 0],
        RightUpperArm: [-0.35, 0, -0.22], RightForearm: [-0.68, 0, 0],
        LeftUpperArm: [0.05, 0, 0.22], LeftForearm: [-0.62, 0, 0],
      },
      {
        Hips: [0.18, 0, 0], Spine: [0.22, 0, 0], Head: [-0.28, 0, 0],
        RightUpLeg: [-0.95, 0, -0.06], RightLeg: [1.35, 0, 0],
        LeftUpLeg: [-0.95, 0, 0.06], LeftLeg: [1.35, 0, 0],
        RightUpperArm: [-0.15, 0, -0.22], RightForearm: [-0.6, 0, 0],
        LeftUpperArm: [-0.15, 0, 0.22], LeftForearm: [-0.6, 0, 0],
      },
      {
        Hips: [0.18, 0.08, 0], Spine: [0.22, -0.08, 0], Head: [-0.28, 0, 0],
        RightUpLeg: [-1.25, 0, -0.06], RightLeg: [1.35, 0, 0],
        LeftUpLeg: [-0.62, 0, 0.06], LeftLeg: [1.45, 0, 0],
        RightUpperArm: [0.05, 0, -0.22], RightForearm: [-0.62, 0, 0],
        LeftUpperArm: [-0.35, 0, 0.22], LeftForearm: [-0.68, 0, 0],
      },
    ],
  };

  const swim: ClipDef = {
    name: 'Swim',
    times: [0, 0.45, 0.9],
    hipsOffsetY: [-0.08 * s, -0.04 * s, -0.08 * s],
    poses: [
      {
        Hips: [0.95, 0, 0], Spine: [-0.15, 0, 0], Chest: [-0.18, 0, 0], Head: [-0.45, 0, 0],
        RightUpperArm: [-1.55, 0.4, -0.55], RightForearm: [-0.45, 0, 0],
        LeftUpperArm: [-0.45, -0.2, 0.35], LeftForearm: [-0.35, 0, 0],
        RightUpLeg: [-0.28, 0, -0.05], RightLeg: [0.42, 0, 0],
        LeftUpLeg: [0.22, 0, 0.05], LeftLeg: [0.15, 0, 0],
      },
      {
        Hips: [0.95, 0, 0], Spine: [-0.15, 0, 0], Chest: [-0.18, 0, 0], Head: [-0.45, 0, 0],
        RightUpperArm: [-0.45, 0.2, -0.35], RightForearm: [-0.35, 0, 0],
        LeftUpperArm: [-1.55, -0.4, 0.55], LeftForearm: [-0.45, 0, 0],
        RightUpLeg: [0.22, 0, -0.05], RightLeg: [0.15, 0, 0],
        LeftUpLeg: [-0.28, 0, 0.05], LeftLeg: [0.42, 0, 0],
      },
      {
        Hips: [0.95, 0, 0], Spine: [-0.15, 0, 0], Chest: [-0.18, 0, 0], Head: [-0.45, 0, 0],
        RightUpperArm: [-1.55, 0.4, -0.55], RightForearm: [-0.45, 0, 0],
        LeftUpperArm: [-0.45, -0.2, 0.35], LeftForearm: [-0.35, 0, 0],
        RightUpLeg: [-0.28, 0, -0.05], RightLeg: [0.42, 0, 0],
        LeftUpLeg: [0.22, 0, 0.05], LeftLeg: [0.15, 0, 0],
      },
    ],
  };

  const aimIdle: ClipDef = {
    name: 'AimIdle',
    times: [0, 0.8, 1.6],
    poses: [
      {
        Chest: [0.04, 0.16, 0],
        RightUpperArm: [-1.05, 0.22, -0.12], RightForearm: [-0.72, 0, 0], RightFingers: [0, 0, 0.85],
        LeftUpperArm: [-0.92, -0.52, 0.12], LeftForearm: [-0.88, 0, 0], LeftFingers: [0, 0, -0.85],
      },
      {
        Chest: [0.05, 0.16, 0],
        RightUpperArm: [-1.03, 0.22, -0.12], RightForearm: [-0.72, 0, 0], RightFingers: [0, 0, 0.85],
        LeftUpperArm: [-0.90, -0.52, 0.12], LeftForearm: [-0.88, 0, 0], LeftFingers: [0, 0, -0.85],
      },
      {
        Chest: [0.04, 0.16, 0],
        RightUpperArm: [-1.05, 0.22, -0.12], RightForearm: [-0.72, 0, 0], RightFingers: [0, 0, 0.85],
        LeftUpperArm: [-0.92, -0.52, 0.12], LeftForearm: [-0.88, 0, 0], LeftFingers: [0, 0, -0.85],
      },
    ],
  };

  const shoot: ClipDef = {
    name: 'Shoot',
    times: [0, 0.07, 0.25],
    poses: [
      {
        Chest: [0.04, 0.16, 0],
        RightUpperArm: [-1.05, 0.22, -0.12], RightForearm: [-0.72, 0, 0],
        LeftUpperArm: [-0.92, -0.52, 0.12], LeftForearm: [-0.88, 0, 0],
      },
      {
        Chest: [-0.08, 0.16, 0],
        RightUpperArm: [-1.24, 0.22, -0.14], RightForearm: [-0.78, 0, 0],
        LeftUpperArm: [-1.08, -0.52, 0.12], LeftForearm: [-0.92, 0, 0],
      },
      {
        Chest: [0.04, 0.16, 0],
        RightUpperArm: [-1.05, 0.22, -0.12], RightForearm: [-0.72, 0, 0],
        LeftUpperArm: [-0.92, -0.52, 0.12], LeftForearm: [-0.88, 0, 0],
      },
    ],
  };

  const harvest: ClipDef = {
    name: 'Harvest',
    times: [0, 0.12, 0.26, 0.44],
    poses: [
      {
        Spine: [0.04, 0.12, 0], Chest: [0.06, 0.18, 0],
        RightUpperArm: [-1.45, -0.25, -0.42], RightForearm: [-0.55, 0, 0], RightFingers: [0, 0, 1.0],
        LeftUpperArm: [-0.45, -0.2, 0.25], LeftForearm: [-0.65, 0, 0],
      },
      {
        Spine: [0.02, 0.22, 0], Chest: [-0.08, 0.28, 0],
        RightUpperArm: [-2.05, -0.18, -0.52], RightForearm: [-0.42, 0, 0], RightFingers: [0, 0, 1.0],
        LeftUpperArm: [-0.35, -0.1, 0.25], LeftForearm: [-0.55, 0, 0],
      },
      {
        Spine: [0.18, -0.24, 0], Chest: [0.22, -0.26, 0],
        RightUpperArm: [-0.42, 0.38, -0.14], RightForearm: [-0.35, 0, 0], RightFingers: [0, 0, 1.0],
        LeftUpperArm: [-0.58, -0.42, 0.2], LeftForearm: [-0.75, 0, 0],
      },
      {
        Spine: [0.04, 0.12, 0], Chest: [0.06, 0.18, 0],
        RightUpperArm: [-1.45, -0.25, -0.42], RightForearm: [-0.55, 0, 0], RightFingers: [0, 0, 1.0],
        LeftUpperArm: [-0.45, -0.2, 0.25], LeftForearm: [-0.65, 0, 0],
      },
    ],
  };

  const hit: ClipDef = {
    name: 'Hit',
    times: [0, 0.1, 0.34],
    poses: [
      { Spine: [0, 0, 0], Chest: [0, 0, 0], Head: [0, 0, 0] },
      { Spine: [-0.22, 0.08, -0.06], Chest: [-0.26, 0.12, -0.08], Head: [-0.25, 0.18, 0], RightUpperArm: [-0.2, 0, -0.35], LeftUpperArm: [-0.2, 0, 0.35] },
      { Spine: [0, 0, 0], Chest: [0, 0, 0], Head: [0, 0, 0] },
    ],
  };

  const death: ClipDef = {
    name: 'Death',
    times: [0, 0.3, 0.72],
    hipsOffsetY: [0, -0.38 * s, -0.78 * s],
    hipsOffsetZ: [0, -0.18 * s, -0.38 * s],
    poses: [
      { Hips: [0, 0, 0], Spine: [0, 0, 0], RightUpLeg: [0, 0, -0.05], LeftUpLeg: [0, 0, 0.05] },
      {
        Hips: [-0.72, 0.08, 0], Spine: [-0.24, 0, 0], Chest: [-0.15, 0, 0], Head: [0.2, 0.12, 0],
        RightUpLeg: [0.15, 0, -0.15], RightLeg: [0.55, 0, 0],
        LeftUpLeg: [0.05, 0, 0.18], LeftLeg: [0.35, 0, 0],
        RightUpperArm: [-0.3, 0, -0.65], LeftUpperArm: [-0.2, 0, 0.72],
      },
      {
        Hips: [-1.48, 0.06, 0.08], Spine: [-0.1, 0, 0], Chest: [-0.08, 0, 0], Head: [0.12, 0.22, 0],
        RightUpLeg: [0.06, 0, -0.16], RightLeg: [0.12, 0, 0],
        LeftUpLeg: [-0.04, 0, 0.18], LeftLeg: [0.18, 0, 0],
        RightUpperArm: [0.18, 0, -0.82], RightForearm: [-0.28, 0, 0],
        LeftUpperArm: [0.12, 0, 0.92], LeftForearm: [-0.22, 0, 0],
      },
    ],
  };

  return [idle, walk, run, jump, crouchIdle, crouchWalk, swim, aimIdle, shoot, harvest, hit, death];
}

// =========================================================
// GLTF 2.0 BINARY (.GLB) PACKER
// =========================================================
class BinWriter {
  private chunks: Uint8Array[] = [];
  private len = 0;

  append(bytes: Uint8Array): { byteOffset: number; byteLength: number } {
    const pad = (4 - (this.len % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(new Uint8Array(pad));
      this.len += pad;
    }
    const byteOffset = this.len;
    this.chunks.push(bytes);
    this.len += bytes.length;
    return { byteOffset, byteLength: bytes.length };
  }

  appendFloat32(arr: number[]): { byteOffset: number; byteLength: number } {
    const buf = new Float32Array(arr);
    return this.append(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
  }

  appendUint16(arr: number[]): { byteOffset: number; byteLength: number } {
    const buf = new Uint16Array(arr);
    return this.append(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
  }

  toBuffer(): Uint8Array {
    const pad = (4 - (this.len % 4)) % 4;
    if (pad > 0) {
      this.chunks.push(new Uint8Array(pad));
      this.len += pad;
    }
    const out = new Uint8Array(this.len);
    let off = 0;
    for (const ch of this.chunks) {
      out.set(ch, off);
      off += ch.length;
    }
    return out;
  }
}

function minMaxVec3(arr: number[]): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < arr.length; i += 3) {
    if (arr[i] < min[0]) min[0] = arr[i];
    if (arr[i + 1] < min[1]) min[1] = arr[i + 1];
    if (arr[i + 2] < min[2]) min[2] = arr[i + 2];
    if (arr[i] > max[0]) max[0] = arr[i];
    if (arr[i + 1] > max[1]) max[1] = arr[i + 1];
    if (arr[i + 2] > max[2]) max[2] = arr[i + 2];
  }
  return { min, max };
}

function buildCharacterGlb(cfg: CharacterConfig): Uint8Array {
  const bones = buildSkeletonDefs(cfg);
  const { body, eyes, swimwear, drawstring } = buildBodyMesh(cfg, bones);
  const { hair, beard } = buildHairAndBeard(cfg);

  const skinTex = generateSkinTextures(cfg);
  const suitTex = generateSwimwearTextures();
  const hairTex = generateHairTextures(cfg);
  const eyePng = generateEyeTexture(cfg.irisColor);
  const whitePng = generateSolidTexture([244, 245, 248]);

  const bin = new BinWriter();
  const bufferViews: any[] = [];
  const accessors: any[] = [];
  const images: any[] = [];
  const textures: any[] = [];
  const materials: any[] = [];

  const pushView = (bv: { byteOffset: number; byteLength: number }, target?: number) => {
    const id = bufferViews.length;
    bufferViews.push(target ? { buffer: 0, ...bv, target } : { buffer: 0, ...bv });
    return id;
  };
  const pushAccessor = (viewId: number, componentType: number, count: number, type: string, min?: number[], max?: number[]) => {
    const id = accessors.length;
    const acc: any = { bufferView: viewId, componentType, count, type };
    if (min) acc.min = min;
    if (max) acc.max = max;
    accessors.push(acc);
    return id;
  };
  const pushPngTexture = (png: Uint8Array): number => {
    const bv = pushView(bin.append(png));
    const imgId = images.length;
    images.push({ bufferView: bv, mimeType: 'image/png' });
    const texId = textures.length;
    textures.push({ sampler: 0, source: imgId });
    return texId;
  };

  // Textures & PBR Materials
  const skinAlbedoTex = pushPngTexture(skinTex.albedoPng);
  const skinNormalTex = pushPngTexture(skinTex.normalPng);
  const skinRoughTex = pushPngTexture(skinTex.roughnessPng);
  const suitAlbedoTex = pushPngTexture(suitTex.albedoPng);
  const suitNormalTex = pushPngTexture(suitTex.normalPng);
  const suitRoughTex = pushPngTexture(suitTex.roughnessPng);
  const eyeAlbedoTex = pushPngTexture(eyePng);
  const hairAlbedoTex = pushPngTexture(hairTex.albedoPng);
  const hairNormalTex = pushPngTexture(hairTex.normalPng);
  const whiteAlbedoTex = pushPngTexture(whitePng);

  const matSkin = materials.length;
  materials.push({
    name: 'SkinMat',
    pbrMetallicRoughness: {
      baseColorTexture: { index: skinAlbedoTex },
      metallicFactor: 0.0,
      roughnessFactor: 1.0,
      roughnessTexture: { index: skinRoughTex },
    },
    normalTexture: { index: skinNormalTex, scale: 0.45 },
  });

  const matEye = materials.length;
  materials.push({
    name: 'EyeMat',
    pbrMetallicRoughness: {
      baseColorTexture: { index: eyeAlbedoTex },
      metallicFactor: 0.0,
      roughnessFactor: 0.16,
    },
  });

  const matSuit = materials.length;
  materials.push({
    name: 'SwimwearMat',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorTexture: { index: suitAlbedoTex },
      metallicFactor: 0.04,
      roughnessFactor: 1.0,
      roughnessTexture: { index: suitRoughTex },
    },
    normalTexture: { index: suitNormalTex, scale: 0.45 },
  });

  const matHair = materials.length;
  materials.push({
    name: 'HairMat',
    doubleSided: true,
    pbrMetallicRoughness: {
      baseColorTexture: { index: hairAlbedoTex },
      metallicFactor: 0.0,
      roughnessFactor: 0.48,
    },
    normalTexture: { index: hairNormalTex, scale: 0.6 },
  });

  const matWhite = materials.length;
  materials.push({
    name: 'DrawstringMat',
    pbrMetallicRoughness: {
      baseColorTexture: { index: whiteAlbedoTex },
      metallicFactor: 0.0,
      roughnessFactor: 0.72,
    },
  });

  // Pack Meshes
  const meshes: any[] = [];
  const meshNodes: { name: string; meshIdx: number }[] = [];

  const addSkinnedPrimitiveMesh = (name: string, builder: SkinnedMeshBuilder, materialIdx: number) => {
    const vCount = builder.positions.length / 3;
    if (vCount === 0 || builder.indices.length === 0) return;

    const posView = pushView(bin.appendFloat32(builder.positions), 34962);
    const normView = pushView(bin.appendFloat32(builder.normals), 34962);
    const uvView = pushView(bin.appendFloat32(builder.uvs), 34962);
    const jntView = pushView(bin.appendUint16(builder.joints), 34962);
    const wgtView = pushView(bin.appendFloat32(builder.weights), 34962);
    const idxView = pushView(bin.appendUint16(builder.indices), 34963);

    const { min, max } = minMaxVec3(builder.positions);
    const posAcc = pushAccessor(posView, 5126, vCount, 'VEC3', min, max);
    const normAcc = pushAccessor(normView, 5126, vCount, 'VEC3');
    const uvAcc = pushAccessor(uvView, 5126, vCount, 'VEC2');
    const jntAcc = pushAccessor(jntView, 5123, vCount, 'VEC4');
    const wgtAcc = pushAccessor(wgtView, 5126, vCount, 'VEC4');
    const idxAcc = pushAccessor(idxView, 5123, builder.indices.length, 'SCALAR');

    const meshIdx = meshes.length;
    meshes.push({
      name,
      primitives: [
        {
          attributes: {
            POSITION: posAcc,
            NORMAL: normAcc,
            TEXCOORD_0: uvAcc,
            JOINTS_0: jntAcc,
            WEIGHTS_0: wgtAcc,
          },
          indices: idxAcc,
          material: materialIdx,
        },
      ],
    });
    meshNodes.push({ name, meshIdx });
  };

  addSkinnedPrimitiveMesh('Body', body, matSkin);
  addSkinnedPrimitiveMesh('Eyes', eyes, matEye);
  addSkinnedPrimitiveMesh('Swimwear', swimwear, matSuit);
  if (drawstring) addSkinnedPrimitiveMesh('Drawstring', drawstring, matWhite);
  if (hair) addSkinnedPrimitiveMesh('Hair', hair, matHair);
  if (beard) addSkinnedPrimitiveMesh('Beard', beard, matHair);

  // Pack Nodes (0..24 = Skeleton Bones, 25.. = SkinnedMesh nodes, last = CharacterRoot)
  const nodes: any[] = [];
  const childrenMap: number[][] = Array.from({ length: bones.length }, () => []);
  for (let i = 1; i < bones.length; i++) {
    childrenMap[bones[i].parent].push(i);
  }

  for (let i = 0; i < bones.length; i++) {
    const b = bones[i];
    const pPos = b.parent >= 0 ? bones[b.parent].worldPos : [0, 0, 0];
    const localTrans = [
      b.worldPos[0] - pPos[0],
      b.worldPos[1] - pPos[1],
      b.worldPos[2] - pPos[2],
    ];
    const node: any = {
      name: b.name,
      translation: localTrans,
    };
    if (childrenMap[i].length > 0) node.children = childrenMap[i];
    nodes.push(node);
  }

  // Inverse Bind Matrices (column-major 4x4 translation^-1)
  const ibmArr: number[] = [];
  for (let i = 0; i < bones.length; i++) {
    const wp = bones[i].worldPos;
    ibmArr.push(
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      -wp[0], -wp[1], -wp[2], 1,
    );
  }
  const ibmView = pushView(bin.appendFloat32(ibmArr));
  const ibmAcc = pushAccessor(ibmView, 5126, bones.length, 'MAT4');

  const skins = [
    {
      name: 'CharacterSkin',
      inverseBindMatrices: ibmAcc,
      skeleton: 0,
      joints: bones.map((_, i) => i),
    },
  ];

  const rootChildren: number[] = [0];
  for (const mn of meshNodes) {
    const nodeIdx = nodes.length;
    nodes.push({
      name: mn.name,
      mesh: mn.meshIdx,
      skin: 0,
    });
    rootChildren.push(nodeIdx);
  }

  const charRootNodeIdx = nodes.length;
  nodes.push({
    name: `Character_${cfg.id}`,
    children: rootChildren,
  });

  // Pack Animations
  const clipDefs = buildAnimationClips(cfg);
  const animations: any[] = [];
  const hipsRest = bones[BONE_INDEX.Hips].worldPos;

  for (const clip of clipDefs) {
    const tView = pushView(bin.appendFloat32(clip.times));
    const tAcc = pushAccessor(tView, 5126, clip.times.length, 'SCALAR', [clip.times[0]], [clip.times[clip.times.length - 1]]);
    const samplers: any[] = [];
    const channels: any[] = [];

    // Collect all animated bones across clip poses
    const animatedBones = new Set<BoneName>();
    for (const p of clip.poses) {
      for (const bn of Object.keys(p) as BoneName[]) animatedBones.add(bn);
    }

    for (const bn of animatedBones) {
      const quats: number[] = [];
      for (let ti = 0; ti < clip.times.length; ti++) {
        const eul = clip.poses[ti][bn] || [0, 0, 0];
        const q = eulerToQuatArray(eul[0], eul[1], eul[2]);
        quats.push(q[0], q[1], q[2], q[3]);
      }
      const qView = pushView(bin.appendFloat32(quats));
      const qAcc = pushAccessor(qView, 5126, clip.times.length, 'VEC4');
      const sIdx = samplers.length;
      samplers.push({ input: tAcc, output: qAcc, interpolation: 'LINEAR' });
      channels.push({ sampler: sIdx, target: { node: BONE_INDEX[bn], path: 'rotation' } });
    }

    if (clip.hipsOffsetY || clip.hipsOffsetZ) {
      const trans: number[] = [];
      for (let ti = 0; ti < clip.times.length; ti++) {
        const dy = clip.hipsOffsetY ? clip.hipsOffsetY[ti] : 0;
        const dz = clip.hipsOffsetZ ? clip.hipsOffsetZ[ti] : 0;
        trans.push(hipsRest[0], hipsRest[1] + dy, hipsRest[2] + dz);
      }
      const trView = pushView(bin.appendFloat32(trans));
      const trAcc = pushAccessor(trView, 5126, clip.times.length, 'VEC3');
      const sIdx = samplers.length;
      samplers.push({ input: tAcc, output: trAcc, interpolation: 'LINEAR' });
      channels.push({ sampler: sIdx, target: { node: BONE_INDEX.Hips, path: 'translation' } });
    }

    animations.push({ name: clip.name, samplers, channels });
  }

  const binBuf = bin.toBuffer();
  const gltfJson = {
    asset: { version: '2.0', generator: 'Ironfall-Procedural-Rig-Builder' },
    scene: 0,
    scenes: [{ name: cfg.id, nodes: [charRootNodeIdx] }],
    nodes,
    meshes,
    skins,
    materials,
    textures,
    images,
    samplers: [
      {
        magFilter: 9729,
        minFilter: 9987,
        wrapS: 10497,
        wrapT: 10497,
      },
    ],
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuf.byteLength }],
    animations,
  };

  const jsonBytes = Buffer.from(JSON.stringify(gltfJson), 'utf8');
  const jsonPad = (4 - (jsonBytes.length % 4)) % 4;
  const paddedJsonLen = jsonBytes.length + jsonPad;
  const totalLen = 12 + 8 + paddedJsonLen + 8 + binBuf.byteLength;

  const glb = new Uint8Array(totalLen);
  const dv = new DataView(glb.buffer);
  let off = 0;
  // GLB Header
  dv.setUint32(off, 0x46546c67, true); off += 4; // 'glTF'
  dv.setUint32(off, 2, true); off += 4;
  dv.setUint32(off, totalLen, true); off += 4;
  // JSON Chunk
  dv.setUint32(off, paddedJsonLen, true); off += 4;
  dv.setUint32(off, 0x4e4f534a, true); off += 4; // 'JSON'
  glb.set(jsonBytes, off); off += jsonBytes.length;
  for (let i = 0; i < jsonPad; i++) glb[off++] = 0x20;
  // BIN Chunk
  dv.setUint32(off, binBuf.byteLength, true); off += 4;
  dv.setUint32(off, 0x004e4942, true); off += 4; // 'BIN\0'
  glb.set(binBuf, off);

  return glb;
}

function main() {
  const outDir = path.resolve(process.cwd(), 'public/assets/characters');
  fs.mkdirSync(outDir, { recursive: true });

  for (const cfg of CHARACTERS) {
    const glb = buildCharacterGlb(cfg);
    const outPath = path.join(outDir, `${cfg.id}.glb`);
    fs.writeFileSync(outPath, glb);
    console.log(`Generated ${outPath} (${(glb.byteLength / 1024).toFixed(1)} KB)`);
  }
}

main();
