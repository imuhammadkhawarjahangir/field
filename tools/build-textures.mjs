/**
 * Builds the files in public/textures from the original scans listed in
 * public/textures/CREDITS.md. Only needed when a texture has to change:
 *
 *   npm install --no-save sharp
 *   node tools/build-textures.mjs <folder with the originals>
 */
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

const RAW = process.argv[2];
const OUT = new URL('../public/textures/', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const jpeg = (image, quality) => image.jpeg({ quality, chromaSubsampling: '4:4:4', mozjpeg: true });

function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function pixels(file, channels) {
  let image = sharp(`${RAW}/${file}`);
  image = channels === 1 ? image.greyscale() : image.removeAlpha();
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height, c: info.channels };
}

/* Leaves: six good leaflets, two damaged ones and four whole sprigs, in a 4 by 3 grid. */
async function leaves() {
  const base = 'leafset024/LeafSet024_2K-JPG_';
  const [color, normal, opacity] = await Promise.all([
    pixels(`${base}Color.jpg`, 3),
    pixels(`${base}NormalGL.jpg`, 3),
    pixels(`${base}Opacity.jpg`, 1),
  ]);
  // Each leaf in the scan: left, top, width, height.
  const scans = [
    [799, 8, 450, 651], [95, 13, 498, 657], [1474, 14, 470, 647], [108, 705, 463, 636],
    [797, 722, 462, 630], [1471, 695, 459, 659], [783, 1382, 476, 647], [1468, 1387, 462, 644],
  ];
  const CELL = 512;
  const W = CELL * 4;
  const H = CELL * 3;
  const rgb = Buffer.alloc(W * H * 3);
  const nrm = Buffer.alloc(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    rgb.set([74, 112, 40], i * 3); // leaf green, so shrunken copies do not pick up a dark rim
    nrm.set([128, 128, 0], i * 3);
  }

  /** Copies a leaf into a cell: stalk at (bx, by), pointing `angle` right of up, `size` long. */
  const stamp = (cell, scan, bx, by, angle, size, shade = 1) => {
    const [sx, sy, sw, sh] = scans[scan];
    const scale = sh / size;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const ox = (cell % 4) * CELL;
    const oy = Math.floor(cell / 4) * CELL;
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        const sum = [0, 0, 0, 0, 0, 0];
        let cover = 0;
        for (const [jx, jy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
          const dx = x + jx - bx;
          const dy = y + jy - by;
          const lx = dx * cos + dy * sin;
          const ly = -dx * sin + dy * cos;
          const px = Math.round(sx + sw / 2 + lx * scale);
          const py = Math.round(sy + sh + ly * scale);
          if (px < sx - 4 || px > sx + sw + 4 || py < sy - 4 || py > sy + sh + 4) continue;
          if (px < 0 || py < 0 || px >= color.w || py >= color.h) continue;
          const k = py * color.w + px;
          const a = opacity.data[k] / 255;
          if (a <= 0) continue;
          cover += a / 4;
          for (let c = 0; c < 3; c++) sum[c] += color.data[k * 3 + c] * shade * a;
          const nx = normal.data[k * 3] / 127.5 - 1;
          const ny = normal.data[k * 3 + 1] / 127.5 - 1;
          sum[3] += (nx * cos + ny * sin) * a;
          sum[4] += (-nx * sin + ny * cos) * a;
        }
        if (cover <= 0) continue;
        const k = ((oy + y) * W + ox + x) * 3;
        const t = cover * 4;
        for (let c = 0; c < 3; c++) rgb[k + c] = clamp(rgb[k + c] * (1 - cover) + (sum[c] / t) * cover, 0, 255);
        nrm[k] = nrm[k] * (1 - cover) + ((sum[3] / t) * 0.5 + 0.5) * 255 * cover;
        nrm[k + 1] = nrm[k + 1] * (1 - cover) + ((sum[4] / t) * 0.5 + 0.5) * 255 * cover;
        nrm[k + 2] = Math.max(nrm[k + 2], cover * 255);
      }
    }
  };

  const stalk = (cell) => {
    const ox = (cell % 4) * CELL + CELL / 2;
    const oy = Math.floor(cell / 4) * CELL;
    for (let y = 226; y < 506; y++) {
      for (let x = -3; x <= 3; x++) {
        const k = ((oy + y) * W + ox + x) * 3;
        const light = 1 - Math.abs(x) * 0.12;
        rgb.set([96 * light, 104 * light, 48 * light], k);
        nrm.set([clamp(128 + x * 30, 0, 255), 128, 255], k);
      }
    }
  };

  for (let i = 0; i < 8; i++) stamp(i, i, CELL / 2, CELL - 18, 0, CELL - 40);
  const r = random(5);
  for (let i = 0; i < 4; i++) {
    const cell = 8 + i;
    const pick = () => Math.floor(r() * (i === 3 ? 8 : 6));
    const wobble = (amount) => (r() - 0.5) * amount;
    stalk(cell);
    for (const side of [-1, 1]) {
      stamp(cell, pick(), CELL / 2 + side * 5, 452 + wobble(14), side * (1.2 + wobble(0.16)), 158, 0.9 + wobble(0.16));
    }
    for (const side of [-1, 1]) {
      stamp(cell, pick(), CELL / 2 + side * 5, 326 + wobble(14), side * (1.08 + wobble(0.16)), 182, 0.95 + wobble(0.16));
    }
    stamp(cell, pick(), CELL / 2, 232, wobble(0.14), 218);
  }
  const raw = { raw: { width: W, height: H, channels: 3 } };
  await sharp(rgb, raw).webp({ quality: 86, smartSubsample: true }).toFile(`${OUT}leaf.webp`);
  await jpeg(sharp(nrm, raw), 88).toFile(`${OUT}leaf-normal.jpg`);
}

/* Petal: red is tone, green and blue the surface normal. Veins fan out from the base and fork. */
async function petal() {
  const N = 1024;
  const vein = new Float32Array(N * N);
  const r = random(77);
  const dab = (x, y, radius, depth) => {
    const R = Math.ceil(radius * 2.2);
    for (let j = -R; j <= R; j++) {
      for (let i = -R; i <= R; i++) {
        const px = Math.round(x) + i;
        const py = Math.round(y) + j;
        if (px < 0 || py < 0 || px >= N || py >= N) continue;
        const d = Math.hypot(px - x, py - y) / radius;
        const v = depth * Math.exp(-d * d * 1.6);
        const k = py * N + px;
        if (v > vein[k]) vein[k] = v;
      }
    }
  };
  const grow = (x, y, angle, width, depth, level) => {
    const drift = (r() - 0.5) * 0.004;
    let run = 0;
    const fork = 60 + r() * 130;
    while (y > -5 && x > -5 && x < N + 5) {
      dab(x, y, width, depth);
      angle += drift + (r() - 0.5) * 0.035;
      // Veins keep spreading away from the middle as the petal widens.
      angle += (((x / N - 0.5) * 1.35 - angle) * 0.004);
      x += Math.sin(angle) * 1.6;
      y -= Math.cos(angle) * 1.6;
      run += 1.6;
      width = Math.max(0.9, width * 0.9992);
      depth *= 0.99965;
      if (run > fork) {
        if (level < 6) {
          const split = 0.13 + r() * 0.17;
          grow(x, y, angle - split, width * 0.8, depth * 0.88, level + 1);
          grow(x, y, angle + split, width * 0.8, depth * 0.88, level + 1);
        }
        return;
      }
    }
  };
  for (let i = 0; i < 17; i++) {
    const t = i / 16 - 0.5;
    grow(N / 2 + t * 190, N - 1, t * 1.15, 3.2, 1, 0);
  }

  const lattice = (cells, seed) => {
    const g = random(seed);
    const v = Float32Array.from({ length: (cells + 1) ** 2 }, () => g());
    return (x, y) => {
      const fx = (x / N) * cells, fy = (y / N) * cells;
      const ix = Math.min(cells - 1, Math.floor(fx)), iy = Math.min(cells - 1, Math.floor(fy));
      const s = (t) => t * t * (3 - 2 * t);
      const tx = s(fx - ix), ty = s(fy - iy);
      const at = (i, j) => v[j * (cells + 1) + i];
      return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
    };
  };
  const broad = lattice(5, 1), mottled = lattice(23, 2), fine = lattice(180, 3), grain = lattice(420, 4);
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const k = y * N + x;
      const crease = Math.sin((x / N - 0.5) * 46 * (0.6 + 0.4 * (y / N)) + broad(x, y) * 7) * 0.5 + 0.5;
      height[k] = -vein[k] * 1.5 + broad(x, y) * 9 + mottled(x, y) * 2.4 + crease * 1.5 + fine(x, y) * 0.55 + grain(x, y) * 0.22;
    }
  }
  const out = Buffer.alloc(N * N * 3);
  const at = (x, y) => height[clamp(y, 0, N - 1) * N + clamp(x, 0, N - 1)];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const k = y * N + x;
      const nx = (at(x - 1, y) - at(x + 1, y)) * 0.55;
      const ny = (at(x, y + 1) - at(x, y - 1)) * 0.55;
      const l = Math.hypot(nx, ny, 1);
      const tone = 0.86 - vein[k] * 0.13 + (mottled(x, y) - 0.5) * 0.12 + (broad(x, y) - 0.5) * 0.1 + (fine(x, y) - 0.5) * 0.07;
      out.set([clamp(tone, 0, 1) * 255, (nx / l) * 127.5 + 127.5, (ny / l) * 127.5 + 127.5], k * 3);
    }
  }
  await jpeg(sharp(out, { raw: { width: N, height: N, channels: 3 } }), 86).toFile(`${OUT}petal.jpg`);
}

/* Ground scans: colour, and a second file with the normal in red and green and the height in blue. */
async function ground(name, source, size, height) {
  await sharp(`${RAW}/${source}_diff.jpg`).resize(size).webp({ quality: 78, smartSubsample: true }).toFile(`${OUT}${name}.webp`);
  const half = 1024;
  const n = await sharp(`${RAW}/${source}_nor.jpg`).resize(half).removeAlpha().raw().toBuffer();
  const h = height ? await sharp(`${RAW}/${source}_disp.jpg`).resize(half).greyscale().normalise().raw().toBuffer() : null;
  for (let i = 0; i < half * half; i++) n[i * 3 + 2] = h ? h[i] : 128;
  await jpeg(sharp(n, { raw: { width: half, height: half, channels: 3 } }), 80).toFile(`${OUT}${name}-normal.jpg`);
}

/* Sky: the upper half of the photograph, squeezed into eight bits as v / (1 + v). */
async function sky() {
  const b = readFileSync(`${RAW}/sky.hdr`);
  let i = 0;
  const line = () => {
    let s = '';
    while (b[i] !== 10) s += String.fromCharCode(b[i++]);
    i++;
    return s;
  };
  let l;
  do l = line(); while (!l.startsWith('-Y'));
  const [h, w] = l.match(/-Y (\d+) \+X (\d+)/).slice(1).map(Number);
  const top = h / 2;
  const out = Buffer.alloc(w * top * 3);
  const row = new Uint8Array(w * 4);
  const sun = { peak: 0, x: 0, y: 0 };
  // Nine numbers per colour that describe the light arriving from every direction.
  const sh = Array.from({ length: 9 }, () => [0, 0, 0]);
  const SUN_AZIMUTH = 0.62;
  const SUN_U = 0.612;
  const r = random(9);
  for (let y = 0; y < top; y++) {
    i += 4;
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < w) {
        let n = b[i++];
        if (n > 128) {
          const v = b[i++];
          for (n -= 128; n > 0; n--) row[x++ * 4 + c] = v;
        } else for (; n > 0; n--) row[x++ * 4 + c] = b[i++];
      }
    }
    const elevation = (0.5 - (y + 0.5) / h) * Math.PI;
    const area = ((2 * Math.PI) / w) * (Math.PI / h) * Math.cos(elevation);
    for (let x = 0; x < w; x++) {
      const f = row[x * 4 + 3] ? 2 ** (row[x * 4 + 3] - 136) : 0;
      const v = [0, 1, 2].map((c) => row[x * 4 + c] * f);
      const lum = v[0] * 0.2126 + v[1] * 0.7152 + v[2] * 0.0722;
      if (lum > sun.peak) Object.assign(sun, { peak: lum, x: x / w, y: (elevation * 180) / Math.PI });
      for (let c = 0; c < 3; c++) out[(y * w + x) * 3 + c] = clamp((v[c] / (1 + v[c])) ** (1 / 2.2) * 255 + r() - 0.5, 0, 255);
      const az = SUN_AZIMUTH + ((x + 0.5) / w - SUN_U) * 2 * Math.PI;
      const dx = Math.sin(az) * Math.cos(elevation), dy = Math.sin(elevation), dz = -Math.cos(az) * Math.cos(elevation);
      const basis = [0.282095, 0.488603 * dy, 0.488603 * dz, 0.488603 * dx, 1.092548 * dx * dy, 1.092548 * dy * dz, 0.315392 * (3 * dz * dz - 1), 1.092548 * dx * dz, 0.546274 * (dx * dx - dy * dy)];
      for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k][c] += v[c] * basis[k] * area;
    }
  }
  await jpeg(sharp(out, { raw: { width: w, height: top, channels: 3 } }), 88).toFile(`${OUT}sky.jpg`);
  console.log('sun', sun);
  writeFileSync(`${OUT}../../src/world/sky-light.json`, `${JSON.stringify(sh.map((v) => v.map((n) => +n.toFixed(4))))}\n`);
}

await Promise.all([
  leaves(),
  petal(),
  sky(),
  ground('path', 'grass_path_2', 2048, true),
  ground('soil', 'mud_forest', 2048, true),
  ground('turf', 'sparse_grass', 1024, false),
  ground('bark', 'bark', 512, false),
]);
