import * as THREE from 'three';
import type { SkinFinishConfig, SkinPatternType } from '../shared/skins.ts';

interface CachedMatPair {
  primary: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  textures: THREE.Texture[];
}

const matCache = new Map<string, CachedMatPair>();

export function getSkinFinishKey(f: SkinFinishConfig): string {
  return [
    f.baseColor,
    f.secondaryColor,
    f.accentColor,
    f.pattern,
    f.roughness.toFixed(2),
    f.metalness.toFixed(2),
    f.emissiveColor,
    f.emissiveIntensity.toFixed(2),
    f.textureDataUrl ? `tex:${f.textureDataUrl.length}:${f.textureDataUrl.slice(-24)}` : 'proc',
  ].join('|');
}

function drawPatternCanvas(f: SkinFinishConfig): HTMLCanvasElement {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = f.baseColor;
  ctx.fillRect(0, 0, size, size);

  const pat: SkinPatternType = f.pattern || 'solid';

  if (pat === 'solid') {
    // Subtle metallic brushed grain + thin accent trim band
    ctx.fillStyle = 'rgba(255,255,255,0.04)';
    for (let y = 0; y < size; y += 4) {
      ctx.fillRect(0, y, size, 1);
    }
    ctx.fillStyle = f.accentColor;
    ctx.globalAlpha = 0.28;
    ctx.fillRect(0, size * 0.84, size, size * 0.06);
    ctx.globalAlpha = 1;
    return canvas;
  }

  if (pat === 'camo') {
    const blobs = [
      [34, 48, 46, 28, 0.3],
      [148, 36, 54, 34, -0.4],
      [92, 134, 62, 38, 0.7],
      [212, 168, 48, 32, -0.2],
      [48, 214, 58, 30, 0.2],
      [176, 98, 42, 26, 0.9],
    ];
    ctx.fillStyle = f.secondaryColor;
    for (const [x, y, rx, ry, rot] of blobs) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = f.accentColor;
    const accents = [
      [68, 86, 26, 15, -0.5],
      [194, 44, 24, 14, 0.4],
      [126, 198, 32, 16, -0.3],
      [24, 152, 22, 14, 0.6],
    ];
    for (const [x, y, rx, ry, rot] of accents) {
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
      ctx.fill();
    }
    return canvas;
  }

  if (pat === 'tiger') {
    ctx.fillStyle = f.secondaryColor;
    for (let i = -4; i < 10; i++) {
      ctx.beginPath();
      const x0 = i * 36;
      ctx.moveTo(x0, 0);
      ctx.bezierCurveTo(x0 + 28, 64, x0 - 18, 128, x0 + 36, size);
      ctx.lineTo(x0 + 54, size);
      ctx.bezierCurveTo(x0 + 2, 128, x0 + 48, 64, x0 + 18, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.strokeStyle = f.accentColor;
    ctx.lineWidth = 3;
    for (let i = -3; i < 9; i++) {
      const x0 = i * 44 + 12;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.bezierCurveTo(x0 + 22, 85, x0 - 14, 170, x0 + 30, size);
      ctx.stroke();
    }
    return canvas;
  }

  if (pat === 'hex') {
    const r = 18;
    const dx = r * 1.5;
    const dy = r * Math.sqrt(3);
    for (let row = -1; row < 12; row++) {
      for (let col = -1; col < 12; col++) {
        const cx = col * dx;
        const cy = row * dy + (col % 2 === 0 ? 0 : dy * 0.5);
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const ang = (Math.PI / 3) * k;
          const px = cx + (r - 1.5) * Math.cos(ang);
          const py = cy + (r - 1.5) * Math.sin(ang);
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = (row + col) % 3 === 0 ? f.secondaryColor : f.baseColor;
        ctx.fill();
        ctx.strokeStyle = f.accentColor;
        ctx.lineWidth = (row + col) % 4 === 0 ? 2 : 1;
        ctx.globalAlpha = (row + col) % 4 === 0 ? 0.85 : 0.3;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    return canvas;
  }

  if (pat === 'hazard') {
    ctx.fillStyle = f.secondaryColor;
    ctx.fillRect(0, 0, size, size * 0.52);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, size * 0.58, size, size * 0.34);
    ctx.clip();
    ctx.fillStyle = f.accentColor;
    ctx.fillRect(0, size * 0.58, size, size * 0.34);
    ctx.fillStyle = '#121316';
    for (let x = -size; x < size * 2; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, size * 0.58);
      ctx.lineTo(x + 14, size * 0.58);
      ctx.lineTo(x + 38, size * 0.92);
      ctx.lineTo(x + 24, size * 0.92);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    return canvas;
  }

  if (pat === 'fade') {
    const grad = ctx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, f.baseColor);
    grad.addColorStop(0.5, f.secondaryColor);
    grad.addColorStop(1, f.accentColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    // Anodized sheen bands
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let i = 0; i < size; i += 6) {
      ctx.fillRect(0, i, size, 1);
    }
    return canvas;
  }

  if (pat === 'carbon') {
    const cell = 12;
    for (let y = 0; y < size; y += cell) {
      for (let x = 0; x < size; x += cell) {
        const alt = ((x / cell + y / cell) & 1) === 0;
        ctx.fillStyle = alt ? f.baseColor : f.secondaryColor;
        ctx.fillRect(x, y, cell, cell);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x + 1, y + 1, cell - 4, 2);
      }
    }
    ctx.fillStyle = f.accentColor;
    ctx.globalAlpha = 0.65;
    ctx.fillRect(0, size * 0.47, size, 6);
    ctx.globalAlpha = 1;
    return canvas;
  }

  // 'urban' splinter geometry
  const polys: [number, number, number, number, number, number, string][] = [
    [0, 0, 140, 0, 75, 110, f.secondaryColor],
    [130, 0, 256, 0, 256, 95, f.accentColor],
    [60, 95, 190, 55, 165, 185, f.secondaryColor],
    [0, 130, 95, 175, 0, 256, f.accentColor],
    [110, 170, 256, 130, 256, 256, f.secondaryColor],
  ];
  for (const [x1, y1, x2, y2, x3, y3, col] of polys) {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.lineTo(x3, y3);
    ctx.closePath();
    ctx.fill();
  }
  return canvas;
}

export function getSkinnedMaterial(
  finish: SkinFinishConfig,
  variant: 'primary' | 'accent' = 'primary',
): THREE.MeshStandardMaterial {
  const key = getSkinFinishKey(finish);
  let cached = matCache.get(key);
  if (!cached) {
    const textures: THREE.Texture[] = [];
    const canvas = drawPatternCanvas(finish);
    const mapTex = new THREE.CanvasTexture(canvas);
    mapTex.colorSpace = THREE.SRGBColorSpace;
    mapTex.wrapS = THREE.RepeatWrapping;
    mapTex.wrapT = THREE.RepeatWrapping;
    textures.push(mapTex);

    const emissiveHex = finish.emissiveIntensity > 0 ? finish.emissiveColor : '#000000';
    const primary = new THREE.MeshStandardMaterial({
      map: mapTex,
      roughness: finish.roughness,
      metalness: finish.metalness,
      emissive: new THREE.Color(emissiveHex),
      emissiveIntensity: finish.emissiveIntensity,
    });

    const accent = new THREE.MeshStandardMaterial({
      color: new THREE.Color(finish.accentColor),
      roughness: Math.max(0.1, finish.roughness * 0.85),
      metalness: Math.min(1, finish.metalness + 0.12),
      emissive: new THREE.Color(emissiveHex),
      emissiveIntensity: finish.emissiveIntensity * 0.85,
    });

    if (finish.textureDataUrl) {
      const img = new Image();
      img.onload = () => {
        const upTex = new THREE.Texture(img);
        upTex.colorSpace = THREE.SRGBColorSpace;
        upTex.wrapS = THREE.RepeatWrapping;
        upTex.wrapT = THREE.RepeatWrapping;
        upTex.needsUpdate = true;
        textures.push(upTex);
        primary.map = upTex;
        primary.needsUpdate = true;
      };
      img.src = finish.textureDataUrl;
    }

    cached = { primary, accent, textures };
    matCache.set(key, cached);
  }
  return variant === 'accent' ? cached.accent : cached.primary;
}

export function disposeSkinMaterialCache(): void {
  for (const pair of matCache.values()) {
    pair.primary.dispose();
    pair.accent.dispose();
    for (const tex of pair.textures) {
      tex.dispose();
    }
  }
  matCache.clear();
}
