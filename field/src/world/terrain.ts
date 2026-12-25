/**
 * The shape of the garden: rolling ground, the path network, and which rose
 * variety grows where. Everything is a pure function of position, so the field
 * has no edges and never has to be stored.
 *
 * Each function exists twice, in TypeScript (plants, player) and in GLSL
 * (ground, grass, petals). The two versions must stay in step.
 */
import { Color } from 'three';

export const PATH_HALF_WIDTH = 1.15;
export const PATH_SPACING_X = 38;
export const PATH_SPACING_Z = 54;
const DRIFT_SIZE = 24;

export function heightAt(x: number, z: number): number {
  return (
    4.5 * Math.sin(x * 0.0113 + 0.8) * Math.cos(z * 0.0127 - 0.5) +
    2.2 * Math.sin(x * 0.021 - z * 0.017 + 1.9) +
    0.8 * Math.sin(z * 0.047 + x * 0.019 + 0.6) +
    0.25 * Math.sin(x * 0.11 + 1.0) * Math.sin(z * 0.097)
  );
}

/** Position in the warped grid whose grid lines are the paths. */
export function pathGrid(x: number, z: number): [number, number] {
  return [
    x + 5.5 * Math.sin(z * 0.06 + 1.3) + 3.0 * Math.sin(z * 0.023 + x * 0.03),
    z + 5.0 * Math.sin(x * 0.055 + 0.4) + 3.5 * Math.sin(x * 0.019 - z * 0.027 + 2.0),
  ];
}

function distanceToLine(value: number, spacing: number): number {
  return Math.abs(value - Math.round(value / spacing) * spacing);
}

/** Approximate distance in metres to the middle of the nearest path. */
export function pathDistance(x: number, z: number): number {
  const [u, v] = pathGrid(x, z);
  return Math.min(distanceToLine(u, PATH_SPACING_X), distanceToLine(v, PATH_SPACING_Z));
}

/** World position of a point given in path-grid coordinates. */
export function fromPathGrid(u: number, v: number): [number, number] {
  let x = u;
  let z = v;
  for (let i = 0; i < 24; i++) {
    const [gu, gv] = pathGrid(x, z);
    x += u - gu;
    z += v - gv;
  }
  return [x, z];
}

export function hash(ix: number, iz: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

/** The roses. Repeats weight the mix towards reds and pinks. */
const ROSES = [
  '#980a1d', // deep red
  '#b40e22', // red
  '#f08fa9', // rose pink
  '#fbeedd', // ivory
  '#d8336a', // deep pink
  '#f6c6c4', // blush
  '#b40e22', // red
  '#f4a672', // apricot
  '#7c1038', // plum
  '#f08fa9', // rose pink
  '#ffe06a', // butter yellow
  '#f6c6c4', // blush
];

/** What takes the place of some of the other roses. */
const ACCENTS = [
  '#fdeee4', // white rose with pink tips
  '#ee6a45', // coral tulip
  '#ffc72e', // golden tulip
  '#7e2f78', // purple tulip
];

export const PALETTE = [...ROSES, ...ACCENTS].map((hex) => new Color(hex));
export const ROSE_COUNT = ROSES.length;
export const LAVENDER = new Color('#a183c4');

export type Kind = 'garden' | 'emperor' | 'tipped' | 'tulip' | 'lavender';

/** The true reds are Emperors, a larger flower on a taller bush. */
const RED = 1;
const isRed = (variety: number) => variety === 0 || variety === RED || variety === 6;

export function kindOf(variety: number): Kind {
  if (isRed(variety)) return 'emperor';
  if (variety < ROSE_COUNT) return 'garden';
  return variety === ROSE_COUNT ? 'tipped' : 'tulip';
}

/**
 * Settles what a patch grows, from its random number. Every red patch stays
 * red. Of the rest, one in five turns red too, and three in ten become accents.
 */
function varietyFrom(h: number): number {
  const rose = (h >>> 20) % ROSE_COUNT;
  if (isRed(rose)) return rose;
  const lot = (h >>> 3) % 10;
  if (lot < 2) return RED;
  return lot < 5 ? ROSE_COUNT + ((h >>> 8) % ACCENTS.length) : rose;
}

/** Stretches of path that have a border of lavender. */
export function hasBorder(x: number, z: number): boolean {
  return Math.sin(x * 0.083 + 1.1) * Math.sin(z * 0.071 + 2.4) + 0.4 * Math.sin(x * 0.19 - z * 0.16) > 0.1;
}

/** Index into PALETTE of the variety planted at a point. */
export function varietyAt(x: number, z: number): number {
  const wx = x + 4.0 * Math.sin(z * 0.13) + 1.5 * Math.sin(z * 0.37 + x * 0.21);
  const wz = z + 4.0 * Math.sin(x * 0.11 + 2.0) + 1.5 * Math.sin(x * 0.41 - z * 0.19);
  const cx = Math.floor(wx / DRIFT_SIZE);
  const cz = Math.floor(wz / DRIFT_SIZE);
  let best = Infinity;
  let variety = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const h = hash(cx + i, cz + j);
      const sx = (cx + i + 0.1 + (0.8 * (h & 1023)) / 1023) * DRIFT_SIZE - wx;
      const sz = (cz + j + 0.1 + (0.8 * ((h >>> 10) & 1023)) / 1023) * DRIFT_SIZE - wz;
      const d = sx * sx + sz * sz;
      if (d < best) {
        best = d;
        variety = varietyFrom(h);
      }
    }
  }
  return variety;
}

export const TERRAIN_GLSL = /* glsl */ `
const float PATH_HALF_WIDTH = ${PATH_HALF_WIDTH.toFixed(3)};
uniform vec3 uPalette[${PALETTE.length}];

float heightAt(vec2 p) {
  return 4.5 * sin(p.x * 0.0113 + 0.8) * cos(p.y * 0.0127 - 0.5)
    + 2.2 * sin(p.x * 0.021 - p.y * 0.017 + 1.9)
    + 0.8 * sin(p.y * 0.047 + p.x * 0.019 + 0.6)
    + 0.25 * sin(p.x * 0.11 + 1.0) * sin(p.y * 0.097);
}

vec3 groundNormal(vec2 p) {
  const float e = 0.25;
  float h = heightAt(p);
  return normalize(vec3(h - heightAt(p + vec2(e, 0.0)), e, h - heightAt(p + vec2(0.0, e))));
}

float pathDistance(vec2 p) {
  vec2 g = p + vec2(
    5.5 * sin(p.y * 0.06 + 1.3) + 3.0 * sin(p.y * 0.023 + p.x * 0.03),
    5.0 * sin(p.x * 0.055 + 0.4) + 3.5 * sin(p.x * 0.019 - p.y * 0.027 + 2.0));
  vec2 spacing = vec2(${PATH_SPACING_X.toFixed(1)}, ${PATH_SPACING_Z.toFixed(1)});
  vec2 d = abs(g - floor(g / spacing + 0.5) * spacing);
  return min(d.x, d.y);
}

uint hashCell(ivec2 c) {
  uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return h ^ (h >> 16u);
}

uint varietyFrom(uint h) {
  uint rose = (h >> 20u) % ${ROSE_COUNT}u;
  if (rose == 0u || rose == ${RED}u || rose == 6u) return rose;
  uint lot = (h >> 3u) % 10u;
  if (lot < 2u) return ${RED}u;
  return lot < 5u ? ${ROSE_COUNT}u + ((h >> 8u) % ${ACCENTS.length}u) : rose;
}

vec3 varietyColor(vec2 p) {
  vec2 w = p + vec2(
    4.0 * sin(p.y * 0.13) + 1.5 * sin(p.y * 0.37 + p.x * 0.21),
    4.0 * sin(p.x * 0.11 + 2.0) + 1.5 * sin(p.x * 0.41 - p.y * 0.19));
  const float size = ${DRIFT_SIZE.toFixed(1)};
  ivec2 c = ivec2(floor(w / size));
  float best = 1e9;
  uint variety = 0u;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      ivec2 n = c + ivec2(i, j);
      uint h = hashCell(n);
      vec2 r = vec2(float(h & 1023u), float((h >> 10u) & 1023u)) / 1023.0;
      vec2 s = (vec2(n) + 0.1 + 0.8 * r) * size - w;
      float d = dot(s, s);
      if (d < best) { best = d; variety = varietyFrom(h); }
    }
  }
  return uPalette[variety];
}
`;
