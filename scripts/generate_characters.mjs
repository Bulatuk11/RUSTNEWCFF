import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CHAR_DIR = path.resolve('public/assets/characters');

// ============================================================================
// Pure Node PNG Encoder (RGB / RGBA via zlib + CRC32)
// ============================================================================
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePngRgb(width, height, rgb) {
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter None
    raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * stride + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ============================================================================
// Math & Procedural Noise Utilities
// ============================================================================
function clamp(x, a, b) {
  return x < a ? a : x > b ? b : x;
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}
function gauss(x, mu, sig) {
  const d = (x - mu) / sig;
  return Math.exp(-0.5 * d * d);
}
function hash2(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function valueNoise(x, y) {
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
function fbm(x, y, oct = 4) {
  let v = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < oct; i++) {
    v += amp * valueNoise(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return v;
}

// ============================================================================
// GLB Skeleton Reader (Preserves exact joint hierarchy, IBMs & Animations)
// ============================================================================
function readOriginalGlbTemplate(charId) {
  const buf = fs.readFileSync(path.join(CHAR_DIR, `${charId}.glb`));
  const jsonLen = buf.readUInt32LE(12);
  const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen + 8;
  const bin = buf.subarray(binStart);

  function readAccessor(accIdx) {
    const acc = gltf.accessors[accIdx];
    const bv = gltf.bufferViews[acc.bufferView];
    const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const cntMap = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    const n = acc.count * cntMap[acc.type];
    const slice = bin.subarray(off, off + n * (acc.componentType === 5126 ? 4 : acc.componentType === 5123 ? 2 : 1));
    if (acc.componentType === 5126) return new Float32Array(slice.buffer, slice.byteOffset, n);
    if (acc.componentType === 5123) return new Uint16Array(slice.buffer, slice.byteOffset, n);
    if (acc.componentType === 5121) return new Uint8Array(slice.buffer, slice.byteOffset, n);
    return new Uint32Array(slice.buffer, slice.byteOffset, n);
  }

  // Extract joints (0..24) + their transforms & parent tree
  const jointNodes = [];
  const jointIndices = gltf.skins[0].joints;
  const parentMap = new Map();
  gltf.nodes.forEach((n, idx) => {
    for (const c of n.children || []) parentMap.set(c, idx);
  });

  for (let i = 0; i < jointIndices.length; i++) {
    const srcNode = gltf.nodes[jointIndices[i]];
    const copy = { name: srcNode.name };
    if (srcNode.translation) copy.translation = [...srcNode.translation];
    if (srcNode.rotation) copy.rotation = [...srcNode.rotation];
    if (srcNode.scale) copy.scale = [...srcNode.scale];
    if (srcNode.children) {
      copy.children = srcNode.children.filter((c) => jointIndices.includes(c));
      if (copy.children.length === 0) delete copy.children;
    }
    jointNodes.push(copy);
  }

  const worldPos = {};
  const nameToIdx = {};
  for (let i = 0; i < jointIndices.length; i++) {
    nameToIdx[gltf.nodes[jointIndices[i]].name] = i;
    let x = 0,
      y = 0,
      z = 0,
      cur = jointIndices[i];
    while (cur !== undefined) {
      const t = gltf.nodes[cur].translation || [0, 0, 0];
      x += t[0];
      y += t[1];
      z += t[2];
      cur = parentMap.get(cur);
    }
    worldPos[gltf.nodes[jointIndices[i]].name] = [x, y, z];
  }

  const ibm = new Float32Array(readAccessor(gltf.skins[0].inverseBindMatrices));

  // Extract all animations cleanly into raw JS arrays
  const animations = (gltf.animations || []).map((anim) => {
    const samplers = anim.samplers.map((s) => ({
      input: Array.from(readAccessor(s.input)),
      interpolation: s.interpolation || 'LINEAR',
      output: Array.from(readAccessor(s.output)),
      outType: gltf.accessors[s.output].type,
    }));
    const channels = anim.channels.map((ch) => ({
      sampler: ch.sampler,
      targetNode: jointIndices.indexOf(ch.target.node),
      path: ch.target.path,
    }));
    return { name: anim.name, samplers, channels };
  });

  // Ensure smooth Fall animation clip if missing
  if (!animations.some((a) => a.name === 'Fall')) {
    const lUp = nameToIdx['LeftUpLeg'];
    const rUp = nameToIdx['RightUpLeg'];
    const lKnee = nameToIdx['LeftLeg'];
    const rKnee = nameToIdx['RightLeg'];
    const lArm = nameToIdx['LeftUpperArm'];
    const rArm = nameToIdx['RightUpperArm'];
    const lFore = nameToIdx['LeftForearm'];
    const rFore = nameToIdx['RightForearm'];
    const spine = nameToIdx['Spine'];
    const times = [0, 0.35, 0.7];
    const qRotX = (rad) => [Math.sin(rad * 0.5), 0, 0, Math.cos(rad * 0.5)];
    const qRotZ = (rad) => [0, 0, Math.sin(rad * 0.5), Math.cos(rad * 0.5)];
    const fallSamplers = [];
    const fallChannels = [];
    const addTrack = (nodeIdx, q0, q1, q2) => {
      const si = fallSamplers.length;
      fallSamplers.push({ input: times, interpolation: 'LINEAR', output: [...q0, ...q1, ...q2], outType: 'VEC4' });
      fallChannels.push({ sampler: si, targetNode: nodeIdx, path: 'rotation' });
    };
    addTrack(spine, qRotX(0.14), qRotX(0.19), qRotX(0.14));
    addTrack(lUp, qRotX(-0.35), qRotX(-0.22), qRotX(-0.35));
    addTrack(rUp, qRotX(-0.18), qRotX(-0.34), qRotX(-0.18));
    addTrack(lKnee, qRotX(0.55), qRotX(0.42), qRotX(0.55));
    addTrack(rKnee, qRotX(0.35), qRotX(0.58), qRotX(0.35));
    addTrack(lArm, qRotZ(0.75), qRotZ(0.95), qRotZ(0.75));
    addTrack(rArm, qRotZ(-0.75), qRotZ(-0.95), qRotZ(-0.75));
    addTrack(lFore, qRotX(-0.55), qRotX(-0.65), qRotX(-0.55));
    addTrack(rFore, qRotX(-0.55), qRotX(-0.65), qRotX(-0.55));
    animations.push({ name: 'Fall', samplers: fallSamplers, channels: fallChannels });
  }

  return { jointNodes, nameToIdx, worldPos, ibm, animations };
}

// ============================================================================
// Watertight Mesh Builder + Verification (0 geometric open edges guarantee)
// ============================================================================
class WatertightMeshBuilder {
  constructor() {
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.joints = [];
    this.weights = [];
    this.indices = [];
  }

  addVertex(x, y, z, u, v, j0, w0, j1 = 0, w1 = 0, j2 = 0, w2 = 0) {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.normals.push(0, 1, 0);
    this.uvs.push(u, v);
    const sum = w0 + w1 + w2 || 1;
    this.joints.push(j0, j1, j2, 0);
    this.weights.push(w0 / sum, w1 / sum, w2 / sum, 0);
    return idx;
  }

  addTri(a, b, c) {
    this.indices.push(a, b, c);
  }

  /**
   * Builds a 100% watertight manifold tube along vertical/curved rings.
   * Each ring `r` is evaluated at `ringCount` points around `0..2PI` (seam vertex shares exact XYZ position,
   * or closed seamlessly via index wrap while duplicating UV column cleanly if desired).
   * We cap bottom (pole at startCenter) and top (pole at endCenter) with triangle fans so EVERY edge has count >= 2!
   */
  addClosedLoft({
    rings,
    radialSegs,
    startCap,
    endCap,
    sampleFn, // (rIdx, tIdx, theta) => { x, y, z, u, v, j0, w0, j1, w1, j2, w2 }
    flipWinding = false,
  }) {
    const grid = [];
    const cols = radialSegs + 1; // col radialSegs shares XYZ with col 0 (for clean UV seam)
    for (let r = 0; r < rings; r++) {
      const row = [];
      for (let c = 0; c <= radialSegs; c++) {
        const theta = (c === radialSegs ? 0 : c / radialSegs) * Math.PI * 2;
        const pt = sampleFn(r, c / radialSegs, theta);
        row.push(this.addVertex(pt.x, pt.y, pt.z, pt.u, pt.v, pt.j0, pt.w0, pt.j1 || 0, pt.w1 || 0, pt.j2 || 0, pt.w2 || 0));
      }
      grid.push(row);
    }

    for (let r = 0; r < rings - 1; r++) {
      for (let c = 0; c < radialSegs; c++) {
        const a = grid[r][c];
        const b = grid[r][c + 1];
        const cV = grid[r + 1][c + 1];
        const d = grid[r + 1][c];
        if (!flipWinding) {
          this.addTri(a, b, cV);
          this.addTri(a, cV, d);
        } else {
          this.addTri(a, cV, b);
          this.addTri(a, d, cV);
        }
      }
    }

    if (startCap) {
      const pIdx = this.addVertex(
        startCap.x,
        startCap.y,
        startCap.z,
        startCap.u,
        startCap.v,
        startCap.j0,
        startCap.w0,
        startCap.j1 || 0,
        startCap.w1 || 0,
        startCap.j2 || 0,
        startCap.w2 || 0,
      );
      for (let c = 0; c < radialSegs; c++) {
        const a = grid[0][c];
        const b = grid[0][c + 1];
        if (!flipWinding) this.addTri(pIdx, b, a);
        else this.addTri(pIdx, a, b);
      }
    }

    if (endCap) {
      const pIdx = this.addVertex(
        endCap.x,
        endCap.y,
        endCap.z,
        endCap.u,
        endCap.v,
        endCap.j0,
        endCap.w0,
        endCap.j1 || 0,
        endCap.w1 || 0,
        endCap.j2 || 0,
        endCap.w2 || 0,
      );
      const last = grid[rings - 1];
      for (let c = 0; c < radialSegs; c++) {
        const a = last[c];
        const b = last[c + 1];
        if (!flipWinding) this.addTri(pIdx, a, b);
        else this.addTri(pIdx, b, a);
      }
    }
    void cols;
  }

  /**
   * Closed UV sphere manifold (with UV seam welded geometrically)
   */
  addClosedSphere({ cx, cy, cz, rx, ry, rz, segs = 20, rings = 14, j0, w0 = 1, j1 = 0, w1 = 0, uMin = 0, uMax = 1, vMin = 0, vMax = 1, rotY = 0 }) {
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const topIdx = this.addVertex(cx, cy + ry, cz, (uMin + uMax) * 0.5, vMin, j0, w0, j1, w1);
    const botIdx = this.addVertex(cx, cy - ry, cz, (uMin + uMax) * 0.5, vMax, j0, w0, j1, w1);
    const rows = [];
    for (let r = 1; r < rings; r++) {
      const phi = (r / rings) * Math.PI;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const row = [];
      for (let c = 0; c <= segs; c++) {
        const uFrac = c / segs;
        const theta = (c === segs ? 0 : uFrac) * Math.PI * 2;
        const lx = rx * sinP * Math.sin(theta);
        const ly = ry * cosP;
        const lz = rz * sinP * Math.cos(theta);
        const wx = cx + lx * cosR + lz * sinR;
        const wz = cz - lx * sinR + lz * cosR;
        row.push(this.addVertex(wx, cy + ly, wz, lerp(uMin, uMax, uFrac), lerp(vMin, vMax, r / rings), j0, w0, j1, w1));
      }
      rows.push(row);
    }
    // Top cap
    for (let c = 0; c < segs; c++) this.addTri(topIdx, rows[0][c], rows[0][c + 1]);
    // Mid bands
    for (let r = 0; r < rows.length - 1; r++) {
      for (let c = 0; c < segs; c++) {
        const a = rows[r][c];
        const b = rows[r][c + 1];
        const cV = rows[r + 1][c + 1];
        const d = rows[r + 1][c];
        this.addTri(a, d, cV);
        this.addTri(a, cV, b);
      }
    }
    // Bottom cap
    const last = rows[rows.length - 1];
    for (let c = 0; c < segs; c++) this.addTri(botIdx, last[c + 1], last[c]);
  }

  /**
   * Computes smooth vertex normals averaged across shared XYZ positions (prevents UV seam shading creases!)
   */
  computeSmoothNormals() {
    const vCount = this.positions.length / 3;
    const accum = new Float32Array(vCount * 3);
    for (let i = 0; i < this.indices.length; i += 3) {
      const ia = this.indices[i];
      const ib = this.indices[i + 1];
      const ic = this.indices[i + 2];
      const ax = this.positions[ia * 3],
        ay = this.positions[ia * 3 + 1],
        az = this.positions[ia * 3 + 2];
      const bx = this.positions[ib * 3],
        by = this.positions[ib * 3 + 1],
        bz = this.positions[ib * 3 + 2];
      const cx = this.positions[ic * 3],
        cy = this.positions[ic * 3 + 1],
        cz = this.positions[ic * 3 + 2];
      const ux = bx - ax,
        uy = by - ay,
        uz = bz - az;
      const vx = cx - ax,
        vy = cy - ay,
        vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (const idx of [ia, ib, ic]) {
        accum[idx * 3] += nx;
        accum[idx * 3 + 1] += ny;
        accum[idx * 3 + 2] += nz;
      }
    }
    // Average across identical positions (UV seam stitching!)
    const posMap = new Map();
    for (let i = 0; i < vCount; i++) {
      const key = `${Math.round(this.positions[i * 3] * 10000)}:${Math.round(this.positions[i * 3 + 1] * 10000)}:${Math.round(this.positions[i * 3 + 2] * 10000)}`;
      let sum = posMap.get(key);
      if (!sum) {
        sum = [0, 0, 0];
        posMap.set(key, sum);
      }
      sum[0] += accum[i * 3];
      sum[1] += accum[i * 3 + 1];
      sum[2] += accum[i * 3 + 2];
    }
    for (let i = 0; i < vCount; i++) {
      const key = `${Math.round(this.positions[i * 3] * 10000)}:${Math.round(this.positions[i * 3 + 1] * 10000)}:${Math.round(this.positions[i * 3 + 2] * 10000)}`;
      const s = posMap.get(key);
      const len = Math.hypot(s[0], s[1], s[2]) || 1;
      this.normals[i * 3] = s[0] / len;
      this.normals[i * 3 + 1] = s[1] / len;
      this.normals[i * 3 + 2] = s[2] / len;
    }
  }

  countGeometricOpenEdges() {
    const vCount = this.positions.length / 3;
    const posMap = new Map();
    const canon = new Int32Array(vCount);
    for (let i = 0; i < vCount; i++) {
      const key = `${Math.round(this.positions[i * 3] * 5000)}:${Math.round(this.positions[i * 3 + 1] * 5000)}:${Math.round(this.positions[i * 3 + 2] * 5000)}`;
      if (!posMap.has(key)) posMap.set(key, i);
      canon[i] = posMap.get(key);
    }
    const edges = new Map();
    for (let i = 0; i < this.indices.length; i += 3) {
      const tri = [canon[this.indices[i]], canon[this.indices[i + 1]], canon[this.indices[i + 2]]];
      for (let k = 0; k < 3; k++) {
        const a = tri[k],
          b = tri[(k + 1) % 3];
        if (a === b) continue;
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        edges.set(key, (edges.get(key) || 0) + 1);
      }
    }
    let open = 0;
    for (const v of edges.values()) if (v === 1) open++;
    return open;
  }
}

// ============================================================================
// High-Detail Anatomical Sculptor
// ============================================================================
function buildCharacterMeshes(charId, tmpl) {
  const isMale = charId === 'male_bearded';
  const wp = tmpl.worldPos;
  const bn = tmpl.nameToIdx;

  const hipsY = wp.Hips[1];
  const spineY = wp.Spine[1];
  const chestY = wp.Chest[1];
  const neckY = wp.Neck[1];
  const headY = wp.Head[1];
  const headZ = wp.Head[2];

  // Height scaling derived straight from skeleton
  const hScale = hipsY / 0.9;
  const totalHeight = 1.80 * hScale; // ~1.79-1.89m matching skeleton
  const eyeY = headY + 0.168 * hScale; // Aligns cleanly with face proportions
  const crownY = headY + 0.278 * hScale;

  // UV layout inside 1024x1024 skin texture:
  // v in [0.00 .. 0.45]: Head/Face (v=0.05..0.42 is head; u=0.5 is front +Z face!)
  // v in [0.46 .. 1.00]: Torso, Arms, Hands, Legs, Feet, Toes
  const body = new WatertightMeshBuilder();

  // ------------------------------------------------------------------
  // 1. CONTINUOUS WATERTIGHT TORSO + PELVIS + NECK + HEAD + FACE
  // ------------------------------------------------------------------
  const torsoRings = 72;
  const torsoSegs = 56;
  const torsoBottomY = hipsY - 0.115 * hScale;

  // Helper returning torso+head joint blend for any height Y
  const getTorsoWeights = (y) => {
    if (y < spineY - 0.04) {
      const t = smoothstep(hipsY - 0.05, spineY, y);
      return [bn.Hips, 1 - t * 0.45, bn.Spine, t * 0.45];
    }
    if (y < chestY - 0.03) {
      const t = smoothstep(spineY - 0.04, chestY, y);
      return [bn.Spine, 1 - t, bn.Chest, t];
    }
    if (y < neckY) {
      const t = smoothstep(chestY + 0.04, neckY, y);
      return [bn.Chest, 1 - t, bn.Neck, t];
    }
    if (y < headY + 0.025) {
      const t = smoothstep(neckY, headY + 0.025, y);
      return [bn.Neck, 1 - t, bn.Head, t];
    }
    return [bn.Head, 1, 0, 0];
  };

  // Precompute cross-section radii along Y from crotch -> pelvis -> waist -> chest -> shoulders -> neck -> jaw -> face -> crown
  const sampleTorso = (tY, theta) => {
    const y = lerp(torsoBottomY + 0.004, crownY - 0.004, tY);
    const sinT = Math.sin(theta); // +1 on +X (Left), -1 on -X (Right)
    const cosT = Math.cos(theta); // +1 on +Z (Front), -1 on -Z (Back)
    const front = Math.max(0, cosT);
    const back = Math.max(0, -cosT);
    const absX = Math.abs(sinT);

    // Default body proportions
    let rx = 0.14;
    let rzF = 0.11;
    let rzB = 0.11;
    let zOff = 0;

    if (y <= neckY + 0.015) {
      // Lower pelvis -> waist -> chest -> shoulders -> base of neck
      const sPelvis = smoothstep(torsoBottomY, hipsY + 0.02, y);
      const sWaist = smoothstep(hipsY + 0.02, spineY + 0.05, y);
      const sChest = smoothstep(spineY + 0.05, chestY + 0.06, y);
      const sTrap = smoothstep(chestY + 0.07, neckY + 0.015, y);

      const hipW = isMale ? 0.162 : 0.168;
      const waistW = isMale ? 0.148 : 0.131;
      const chestW = isMale ? 0.196 : 0.168;
      const neckW = isMale ? 0.063 : 0.052;

      rx = lerp(0.06, hipW, Math.pow(sPelvis, 0.55));
      rx = lerp(rx, waistW, sWaist);
      rx = lerp(rx, chestW, sChest);
      rx = lerp(rx, neckW, sTrap);

      const hipD = isMale ? 0.114 : 0.118;
      const waistD = isMale ? 0.106 : 0.095;
      const chestD = isMale ? 0.128 : 0.114;
      const neckD = isMale ? 0.062 : 0.051;

      let d = lerp(0.05, hipD, Math.pow(sPelvis, 0.55));
      d = lerp(d, waistD, sWaist);
      d = lerp(d, chestD, sChest);
      d = lerp(d, neckD, sTrap);
      rzF = d;
      rzB = d;

      // Glutes fullness at back of hips
      rzB += gauss(y, hipsY - 0.01, 0.055) * (isMale ? 0.018 : 0.028) * Math.pow(back, 1.3) * (1 - 0.25 * gauss(sinT, 0, 0.22));
      // Spinal furrow along back
      rzB -= smoothstep(hipsY, chestY + 0.06, y) * (1 - sTrap) * 0.011 * gauss(sinT, 0, 0.18) * back;
      // Pectorals / Female bust contour
      if (isMale) {
        rzF += gauss(y, chestY + 0.035, 0.048) * 0.017 * smoothstep(0.06, 0.4, absX) * (1 - smoothstep(0.55, 0.9, absX)) * front;
        // Abs
        rzF += gauss(y, spineY + 0.02, 0.075) * 0.008 * Math.cos(sinT * 5.0) * smoothstep(0, 0.6, front) * (1 - smoothstep(0.35, 0.65, absX));
      } else {
        const breastLobe = gauss(absX, 0.44, 0.24) * gauss(y, chestY + 0.022, 0.042) * front;
        rzF += breastLobe * 0.036;
      }
      // Clavicle ridge near top of chest
      rzF += gauss(y, chestY + 0.12, 0.016) * 0.008 * smoothstep(0.15, 0.75, absX) * front;
      // Navel dimple
      rzF -= gauss(y, hipsY + 0.11, 0.012) * gauss(sinT, 0, 0.09) * 0.008 * front;
      zOff = smoothstep(chestY, neckY, y) * headZ * 0.5;
    } else if (y < headY + 0.025) {
      // Neck column transitioning cleanly to underside of jaw/chin
      const nt = smoothstep(neckY + 0.015, headY + 0.025, y);
      const neckW = isMale ? 0.062 : 0.051;
      rx = lerp(neckW, isMale ? 0.064 : 0.054, nt);
      rzF = lerp(neckW * 0.95, 0.075, Math.pow(nt, 1.8));
      rzB = lerp(neckW * 0.98, 0.066, nt);
      // Sternocleidomastoid muscle cords on sides of neck
      rx += 0.004 * gauss(absX, 0.65, 0.25) * Math.sin(nt * Math.PI);
      // Adam's apple on male
      if (isMale) rzF += 0.005 * gauss(nt, 0.48, 0.22) * gauss(sinT, 0, 0.14) * front;
      zOff = lerp(headZ * 0.5, headZ, nt);
    } else {
      // HEAD + SCULPTED HUMAN FACE (from jaw base headY+0.025 up to crownY)
      const hNorm = clamp((y - (headY + 0.025)) / (crownY - (headY + 0.025)), 0, 1);
      zOff = headZ;

      // Cranial profile envelope: jaw narrows smoothly into chin/neck below, widens at temples, domes at crown
      const skullCap = Math.sqrt(Math.max(0.001, 1 - Math.pow((hNorm - 0.56) / 0.45, 2)));
      const jawTaper = smoothstep(0.0, 0.46, hNorm);
      const headHalfW = isMale ? 0.084 : 0.078;
      const headBackD = isMale ? 0.105 : 0.098;
      const headFrontD = isMale ? 0.106 : 0.098;

      rx = headHalfW * lerp(0.55, 1.0, jawTaper) * Math.min(1, skullCap * 1.15);
      // Taper jaw width smoothly at front chin vs fuller jawline angles on sides
      const chinNarrow = (1 - jawTaper) * 0.024 * Math.pow(front, 1.6);
      const jawCorner = gauss(hNorm, 0.22, 0.12) * (isMale ? 0.011 : 0.005) * gauss(absX, 0.78, 0.2);
      rx = Math.max(0.012, rx - chinNarrow + jawCorner);

      rzB = headBackD * lerp(0.52, 1.0, smoothstep(0.0, 0.52, hNorm)) * skullCap;
      // Occipital hollow at nape of neck
      rzB -= gauss(hNorm, 0.12, 0.1) * 0.014 * back;

      rzF = headFrontD * lerp(0.68, 1.0, smoothstep(0.0, 0.45, hNorm)) * Math.min(1, skullCap * 1.12);
      // Forward chin projection + jaw underside slope
      const chinProj = gauss(hNorm, 0.13, 0.07) * gauss(sinT, 0, 0.28) * (isMale ? 0.024 : 0.017) * front;
      // Cheekbones (zygomatic arches)
      const cheekBone = gauss(hNorm, 0.45, 0.09) * gauss(absX, 0.52, 0.22) * 0.011 * front;
      // Eye sockets (deep orbital recesses centered at ±0.032 / ~sinT=±0.40, hNorm ~ 0.56)
      const eyeH = 0.56;
      const eyeSocketL = gauss(hNorm, eyeH, 0.055) * gauss(sinT, 0.42, 0.16);
      const eyeSocketR = gauss(hNorm, eyeH, 0.055) * gauss(sinT, -0.42, 0.16);
      const eyeSocket = (eyeSocketL + eyeSocketR) * front;
      // Eyelids framing top & bottom of eyeball so socket reveals the 3D eye sphere cleanly!
      const upperLid = (gauss(hNorm, eyeH + 0.048, 0.02) * (gauss(sinT, 0.42, 0.14) + gauss(sinT, -0.42, 0.14))) * front;
      const lowerLid = (gauss(hNorm, eyeH - 0.042, 0.018) * (gauss(sinT, 0.42, 0.14) + gauss(sinT, -0.42, 0.14))) * front;
      // Supraorbital brow ridge
      const browRidge = gauss(hNorm, eyeH + 0.085, 0.032) * (gauss(sinT, 0.34, 0.24) + gauss(sinT, -0.34, 0.24)) * (isMale ? 0.014 : 0.009) * front;
      // Sculpted Nose: nasal bridge + prominent rounded tip + side nostrils
      const noseBridge = smoothstep(0.37, 0.43, hNorm) * (1 - smoothstep(0.56, 0.65, hNorm)) * gauss(sinT, 0, 0.12) * 0.020 * front;
      const noseTip = gauss(hNorm, 0.405, 0.038) * gauss(sinT, 0, 0.12) * 0.026 * front;
      const nostrils = gauss(hNorm, 0.39, 0.022) * (gauss(sinT, 0.17, 0.075) + gauss(sinT, -0.17, 0.075)) * 0.010 * front;
      // Philtrum indent
      const philtrum = gauss(hNorm, 0.33, 0.025) * gauss(sinT, 0, 0.08) * 0.004 * front;
      // Sculpted Lips & Mouth crease
      const upperLip = gauss(hNorm, 0.285, 0.018) * gauss(sinT, 0, 0.24) * 0.012 * front;
      const mouthCrease = gauss(hNorm, 0.258, 0.009) * gauss(sinT, 0, 0.25) * 0.010 * front;
      const lowerLip = gauss(hNorm, 0.232, 0.020) * gauss(sinT, 0, 0.22) * 0.013 * front;
      // Forehead slight flattening at temples
      const templeHollow = gauss(hNorm, 0.65, 0.1) * gauss(absX, 0.78, 0.16) * 0.007;

      rzF += chinProj + cheekBone + browRidge + noseBridge + noseTip + nostrils + upperLip + lowerLip + upperLid * 0.009 + lowerLid * 0.006;
      rzF -= eyeSocket * 0.019 + philtrum + mouthCrease;
      rx -= templeHollow;

      // Subtle cheekbone side flare
      rx += gauss(hNorm, 0.45, 0.09) * gauss(absX, 0.85, 0.15) * 0.005;
    }

    const x = rx * sinT;
    const z = zOff + (cosT >= 0 ? rzF * cosT : rzB * cosT);

    // Map face UVs cleanly to [0..0.44] in V, [0.1..0.9] in U (front face at u = 0.5)
    let u, v;
    if (y >= headY + 0.01) {
      const signedAng = Math.atan2(sinT, cosT); // -PI..PI, 0 = front (+Z)
      u = 0.5 + (signedAng / (Math.PI * 2)) * 0.88;
      const hNorm = clamp((y - (headY + 0.01)) / (crownY - (headY + 0.01)), 0, 1);
      v = lerp(0.42, 0.04, hNorm);
    } else {
      const signedAng = Math.atan2(sinT, cosT);
      u = 0.5 + (signedAng / (Math.PI * 2)) * 0.88;
      const bNorm = clamp((y - torsoBottomY) / (headY + 0.01 - torsoBottomY), 0, 1);
      v = lerp(0.96, 0.46, bNorm);
    }

    const [j0, w0, j1, w1] = getTorsoWeights(y);
    return { x, y, z, u, v, j0, w0, j1, w1 };
  };

  body.addClosedLoft({
    rings: torsoRings,
    radialSegs: torsoSegs,
    startCap: { x: 0, y: torsoBottomY, z: 0, u: 0.5, v: 0.96, j0: bn.Hips, w0: 1 },
    endCap: { x: 0, y: crownY, z: headZ, u: 0.5, v: 0.04, j0: bn.Head, w0: 1 },
    sampleFn: (r, _tCol, theta) => sampleTorso(r / (torsoRings - 1), theta),
  });

  // Sculpted Ears (watertight closed elliptical shells embedded flush on both sides of head)
  for (const side of [1, -1]) {
    body.addClosedSphere({
      cx: side * (isMale ? 0.082 : 0.075),
      cy: eyeY - 0.014 * hScale,
      cz: headZ - 0.008,
      rx: 0.014,
      ry: 0.028 * hScale,
      rz: 0.020,
      segs: 12,
      rings: 10,
      j0: bn.Head,
      w0: 1,
      uMin: 0.14,
      uMax: 0.22,
      vMin: 0.20,
      vMax: 0.30,
      rotY: side * -0.22,
    });
  }

  // ------------------------------------------------------------------
  // 2. CONTINUOUS WATERTIGHT LEGS -> ANKLES -> HEELS -> FEET -> TOES
  // ------------------------------------------------------------------
  for (const sideName of ['Left', 'Right']) {
    const s = sideName === 'Left' ? 1 : -1;
    const jUp = bn[`${sideName}UpLeg`];
    const jLeg = bn[`${sideName}Leg`];
    const jFoot = bn[`${sideName}Foot`];

    const upX = wp[`${sideName}UpLeg`][0];
    const upY = wp[`${sideName}UpLeg`][1];
    const kneeX = wp[`${sideName}Leg`][0];
    const kneeY = wp[`${sideName}Leg`][1];
    const footX = wp[`${sideName}Foot`][0];
    const footY = wp[`${sideName}Foot`][1]; // ~0.075-0.079

    // Leg manifold runs continuously from deep inside hip (upY + 0.07) -> knee -> ankle -> heel -> sole -> toe front!
    // We model rings along leg down to ankle, then curve seamlessly along foot centerline through heel & arch to toe tip!
    const legRings = 46;
    const legSegs = 24;

    const sampleLeg = (rIdx, theta) => {
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const front = Math.max(0, cosT);
      const back = Math.max(0, -cosT);

      if (rIdx <= 30) {
        // Thigh -> Knee -> Calf -> Ankle (y from upY+0.075 down to footY+0.018)
        const lt = rIdx / 30;
        const yTop = upY + 0.075 * hScale;
        const yAnkle = footY + 0.016 * hScale;
        const y = lerp(yTop, yAnkle, lt);

        let cx = upX;
        let cz = 0;
        if (y >= kneeY) {
          const u = smoothstep(upY, kneeY, y);
          cx = lerp(upX, kneeX, u);
          cz = lerp(0, wp[`${sideName}Leg`][2], u);
        } else {
          const u = smoothstep(kneeY, footY, y);
          cx = lerp(kneeX, footX, u);
          cz = lerp(wp[`${sideName}Leg`][2], wp[`${sideName}Foot`][2], u);
        }

        // Anatomical muscle profile
        const kneeT = smoothstep(upY, kneeY, y);
        const calfT = smoothstep(kneeY, footY, y);
        const thighW = isMale ? 0.094 : 0.091;
        const kneeW = isMale ? 0.056 : 0.051;
        const calfW = isMale ? 0.064 : 0.057;
        const ankleW = isMale ? 0.039 : 0.034;

        let rx = lerp(thighW, kneeW, kneeT);
        if (y < kneeY) {
          rx = lerp(kneeW, ankleW, calfT) + gauss(calfT, 0.34, 0.22) * (calfW - ankleW);
        }
        let rz = rx * 1.04;
        // Quadriceps front curve & gastrocnemius calf rear bulge
        rz += gauss(y, lerp(upY, kneeY, 0.45), 0.1) * 0.012 * front;
        rz += gauss(calfT, 0.35, 0.18) * 0.018 * back;
        // Subtle patella knee cap
        rz += gauss(y, kneeY + 0.01, 0.025) * 0.008 * front;
        // Ankle malleolus bones on inner/outer ankle
        rx += gauss(lt, 0.96, 0.04) * 0.005 * Math.abs(sinT);

        const x = cx + rx * sinT;
        const z = cz + rz * cosT;

        // Bone weights smoothly blended across Hips -> UpLeg -> Leg -> Foot
        let j0 = jUp,
          w0 = 1,
          j1 = jLeg,
          w1 = 0;
        if (y > upY - 0.02) {
          const hw = smoothstep(upY + 0.05, upY - 0.04, y);
          j0 = bn.Hips;
          w0 = 1 - hw;
          j1 = jUp;
          w1 = hw;
        } else if (y > kneeY - 0.08) {
          const kw = smoothstep(kneeY + 0.08, kneeY - 0.07, y);
          j0 = jUp;
          w0 = 1 - kw;
          j1 = jLeg;
          w1 = kw;
        } else if (y > footY + 0.04) {
          j0 = jLeg;
          w0 = 1;
          j1 = jFoot;
          w1 = 0;
        } else {
          const fw = smoothstep(footY + 0.05, footY, y);
          j0 = jLeg;
          w0 = 1 - fw;
          j1 = jFoot;
          w1 = fw;
        }

        return { x, y, z, u: 0.72 + (theta / (Math.PI * 2)) * 0.22, v: lerp(0.54, 0.88, lt), j0, w0, j1, w1 };
      }

      // Rings 31..45: Seamless Heel -> Instep -> Arch -> Ball -> Forefoot -> Rounded Closed Toes!
      // At rIdx=30, ring is horizontal around ankle (footX, y=footY+0.016, z=footZ).
      // As ft increases from 0 -> 1 (rIdx 31..45), the ring smoothly pivots forward into the foot tube:
      // - Top half (cosT > 0) glides forward along instep/bridge/toes
      // - Bottom/back half (cosT < 0) swells back and down into the SOLID ROUNDED HEEL (z ~ footZ - 0.055, y = 0.000!)
      //   and flattens cleanly onto ground plane y = 0.000 across the whole sole!
      const ft = (rIdx - 30) / (legRings - 31); // 0.067 .. 1.0
      const footZ0 = wp[`${sideName}Foot`][2]; // -0.01

      // Centerline progression:
      // Top curve goes forward: footZ0 -> footZ0 + 0.165
      // Bottom curve drops to y=0 at heel (-0.052) and sweeps forward to y=0.002 at ball (+0.165)
      const zCenter = lerp(footZ0, footZ0 + 0.155 * hScale, smoothstep(0.05, 1.0, ft));
      const yTop = lerp(footY + 0.016, 0.036 * hScale, Math.pow(ft, 0.75)) + gauss(ft, 0.28, 0.22) * 0.012;
      const yBot = lerp(footY - 0.03, 0.0, smoothstep(0.0, 0.28, ft));
      const yMid = (yTop + yBot) * 0.5;
      const ry = Math.max(0.009, (yTop - yBot) * 0.5);

      // Foot width widens gently at ball of foot (ft ~ 0.65), then rounds to toe tip (ft -> 1.0)
      const toeTaper = ft > 0.76 ? Math.sqrt(Math.max(0.04, 1 - Math.pow((ft - 0.76) / 0.26, 2))) : 1.0;
      const baseW = (isMale ? 0.041 : 0.036) * (1 + gauss(ft, 0.65, 0.2) * 0.22) * toeTaper;

      // Cross-section shape: note at ankle (theta=0 was front +Z, theta=PI was back -Z),
      // we orient the ring progressively so theta=0 becomes TOP (+Y instep), theta=PI becomes SOLE (-Y),
      // or even simpler without twisting: keep sinT = +/-X width, and remap cosT cleanly!
      // At rIdx=30: cosT=+1 was Front (+Z), cosT=-1 was Back (-Z).
      // As ft goes 0 -> 1, the ring tilts by angle pitch = smoothstep(0, 0.55, ft) * PI/2!
      // Wait — tilting the ring cross-section smoothly around X by PI/2 turns a vertical ankle ring into a forward-extruded foot ring with ZERO twist!
      const tilt = smoothstep(0.0, 0.52, ft) * (Math.PI * 0.49);
      const cosTilt = Math.cos(tilt);
      const sinTilt = Math.sin(tilt);

      // Local ring offsets before tilt: (lx, ly_in_plane, lz_in_plane)
      // At tilt=0: lz_local = cosT * rx_z, ly_local = 0
      // At tilt=PI/2: ly_local = cosT * ry, lz_local = -cosT * small_z -> actually standard Rx(-tilt):
      // y' = -lz * sin(tilt), z' = lz * cos(tilt)
      // Wait: for cosT=+1 (front of ankle -> top of foot), we want y' POSITIVE and z' POSITIVE (forward)!
      // And for cosT=-1 (back of ankle -> HEEL & SOLE!), we want y' DOWN to 0 and z' BACKWARD into heel (-0.055)!
      const heelBackPush = (1 - smoothstep(0.05, 0.55, ft)) * (cosT < 0 ? (-cosT) * 0.032 * smoothstep(0, 0.25, ft) : 0);
      const toeFwdPush = smoothstep(0.15, 0.95, ft) * (cosT > 0 ? cosT * 0.025 : 0);

      // Vertical & Z offset around (zCenter, yMid):
      const rawZ = cosT * (isMale ? 0.044 : 0.038) * cosTilt - heelBackPush + toeFwdPush;
      const rawY = cosT * ry * sinTilt;
      let y = Math.max(0.0, yMid + rawY);
      // Flatten sole onto ground cleanly when ft >= 0.22 and below mid
      if (ft >= 0.18 && rawY < 0) {
        y = Math.max(0.0, lerp(y, 0.0, smoothstep(0.18, 0.42, ft) * 0.85));
      }
      // Subtle sculpted 5-toe wave at tip (ft > 0.72)
      let xOff = baseW * sinT;
      let z = zCenter + rawZ;
      if (ft > 0.72) {
        const bigToeBias = s * sinT < 0 ? 0.012 : -0.008 * Math.abs(sinT);
        z += bigToeBias * smoothstep(0.72, 1.0, ft);
        xOff *= 1 - 0.06 * Math.abs(Math.sin(sinT * Math.PI * 2.5)) * smoothstep(0.8, 1.0, ft);
      }

      const x = footX + xOff;
      const fw = smoothstep(0.0, 0.35, ft);
      return {
        x,
        y,
        z,
        u: 0.72 + (theta / (Math.PI * 2)) * 0.22,
        v: lerp(0.88, 0.98, ft),
        j0: jLeg,
        w0: 1 - fw,
        j1: jFoot,
        w1: fw,
      };
    };

    const footZ0 = wp[`${sideName}Foot`][2];
    body.addClosedLoft({
      rings: legRings,
      radialSegs: legSegs,
      startCap: {
        x: upX,
        y: upY + 0.078 * hScale,
        z: 0,
        u: 0.82,
        v: 0.54,
        j0: bn.Hips,
        w0: 1,
      },
      endCap: {
        x: footX - s * 0.006,
        y: 0.015 * hScale,
        z: footZ0 + 0.175 * hScale,
        u: 0.82,
        v: 0.98,
        j0: jFoot,
        w0: 1,
      },
      sampleFn: (r, _tCol, theta) => sampleLeg(r, theta),
    });
  }

  // ------------------------------------------------------------------
  // 3. CONTINUOUS WATERTIGHT ARMS -> WRISTS -> PALMS + CLOSED FINGERS & THUMB
  // ------------------------------------------------------------------
  for (const sideName of ['Left', 'Right']) {
    const s = sideName === 'Left' ? 1 : -1;
    const jSh = bn[`${sideName}Shoulder`];
    const jUp = bn[`${sideName}UpperArm`];
    const jFore = bn[`${sideName}Forearm`];
    const jHand = bn[`${sideName}Hand`];
    const jFin = bn[`${sideName}Fingers`];
    const jTh = bn[`${sideName}Thumb`];

    const pSh = wp[`${sideName}Shoulder`];
    const pUp = wp[`${sideName}UpperArm`];
    const pElb = wp[`${sideName}Forearm`];
    const pHand = wp[`${sideName}Hand`];
    const pFin = wp[`${sideName}Fingers`];
    const pTh = wp[`${sideName}Thumb`];

    // Arm spine from deep inside Chest/Shoulder socket -> UpperArm -> Elbow -> Forearm -> Wrist -> Palm Knuckles
    const armCtrl = [
      { p: [pSh[0] * 0.45, pSh[1] - 0.02, pSh[2]], rx: 0.056, rz: 0.056, j0: bn.Chest, w0: 0.8, j1: jSh, w1: 0.2 },
      { p: [pUp[0], pUp[1] + 0.005, pUp[2]], rx: isMale ? 0.062 : 0.050, rz: isMale ? 0.060 : 0.048, j0: jSh, w0: 0.45, j1: jUp, w1: 0.55 },
      { p: [lerp(pUp[0], pElb[0], 0.45), lerp(pUp[1], pElb[1], 0.45), lerp(pUp[2], pElb[2], 0.45)], rx: isMale ? 0.052 : 0.042, rz: isMale ? 0.052 : 0.042, j0: jUp, w0: 1, j1: jFore, w1: 0 },
      { p: pElb, rx: isMale ? 0.046 : 0.038, rz: isMale ? 0.046 : 0.038, j0: jUp, w0: 0.5, j1: jFore, w1: 0.5 },
      { p: [lerp(pElb[0], pHand[0], 0.42), lerp(pElb[1], pHand[1], 0.42), lerp(pElb[2], pHand[2], 0.42)], rx: isMale ? 0.044 : 0.036, rz: isMale ? 0.042 : 0.035, j0: jFore, w0: 1, j1: jHand, w1: 0 },
      { p: [lerp(pElb[0], pHand[0], 0.9), lerp(pElb[1], pHand[1], 0.9), lerp(pElb[2], pHand[2], 0.9)], rx: isMale ? 0.030 : 0.026, rz: isMale ? 0.026 : 0.023, j0: jFore, w0: 0.4, j1: jHand, w1: 0.6 },
      { p: pHand, rx: isMale ? 0.028 : 0.025, rz: isMale ? 0.036 : 0.032, j0: jHand, w0: 1, j1: jFin, w1: 0 },
      // Palm center (flattened in X for palm thickness, wider in Z for 4 knuckles)
      { p: [lerp(pHand[0], pFin[0], 0.52), lerp(pHand[1], pFin[1], 0.52), lerp(pHand[2], pFin[2], 0.52)], rx: isMale ? 0.020 : 0.017, rz: isMale ? 0.044 : 0.039, j0: jHand, w0: 0.85, j1: jFin, w1: 0.15 },
      // Palm knuckle end
      { p: [lerp(pHand[0], pFin[0], 0.78), lerp(pHand[1], pFin[1], 0.78), lerp(pHand[2], pFin[2], 0.78)], rx: isMale ? 0.016 : 0.014, rz: isMale ? 0.041 : 0.036, j0: jHand, w0: 0.5, j1: jFin, w1: 0.5 },
    ];

    const armRings = 26;
    const armSegs = 20;
    const sampleChain = (t) => {
      const f = t * (armCtrl.length - 1);
      const i0 = Math.min(armCtrl.length - 2, Math.floor(f));
      const frac = f - i0;
      const a = armCtrl[i0];
      const b = armCtrl[i0 + 1];
      return {
        x: lerp(a.p[0], b.p[0], frac),
        y: lerp(a.p[1], b.p[1], frac),
        z: lerp(a.p[2], b.p[2], frac),
        rx: lerp(a.rx, b.rx, frac),
        rz: lerp(a.rz, b.rz, frac),
        j0: frac < 0.5 ? a.j0 : b.j0,
        w0: lerp(a.w0, b.w0, frac),
        j1: frac < 0.5 ? a.j1 : b.j1,
        w1: lerp(a.w1, b.w1, frac),
      };
    };

    const endPalm = armCtrl[armCtrl.length - 1];
    body.addClosedLoft({
      rings: armRings,
      radialSegs: armSegs,
      startCap: {
        x: armCtrl[0].p[0],
        y: armCtrl[0].p[1] + 0.01,
        z: armCtrl[0].p[2],
        u: 0.25,
        v: 0.52,
        j0: bn.Chest,
        w0: 1,
      },
      endCap: {
        x: endPalm.p[0],
        y: endPalm.p[1] - 0.006,
        z: endPalm.p[2],
        u: 0.25,
        v: 0.90,
        j0: jHand,
        w0: 0.5,
        j1: jFin,
        w1: 0.5,
      },
      sampleFn: (r, _tc, theta) => {
        const t = r / (armRings - 1);
        const c = sampleChain(t);
        return {
          x: c.x + Math.sin(theta) * c.rx,
          y: c.y,
          z: c.z + Math.cos(theta) * c.rz,
          u: 0.10 + (theta / (Math.PI * 2)) * 0.28,
          v: lerp(0.52, 0.90, t),
          j0: c.j0,
          w0: c.w0,
          j1: c.j1,
          w1: c.w1,
        };
      },
    });

    // 4 Articulated Closed Fingers (Index -> Pinky) deeply rooted inside palm knuckles
    const palmEndPos = armCtrl[armCtrl.length - 1].p;
    const palmMidPos = armCtrl[armCtrl.length - 2].p;
    const fingerOffsets = [
      { zOff: 0.028, len: 0.068, rad: 0.0085 }, // Index
      { zOff: 0.009, len: 0.074, rad: 0.0088 }, // Middle
      { zOff: -0.010, len: 0.069, rad: 0.0082 }, // Ring
      { zOff: -0.028, len: 0.056, rad: 0.0072 }, // Pinky
    ];
    for (const fg of fingerOffsets) {
      const fRings = 8;
      const rootY = palmEndPos[1] + 0.008;
      const rootX = palmEndPos[0];
      const rootZ = palmEndPos[2] + fg.zOff * (isMale ? 1.04 : 0.94);
      const fLen = fg.len * hScale;
      const rad = fg.rad * (isMale ? 1.05 : 0.92);
      body.addClosedLoft({
        rings: fRings,
        radialSegs: 10,
        startCap: { x: rootX, y: rootY + 0.005, z: rootZ, u: 0.2, v: 0.91, j0: jHand, w0: 0.7, j1: jFin, w1: 0.3 },
        endCap: {
          x: rootX - s * 0.012,
          y: rootY - fLen,
          z: rootZ,
          u: 0.2,
          v: 0.95,
          j0: jFin,
          w0: 1,
        },
        sampleFn: (r, _tc, theta) => {
          const ft = r / (fRings - 1);
          const taper = ft > 0.75 ? lerp(1.0, 0.55, (ft - 0.75) / 0.25) : 1.0 - ft * 0.14;
          const knuckleBump = 1 + (gauss(ft, 0.35, 0.1) + gauss(ft, 0.7, 0.1)) * 0.12;
          const curveX = -s * Math.pow(ft, 1.5) * 0.011;
          const fw = smoothstep(0.0, 0.35, ft);
          return {
            x: rootX + curveX + Math.sin(theta) * rad * taper * knuckleBump,
            y: rootY - ft * fLen,
            z: rootZ + Math.cos(theta) * rad * taper * knuckleBump,
            u: 0.16 + (theta / (Math.PI * 2)) * 0.12,
            v: lerp(0.91, 0.95, ft),
            j0: jHand,
            w0: 1 - fw,
            j1: jFin,
            w1: fw,
          };
        },
      });
    }

    // Opposable Closed Thumb rooted inside thenar palm pad
    const thRoot = [palmMidPos[0] - s * 0.006, palmMidPos[1] + 0.012, palmMidPos[2] + 0.026];
    const thTip = [pTh[0] - s * 0.008, pTh[1] - 0.024 * hScale, pTh[2] + 0.014];
    const thRings = 7;
    body.addClosedLoft({
      rings: thRings,
      radialSegs: 10,
      startCap: { x: thRoot[0], y: thRoot[1] + 0.004, z: thRoot[2], u: 0.22, v: 0.90, j0: jHand, w0: 0.5, j1: jTh, w1: 0.5 },
      endCap: { x: thTip[0], y: thTip[1], z: thTip[2], u: 0.22, v: 0.94, j0: jTh, w0: 1 },
      sampleFn: (r, _tc, theta) => {
        const ft = r / (thRings - 1);
        const rad = (isMale ? 0.0105 : 0.009) * (ft > 0.72 ? lerp(1, 0.55, (ft - 0.72) / 0.28) : 1);
        const cx = lerp(thRoot[0], thTip[0], ft);
        const cy = lerp(thRoot[1], thTip[1], ft);
        const cz = lerp(thRoot[2], thTip[2], ft);
        const tw = smoothstep(0.0, 0.4, ft);
        return {
          x: cx + Math.sin(theta) * rad,
          y: cy,
          z: cz + Math.cos(theta) * rad,
          u: 0.16 + (theta / (Math.PI * 2)) * 0.12,
          v: lerp(0.90, 0.94, ft),
          j0: jHand,
          w0: 1 - tw,
          j1: jTh,
          w1: tw,
        };
      },
    });
  }

  body.computeSmoothNormals();
  const bodyOpenEdges = body.countGeometricOpenEdges();
  if (bodyOpenEdges !== 0) {
    throw new Error(`${charId} Body mesh has ${bodyOpenEdges} geometric open edges!`);
  }

  // ------------------------------------------------------------------
  // 4. REALISTIC 3D EYEBALLS (Closed spheres with forward iris UV)
  // ------------------------------------------------------------------
  const eyes = new WatertightMeshBuilder();
  const eyeX = isMale ? 0.032 : 0.0295;
  const eyeZ = headZ + (isMale ? 0.0835 : 0.0775);
  const eyeR = 0.0138;
  for (const s of [1, -1]) {
    // Map sphere directly so center front (+Z: theta=0, phi=PI/2) sits at UV (0.5, 0.5)
    const segs = 20;
    const rings = 14;
    const cx = s * eyeX;
    const cy = eyeY;
    const cz = eyeZ;
    const topI = eyes.addVertex(cx, cy + eyeR, cz, 0.5, 0.0, bn.Head, 1);
    const botI = eyes.addVertex(cx, cy - eyeR, cz, 0.5, 1.0, bn.Head, 1);
    const rows = [];
    for (let r = 1; r < rings; r++) {
      const phi = (r / rings) * Math.PI;
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const row = [];
      for (let c = 0; c <= segs; c++) {
        const theta = (c === segs ? 0 : c / segs) * Math.PI * 2;
        const nx = sinP * Math.sin(theta);
        const ny = cosP;
        const nz = sinP * Math.cos(theta);
        // Planar projection onto iris texture when facing forward (+Z)
        const u = nz > -0.1 ? 0.5 + nx * 0.5 : 0.05;
        const v = nz > -0.1 ? 0.5 - ny * 0.5 : 0.05;
        row.push(eyes.addVertex(cx + nx * eyeR, cy + ny * eyeR, cz + nz * eyeR, u, v, bn.Head, 1));
      }
      rows.push(row);
    }
    for (let c = 0; c < segs; c++) eyes.addTri(topI, rows[0][c], rows[0][c + 1]);
    for (let r = 0; r < rows.length - 1; r++) {
      for (let c = 0; c < segs; c++) {
        const a = rows[r][c];
        const b = rows[r][c + 1];
        const cV = rows[r + 1][c + 1];
        const d = rows[r + 1][c];
        eyes.addTri(a, d, cV);
        eyes.addTri(a, cV, b);
      }
    }
    const last = rows[rows.length - 1];
    for (let c = 0; c < segs; c++) eyes.addTri(botI, last[c + 1], last[c]);
  }
  eyes.computeSmoothNormals();

  // ------------------------------------------------------------------
  // 5. WATERTIGHT SWIMWEAR (Rugged Briefs / Shorts + Sports Wrap for Female)
  // ------------------------------------------------------------------
  const swimwear = new WatertightMeshBuilder();
  // Hip / Trunk wrap slightly offset outside body pelvis & upper legs
  const swBotY = hipsY - 0.125 * hScale;
  const swTopY = hipsY + 0.095 * hScale;
  swimwear.addClosedLoft({
    rings: 16,
    radialSegs: 40,
    startCap: { x: 0, y: swBotY + 0.005, z: 0, u: 0.5, v: 0.95, j0: bn.Hips, w0: 1 },
    endCap: { x: 0, y: swTopY - 0.005, z: 0, u: 0.5, v: 0.05, j0: bn.Hips, w0: 0.7, j1: bn.Spine, w1: 0.3 },
    sampleFn: (r, tc, theta) => {
      const t = r / 15;
      const y = lerp(swBotY, swTopY, t);
      const base = sampleTorso((y - torsoBottomY) / (crownY - torsoBottomY), theta);
      const pad = 0.0075 + gauss(t, 0.92, 0.08) * 0.003; // subtle waistband ridge
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      return {
        x: base.x + sinT * pad,
        y,
        z: base.z + cosT * pad,
        u: tc,
        v: 1 - t,
        j0: base.j0,
        w0: base.w0,
        j1: base.j1,
        w1: base.w1,
      };
    },
  });
  // Female athletic chest wrap (closed manifold band hugging torso)
  if (!isMale) {
    const topLo = chestY - 0.045 * hScale;
    const topHi = chestY + 0.082 * hScale;
    swimwear.addClosedLoft({
      rings: 12,
      radialSegs: 40,
      startCap: { x: 0, y: topLo + 0.004, z: 0, u: 0.5, v: 0.9, j0: bn.Chest, w0: 1 },
      endCap: { x: 0, y: topHi - 0.004, z: 0, u: 0.5, v: 0.1, j0: bn.Chest, w0: 1 },
      sampleFn: (r, tc, theta) => {
        const t = r / 11;
        const y = lerp(topLo, topHi, t);
        const base = sampleTorso((y - torsoBottomY) / (crownY - torsoBottomY), theta);
        const pad = 0.007;
        return {
          x: base.x + Math.sin(theta) * pad,
          y,
          z: base.z + Math.cos(theta) * pad,
          u: tc,
          v: 1 - t,
          j0: bn.Chest,
          w0: 1,
        };
      },
    });
  }
  swimwear.computeSmoothNormals();

  // ------------------------------------------------------------------
  // 6. HAIR & BEARD (Watertight, Detailed & Character-Specific)
  // ------------------------------------------------------------------
  let drawstring = null;
  if (isMale) {
    drawstring = new WatertightMeshBuilder();
    for (const s of [1, -1]) {
      drawstring.addClosedSphere({
        cx: s * 0.012,
        cy: swTopY - 0.025 * hScale,
        cz: 0.118,
        rx: 0.008,
        ry: 0.022,
        rz: 0.008,
        segs: 8,
        rings: 8,
        j0: bn.Hips,
        w0: 0.7,
        j1: bn.Spine,
        w1: 0.3,
      });
    }
    drawstring.computeSmoothNormals();
  }

  let hair = null;
  if (charId === 'female_dark' || charId === 'male_bearded') {
    hair = new WatertightMeshBuilder();
    const isLong = charId === 'female_dark';
    const hMinY = isLong ? neckY + 0.01 * hScale : headY + 0.175 * hScale;
    const hMaxY = crownY + 0.014 * hScale;
    const rings = isLong ? 18 : 12;
    const segs = 36;
    // Closed sculpted hair cap + side/back hair curtain (open forehead/face arc on front +Z!)
    hair.addClosedLoft({
      rings,
      radialSegs: segs,
      startCap: { x: 0, y: hMinY + 0.01, z: headZ - 0.06, u: 0.5, v: 0.9, j0: bn.Head, w0: 1 },
      endCap: { x: 0, y: hMaxY, z: headZ, u: 0.5, v: 0.05, j0: bn.Head, w0: 1 },
      sampleFn: (r, tc, theta) => {
        const t = r / (rings - 1);
        const y = lerp(hMinY, hMaxY, t);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        // Push front face arc back up/out so hair NEVER covers eyes/nose/mouth!
        const faceFront = Math.max(0, cosT);
        let effY = y;
        let pad = isLong ? 0.014 : 0.011;
        if (faceFront > 0.12) {
          // Raise hairline smoothly above forehead (y >= eyeY + 0.036)
          const hairlineY = eyeY + 0.036 * hScale + (1 - Math.abs(sinT)) * 0.012;
          effY = Math.max(y, lerp(y, hairlineY, smoothstep(0.12, 0.55, faceFront)));
          if (isLong && t < 0.45 && Math.abs(sinT) > 0.55) {
            // Side framing locks tuck smoothly behind cheekbones
            effY = y;
          }
        }
        const skullCap = Math.sqrt(Math.max(0.02, 1 - Math.pow(clamp((effY - (headY + 0.155 * hScale)) / (crownY - (headY + 0.14 * hScale)), -1, 1), 2)));
        const baseR = (isMale ? 0.086 : 0.080) * Math.max(0.68, skullCap) + pad;
        // Natural layered strand wave
        const lockWave = Math.sin(theta * 11 + t * 5) * 0.0045 + Math.cos(theta * 7 - t * 3) * 0.003;
        const flare = isLong ? (1 - t) * 0.018 * Math.max(0, 1 - faceFront * 1.4) : 0;
        const rx = baseR + lockWave + flare;
        const rz = (isMale ? 0.106 : 0.100) * Math.max(0.7, skullCap) + pad + lockWave + flare;
        const hw = effY < neckY + 0.05 ? 0.35 : 0;
        return {
          x: rx * sinT,
          y: effY,
          z: headZ + rz * cosT - (isLong && cosT > 0.35 ? 0.01 : 0),
          u: tc,
          v: 1 - t,
          j0: bn.Head,
          w0: 1 - hw,
          j1: bn.Neck,
          w1: hw,
        };
      },
    });
    hair.computeSmoothNormals();
  }

  let beard = null;
  if (isMale) {
    beard = new WatertightMeshBuilder();
    // Sculpted jaw beard + mustache cleanly framing mouth & chin (never blocking lips or nostrils!)
    const bMinY = headY + 0.024 * hScale;
    const bMaxY = eyeY - 0.035 * hScale;
    beard.addClosedLoft({
      rings: 12,
      radialSegs: 28,
      startCap: { x: 0, y: bMinY, z: headZ + 0.04, u: 0.5, v: 0.95, j0: bn.Head, w0: 1 },
      endCap: { x: 0, y: bMaxY, z: headZ + 0.04, u: 0.5, v: 0.1, j0: bn.Head, w0: 1 },
      sampleFn: (r, tc, theta) => {
        const t = r / 11;
        const y = lerp(bMinY, bMaxY, t);
        const sinT = Math.sin(theta);
        const cosT = Math.cos(theta);
        // Clamp beard onto front/sides of jaw (never wrapping around back of neck!)
        const zClamped = Math.max(-0.015, cosT);
        const base = sampleTorso((y - torsoBottomY) / (crownY - torsoBottomY), Math.atan2(sinT, zClamped));
        const mouthHole = gauss((y - eyeY) / hScale, -0.055, 0.016) * gauss(sinT, 0, 0.22);
        const out = (0.0085 + (1 - t) * 0.006 + Math.sin(theta * 14) * 0.002) * (1 - mouthHole * 0.95);
        return {
          x: base.x + sinT * out * 0.85,
          y: y - (1 - t) * Math.max(0, zClamped) * 0.012,
          z: base.z + zClamped * out,
          u: tc,
          v: 1 - t,
          j0: bn.Head,
          w0: 1,
        };
      },
    });
    beard.computeSmoothNormals();
  }

  void totalHeight;
  return { body, eyes, swimwear, drawstring, hair, beard };
}

// ============================================================================
// Procedural High-Detail PNG Texture Maps (1024x1024 Skin + Normal + Roughness)
// ============================================================================
function generateTextures(charId) {
  const palettes = {
    female_bald: {
      skin: [204, 157, 130],
      shadow: [152, 102, 82],
      blush: [212, 134, 118],
      lip: [168, 96, 86],
      brow: [92, 66, 48],
      irisA: [122, 106, 62],
      irisB: [74, 58, 32],
      swim: [58, 66, 74],
      hair: [52, 40, 32],
      stubble: 0,
    },
    female_dark: {
      skin: [132, 86, 62],
      shadow: [88, 52, 36],
      blush: [148, 86, 68],
      lip: [112, 64, 54],
      brow: [34, 24, 20],
      irisA: [86, 52, 32],
      irisB: [48, 28, 18],
      swim: [66, 54, 48],
      hair: [28, 22, 20],
      stubble: 0,
    },
    male_bearded: {
      skin: [192, 141, 112],
      shadow: [138, 90, 68],
      blush: [198, 122, 102],
      lip: [158, 92, 82],
      brow: [54, 38, 28],
      irisA: [108, 134, 152],
      irisB: [58, 80, 98],
      swim: [62, 68, 54],
      hair: [44, 32, 24],
      stubble: 0.45,
    },
  };
  const pal = palettes[charId];

  // 1. 1024x1024 Skin Albedo, Normal & Roughness Maps
  const S = 1024;
  const skinCol = new Uint8Array(S * S * 3);
  const skinNorm = new Uint8Array(S * S * 3);
  const skinRough = new Uint8Array(S * S * 3);

  for (let y = 0; y < S; y++) {
    const v = y / (S - 1);
    for (let x = 0; x < S; x++) {
      const u = x / (S - 1);
      const pore = (fbm(u * 95, v * 95, 3) - 0.5) * 14;
      const blotch = (fbm(u * 14, v * 14, 3) - 0.5) * 10;

      let r = pal.skin[0] + pore * 0.5 + blotch;
      let g = pal.skin[1] + pore * 0.42 + blotch * 0.8;
      let b = pal.skin[2] + pore * 0.36 + blotch * 0.7;
      let rough = 0.68;
      let nx = 0,
        ny = 0;

      if (v < 0.44) {
        // HEAD & FACE UV REGION (u = 0.5 is center of face; v = 0.04 crown .. 0.42 neck/jaw)
        const du = u - 0.5;
        const fh = clamp((v - 0.04) / 0.38, 0, 1); // 0 = crown, 1 = neck/jaw
        // Note: eye socket height was hNorm = 0.56 (from bottom of head 0 -> top 1),
        // and v was mapped 0.42 -> 0.04, so fh = 1 - hNorm = 0.44!
        const eyeFh = 0.44;

        // Warm cheek blush & nose tip tint
        const cheekTint = (gauss(du, 0.065, 0.032) + gauss(du, -0.065, 0.032)) * gauss(fh, 0.52, 0.065);
        const noseTint = gauss(du, 0, 0.022) * gauss(fh, 0.57, 0.045);
        const blushW = clamp(cheekTint * 0.48 + noseTint * 0.4, 0, 0.7);
        r = lerp(r, pal.blush[0], blushW);
        g = lerp(g, pal.blush[1], blushW);
        b = lerp(b, pal.blush[2], blushW);

        // Orbital eye shadow + lid lash lines (eyeballs sit at du = +-0.048..0.06)
        const orbL = gauss(du, 0.052, 0.022) * gauss(fh, eyeFh, 0.036);
        const orbR = gauss(du, -0.052, 0.022) * gauss(fh, eyeFh, 0.036);
        const lashL = gauss(du, 0.052, 0.018) * gauss(fh, eyeFh - 0.016, 0.008);
        const lashR = gauss(du, -0.052, 0.018) * gauss(fh, eyeFh - 0.016, 0.008);
        const orbShadow = clamp((orbL + orbR) * 0.35 + (lashL + lashR) * 0.55, 0, 0.8);
        r = lerp(r, pal.shadow[0] * 0.72, orbShadow);
        g = lerp(g, pal.shadow[1] * 0.72, orbShadow);
        b = lerp(b, pal.shadow[2] * 0.72, orbShadow);

        // Eyebrows (crisp natural hair strokes above sockets at fh ~ 0.355)
        const archL = gauss(fh, 0.355 + Math.abs(du - 0.045) * 0.18, 0.009) * smoothstep(0.018, 0.028, du) * (1 - smoothstep(0.068, 0.088, du));
        const archR = gauss(fh, 0.355 + Math.abs(du + 0.045) * 0.18, 0.009) * smoothstep(0.018, 0.028, -du) * (1 - smoothstep(0.068, 0.088, -du));
        const hairStroke = 0.65 + 0.35 * Math.sin(u * 900 + v * 120);
        const browW = clamp((archL + archR) * hairStroke * 0.92, 0, 0.92);
        r = lerp(r, pal.brow[0], browW);
        g = lerp(g, pal.brow[1], browW);
        b = lerp(b, pal.brow[2], browW);
        ny += (archL + archR) * 0.35;

        // Nostril shadow under nose tip (fh ~ 0.61)
        const nostW = clamp((gauss(du, 0.014, 0.008) + gauss(du, -0.014, 0.008)) * gauss(fh, 0.615, 0.013), 0, 0.75);
        r = lerp(r, pal.shadow[0] * 0.6, nostW);
        g = lerp(g, pal.shadow[1] * 0.6, nostW);
        b = lerp(b, pal.shadow[2] * 0.6, nostW);

        // Sculpted Lips (fh ~ 0.72..0.77) + Crisp dark mouth crease (fh ~ 0.742)
        const lipArch = gauss(fh, 0.742 - Math.cos(du * 45) * 0.004, 0.020) * (1 - smoothstep(0.032, 0.056, Math.abs(du)));
        const lipLine = gauss(fh, 0.742, 0.0055) * (1 - smoothstep(0.030, 0.052, Math.abs(du)));
        r = lerp(r, pal.lip[0], clamp(lipArch * 0.85, 0, 0.85));
        g = lerp(g, pal.lip[1], clamp(lipArch * 0.85, 0, 0.85));
        b = lerp(b, pal.lip[2], clamp(lipArch * 0.85, 0, 0.85));
        r = lerp(r, pal.shadow[0] * 0.48, clamp(lipLine * 0.88, 0, 0.88));
        g = lerp(g, pal.shadow[1] * 0.48, clamp(lipLine * 0.88, 0, 0.88));
        b = lerp(b, pal.shadow[2] * 0.48, clamp(lipLine * 0.88, 0, 0.88));
        rough = lerp(rough, 0.42, clamp(lipArch, 0, 1));

        // Subtle male stubble & forehead/neck ambient shadow
        if (pal.stubble > 0) {
          const stubZone = smoothstep(0.60, 0.75, fh) * (1 - smoothstep(0.90, 0.99, fh)) * (1 - smoothstep(0.11, 0.19, Math.abs(du)));
          const speck = hash2(x * 1.3, y * 1.3);
          const sw = stubZone * pal.stubble * (0.3 + 0.5 * speck) * (1 - lipArch);
          r = lerp(r, pal.brow[0], sw * 0.55);
          g = lerp(g, pal.brow[1], sw * 0.55);
          b = lerp(b, pal.brow[2], sw * 0.55);
        }
        // Subtle shaved scalp tone on female_bald crown
        if (charId === 'female_bald' && fh < 0.25) {
          const cap = smoothstep(0.25, 0.08, fh) * smoothstep(-0.08, 0.06, -cosForU(du));
          void cap;
          const scalp = smoothstep(0.26, 0.06, fh) * 0.22;
          r = lerp(r, pal.shadow[0], scalp);
          g = lerp(g, pal.shadow[1], scalp);
          b = lerp(b, pal.shadow[2], scalp);
        }
        // Under-jaw shadow
        const jawSh = gauss(fh, 0.93, 0.05) * 0.28;
        r = lerp(r, pal.shadow[0], jawSh);
        g = lerp(g, pal.shadow[1], jawSh);
        b = lerp(b, pal.shadow[2], jawSh);
      } else {
        // BODY / LIMBS / HANDS / FEET UV REGION
        // Subtle weathered survival grime near hands (v~0.90..0.95) & feet (v~0.88..0.98, u>0.65)
        const grime = (smoothstep(0.86, 0.98, v) * 0.22 + (fbm(u * 20, v * 20, 3) - 0.5) * 0.08);
        r = lerp(r, pal.shadow[0] * 0.82, clamp(grime, 0, 0.35));
        g = lerp(g, pal.shadow[1] * 0.82, clamp(grime, 0, 0.35));
        b = lerp(b, pal.shadow[2] * 0.82, clamp(grime, 0, 0.35));
        rough = clamp(0.66 + grime * 0.25, 0.5, 0.88);
      }

      // Micro skin normal perturbation
      const pDx = (fbm((u + 0.002) * 110, v * 110, 2) - fbm((u - 0.002) * 110, v * 110, 2)) * 2.5 + nx;
      const pDy = (fbm(u * 110, (v + 0.002) * 110, 2) - fbm(u * 110, (v - 0.002) * 110, 2)) * 2.5 + ny;
      const idx = (y * S + x) * 3;
      skinCol[idx] = clamp(Math.round(r), 0, 255);
      skinCol[idx + 1] = clamp(Math.round(g), 0, 255);
      skinCol[idx + 2] = clamp(Math.round(b), 0, 255);

      const nLen = Math.hypot(pDx, pDy, 1);
      skinNorm[idx] = clamp(Math.round(((pDx / nLen) * 0.5 + 0.5) * 255), 0, 255);
      skinNorm[idx + 1] = clamp(Math.round(((pDy / nLen) * 0.5 + 0.5) * 255), 0, 255);
      skinNorm[idx + 2] = clamp(Math.round(((1 / nLen) * 0.5 + 0.5) * 255), 0, 255);

      const rVal = clamp(Math.round(rough * 255), 0, 255);
      skinRough[idx] = rVal;
      skinRough[idx + 1] = rVal;
      skinRough[idx + 2] = rVal;
    }
  }

  // 2. 256x256 Detailed Eye Texture (Sclera + Limbal Ring + Radial Iris + Pupil + Specular Catchlight)
  const ES = 256;
  const eyeCol = new Uint8Array(ES * ES * 3);
  for (let y = 0; y < ES; y++) {
    for (let x = 0; x < ES; x++) {
      const dx = (x / (ES - 1) - 0.5) * 2;
      const dy = (y / (ES - 1) - 0.5) * 2;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      let r = 236,
        g = 230,
        b = 224; // Natural off-white sclera
      // Fine scleral veins near outer rim
      if (dist > 0.44) {
        const vein = Math.max(0, Math.sin(ang * 17 + dist * 14) * Math.cos(ang * 9 - dist * 8)) * smoothstep(0.45, 0.85, dist);
        r = lerp(r, 198, vein * 0.32);
        g = lerp(g, 132, vein * 0.32);
        b = lerp(b, 132, vein * 0.32);
        // Subtle ambient edge darkening
        const ao = smoothstep(0.65, 1.0, dist) * 0.25;
        r *= 1 - ao;
        g *= 1 - ao;
        b *= 1 - ao;
      }
      // Limbal dark ring (r = 0.36..0.44)
      if (dist < 0.44) {
        const fiber = 0.5 + 0.5 * Math.sin(ang * 42 + fbm(Math.cos(ang) * 4, Math.sin(ang) * 4, 2) * 8);
        const irisRad = dist / 0.42;
        r = lerp(pal.irisB[0], pal.irisA[0], fiber * (1 - irisRad * 0.35));
        g = lerp(pal.irisB[1], pal.irisA[1], fiber * (1 - irisRad * 0.35));
        b = lerp(pal.irisB[2], pal.irisA[2], fiber * (1 - irisRad * 0.35));
        // Dark outer limbus
        const limbus = smoothstep(0.35, 0.43, dist);
        r = lerp(r, 24, limbus * 0.78);
        g = lerp(g, 20, limbus * 0.78);
        b = lerp(b, 20, limbus * 0.78);
      }
      // Crisp deep black pupil (r < 0.175)
      if (dist < 0.178) {
        const pEdge = smoothstep(0.155, 0.178, dist);
        r = lerp(12, r, pEdge);
        g = lerp(12, g, pEdge);
        b = lerp(14, b, pEdge);
      }
      const idx = (y * ES + x) * 3;
      eyeCol[idx] = clamp(Math.round(r), 0, 255);
      eyeCol[idx + 1] = clamp(Math.round(g), 0, 255);
      eyeCol[idx + 2] = clamp(Math.round(b), 0, 255);
    }
  }

  // 3. 512x512 Swimwear Fabric Albedo, Normal & Roughness
  const WS = 512;
  const swimCol = new Uint8Array(WS * WS * 3);
  const swimNorm = new Uint8Array(WS * WS * 3);
  const swimRough = new Uint8Array(WS * WS * 3);
  for (let y = 0; y < WS; y++) {
    for (let x = 0; x < WS; x++) {
      const u = x / WS;
      const v = y / WS;
      const weave = ((x & 2) ^ (y & 2)) ? 6 : -6;
      const fold = Math.sin(v * 28 + Math.sin(u * 12) * 1.4) * 10;
      const wear = (fbm(u * 18, v * 18, 3) - 0.5) * 18;
      const idx = (y * WS + x) * 3;
      swimCol[idx] = clamp(Math.round(pal.swim[0] + weave + fold * 0.6 + wear), 0, 255);
      swimCol[idx + 1] = clamp(Math.round(pal.swim[1] + weave + fold * 0.6 + wear), 0, 255);
      swimCol[idx + 2] = clamp(Math.round(pal.swim[2] + weave + fold * 0.6 + wear), 0, 255);
      swimNorm[idx] = clamp(128 + weave * 3, 0, 255);
      swimNorm[idx + 1] = clamp(128 + Math.round(fold * 2), 0, 255);
      swimNorm[idx + 2] = 245;
      swimRough[idx] = 218;
      swimRough[idx + 1] = 218;
      swimRough[idx + 2] = 218;
    }
  }

  // 4. 256x256 Hair Strand Albedo & Normal + 2x2 Drawstring
  const HS = 256;
  const hairCol = new Uint8Array(HS * HS * 3);
  const hairNorm = new Uint8Array(HS * HS * 3);
  for (let y = 0; y < HS; y++) {
    for (let x = 0; x < HS; x++) {
      const u = x / HS;
      const v = y / HS;
      const strand = Math.sin(u * 260 + fbm(u * 18, v * 8, 2) * 9) * 14;
      const idx = (y * HS + x) * 3;
      hairCol[idx] = clamp(Math.round(pal.hair[0] + strand), 0, 255);
      hairCol[idx + 1] = clamp(Math.round(pal.hair[1] + strand * 0.9), 0, 255);
      hairCol[idx + 2] = clamp(Math.round(pal.hair[2] + strand * 0.8), 0, 255);
      hairNorm[idx] = clamp(128 + Math.round(strand * 3.5), 0, 255);
      hairNorm[idx + 1] = 128;
      hairNorm[idx + 2] = 242;
    }
  }

  const drawCol = new Uint8Array([190, 174, 140, 190, 174, 140, 190, 174, 140, 190, 174, 140]);

  return [
    encodePngRgb(S, S, skinCol), // 0
    encodePngRgb(S, S, skinNorm), // 1
    encodePngRgb(S, S, skinRough), // 2
    encodePngRgb(WS, WS, swimCol), // 3
    encodePngRgb(WS, WS, swimNorm), // 4
    encodePngRgb(WS, WS, swimRough), // 5
    encodePngRgb(ES, ES, eyeCol), // 6
    encodePngRgb(HS, HS, hairCol), // 7
    encodePngRgb(HS, HS, hairNorm), // 8
    encodePngRgb(2, 2, drawCol), // 9
  ];
}

function cosForU(du) {
  return Math.cos((du / 0.88) * Math.PI * 2);
}

// ============================================================================
// Binary GLTF (.glb) Packer
// ============================================================================
function packGlb(charId, tmpl, meshes, pngBuffers) {
  const chunks = [];
  const bufferViews = [];
  const accessors = [];
  let byteOffset = 0;

  function appendData(typedOrBuf, target = undefined) {
    const raw = Buffer.isBuffer(typedOrBuf)
      ? typedOrBuf
      : Buffer.from(typedOrBuf.buffer, typedOrBuf.byteOffset, typedOrBuf.byteLength);
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad > 0) {
      chunks.push(Buffer.alloc(pad));
      byteOffset += pad;
    }
    const bvIdx = bufferViews.length;
    const bv = { buffer: 0, byteOffset, byteLength: raw.length };
    if (target !== undefined) bv.target = target;
    bufferViews.push(bv);
    chunks.push(raw);
    byteOffset += raw.length;
    return bvIdx;
  }

  function addAccessor(typedArr, componentType, type, target = undefined, computeMinMax = false) {
    const bvIdx = appendData(typedArr, target);
    const cntMap = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    const comp = cntMap[type];
    const count = typedArr.length / comp;
    const acc = { bufferView: bvIdx, componentType, count, type };
    if (computeMinMax) {
      const min = new Array(comp).fill(Infinity);
      const max = new Array(comp).fill(-Infinity);
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < comp; k++) {
          const val = typedArr[i * comp + k];
          if (val < min[k]) min[k] = val;
          if (val > max[k]) max[k] = val;
        }
      }
      acc.min = min;
      acc.max = max;
    }
    const accIdx = accessors.length;
    accessors.push(acc);
    return accIdx;
  }

  // Embed images
  const images = pngBuffers.map((png) => ({
    bufferView: appendData(png),
    mimeType: 'image/png',
  }));
  const samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }];
  const textures = images.map((_, i) => ({ sampler: 0, source: i }));

  const materials = [
    {
      name: 'SkinMat',
      pbrMetallicRoughness: {
        baseColorTexture: { index: 0 },
        metallicFactor: 0,
        roughnessFactor: 1,
        roughnessTexture: { index: 2 },
      },
      normalTexture: { index: 1, scale: 0.42 },
    },
    {
      name: 'EyeMat',
      pbrMetallicRoughness: {
        baseColorTexture: { index: 6 },
        metallicFactor: 0,
        roughnessFactor: 0.08,
      },
    },
    {
      name: 'SwimwearMat',
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorTexture: { index: 3 },
        metallicFactor: 0.03,
        roughnessFactor: 1,
        roughnessTexture: { index: 5 },
      },
      normalTexture: { index: 4, scale: 0.4 },
    },
    {
      name: 'HairMat',
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorTexture: { index: 7 },
        metallicFactor: 0,
        roughnessFactor: 0.56,
      },
      normalTexture: { index: 8, scale: 0.55 },
    },
    {
      name: 'DrawstringMat',
      pbrMetallicRoughness: {
        baseColorTexture: { index: 9 },
        metallicFactor: 0,
        roughnessFactor: 0.72,
      },
    },
  ];

  // Skeleton IBMs
  const ibmAcc = addAccessor(tmpl.ibm, 5126, 'MAT4');
  const nodes = tmpl.jointNodes.map((n) => ({ ...n }));
  const skinJoints = nodes.map((_, i) => i);

  // Add Meshes & Nodes
  const gltfMeshes = [];
  const rootMeshNodes = [];

  function pushSkinnedMesh(name, builder, matIdx) {
    if (!builder) return;
    const posArr = new Float32Array(builder.positions);
    const normArr = new Float32Array(builder.normals);
    const uvArr = new Float32Array(builder.uvs);
    const jntArr = new Uint8Array(builder.joints);
    const wgtArr = new Float32Array(builder.weights);
    const useU32 = builder.positions.length / 3 > 65535;
    const idxArr = useU32 ? new Uint32Array(builder.indices) : new Uint16Array(builder.indices);

    const posAcc = addAccessor(posArr, 5126, 'VEC3', 34962, true);
    const normAcc = addAccessor(normArr, 5126, 'VEC3', 34962);
    const uvAcc = addAccessor(uvArr, 5126, 'VEC2', 34962);
    const jntAcc = addAccessor(jntArr, 5121, 'VEC4', 34962);
    const wgtAcc = addAccessor(wgtArr, 5126, 'VEC4', 34962);
    const idxAcc = addAccessor(idxArr, useU32 ? 5125 : 5123, 'SCALAR', 34963);

    const meshIdx = gltfMeshes.length;
    gltfMeshes.push({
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
          material: matIdx,
        },
      ],
    });
    const nodeIdx = nodes.length;
    nodes.push({ name, mesh: meshIdx, skin: 0 });
    rootMeshNodes.push(nodeIdx);
  }

  pushSkinnedMesh('Body', meshes.body, 0);
  pushSkinnedMesh('Eyes', meshes.eyes, 1);
  pushSkinnedMesh('Swimwear', meshes.swimwear, 2);
  pushSkinnedMesh('Drawstring', meshes.drawstring, 4);
  pushSkinnedMesh('Hair', meshes.hair, 3);
  pushSkinnedMesh('Beard', meshes.beard, 3);

  const charRootIdx = nodes.length;
  nodes.push({
    name: `Character_${charId}`,
    children: [0, ...rootMeshNodes],
  });

  // Pack Animations
  const gltfAnims = tmpl.animations.map((anim) => {
    const samplers = anim.samplers.map((s) => {
      const inAcc = addAccessor(new Float32Array(s.input), 5126, 'SCALAR', undefined, true);
      const outAcc = addAccessor(new Float32Array(s.output), 5126, s.outType);
      return { input: inAcc, interpolation: s.interpolation, output: outAcc };
    });
    const channels = anim.channels.map((c) => ({
      sampler: c.sampler,
      target: { node: c.targetNode, path: c.path },
    }));
    return { name: anim.name, samplers, channels };
  });

  const binBuf = Buffer.concat(chunks);
  const binPad = (4 - (binBuf.length % 4)) % 4;
  const paddedBin = binPad ? Buffer.concat([binBuf, Buffer.alloc(binPad)]) : binBuf;

  const gltfJson = {
    asset: { version: '2.0', generator: 'CaseSurvival Character Studio' },
    scene: 0,
    scenes: [{ nodes: [charRootIdx] }],
    nodes,
    skins: [{ inverseBindMatrices: ibmAcc, skeleton: 0, joints: skinJoints }],
    meshes: gltfMeshes,
    materials,
    textures,
    images,
    samplers,
    animations: gltfAnims,
    accessors,
    bufferViews,
    buffers: [{ byteLength: paddedBin.length }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltfJson), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + paddedBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // glTF
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jHdr = Buffer.alloc(8);
  jHdr.writeUInt32LE(jsonBuf.length, 0);
  jHdr.writeUInt32LE(0x4e4f534a, 4); // JSON

  const bHdr = Buffer.alloc(8);
  bHdr.writeUInt32LE(paddedBin.length, 0);
  bHdr.writeUInt32LE(0x004e4942, 4); // BIN

  return Buffer.concat([header, jHdr, jsonBuf, bHdr, paddedBin]);
}

// ============================================================================
// Generate All 3 Characters
// ============================================================================
for (const charId of ['female_bald', 'female_dark', 'male_bearded']) {
  const tmpl = readOriginalGlbTemplate(charId);
  const meshes = buildCharacterMeshes(charId, tmpl);
  const pngs = generateTextures(charId);
  const glb = packGlb(charId, tmpl, meshes, pngs);
  const outPath = path.join(CHAR_DIR, `${charId}.glb`);
  fs.writeFileSync(outPath, glb);
  console.log(
    `[OK] ${charId}.glb | ${(glb.length / 1024).toFixed(1)} KB | Body tris: ${meshes.body.indices.length / 3} | Body geometric open edges: ${meshes.body.countGeometricOpenEdges()}`,
  );
}
