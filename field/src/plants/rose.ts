/** The parts of a rose: bloom, leaf and cane. */
import { Quaternion, Vector3 } from 'three';
import { Surface, type PlantBuilder, type VertexInfo } from './builder';
import { between, random } from './random';

/** 0 is for arm's length, 1 for a few metres, 2 for the middle distance, 3 for beyond that. */
export type Detail = 0 | 1 | 2 | 3;

const UP = new Vector3(0, 1, 0);
const GOLDEN_ANGLE = 2.399963;
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export interface Bloom {
  center: Vector3;
  /** Direction the flower faces. */
  axis: Vector3;
  radius: number;
  /** 0 is a tight bud, 1 a fully open flower. */
  open: number;
  /** Past its best: fewer petals, lying flat around a boss of golden stamens. */
  blown?: boolean;
  /** The petals blush pink towards their tips. */
  tipped?: boolean;
  /** 0 is fresh, 1 has petals browning at the rim. */
  age: number;
  ao: number;
  flex: number;
  seed: number;
}

const ACROSS = [7, 5, 3, 2];
const ALONG = [6, 4, 2, 1];

/**
 * Petals sit on a golden-angle spiral, as they do on a real rose. Inner petals
 * are tall, narrow and wrapped around the heart; outer ones lie open with the
 * rim rolled back.
 */
export function addBloom(b: PlantBuilder, bloom: Bloom, detail: Detail): void {
  const r = random(bloom.seed);
  const turn = new Quaternion().setFromUnitVectors(UP, bloom.axis);
  const bud = bloom.open < 0.3;
  const petals = (bud ? [9, 7, 4, 3] : bloom.blown ? [15, 13, 8, 5] : [28, 23, 10, 5])[detail];
  const us = ACROSS[detail];
  const vs = ALONG[detail];
  const spin = r() * Math.PI * 2;
  const p = new Vector3();
  const place = (x: number, y: number, z: number) =>
    p.set(x, y, z).multiplyScalar(bloom.radius).applyQuaternion(turn).add(bloom.center);
  const hue = r();

  for (let i = 0; i < petals; i++) {
    const step = i / (petals - 1);
    const t = bloom.blown ? mix(0.52, 1, step) : step;
    const angle = spin + i * GOLDEN_ANGLE + between(r, -0.17, 0.17);
    const spread = mix(0.34, 1, bloom.open);
    const rim = mix(0.09, 0.97, Math.pow(t, 0.84)) * spread * between(r, 0.92, 1.06);
    const outerHeight = bloom.blown ? 0.34 : mix(1.08, 0.62, bloom.open);
    const height = mix(1.04, outerHeight, smooth(t)) * between(r, 0.92, 1.06);
    const halfAngle = mix(1.8, [0.72, 0.72, 0.85, 0.9][detail], Math.pow(t, 0.55)) * between(r, 0.92, 1.08);
    const curl = smooth(clamp01((t - 0.28) / 0.72)) * bloom.open * between(r, 0.6, 1.35);
    const closing = 0.42 * (1 - t);
    const wave = r() * 6.28;
    const ruffle = between(r, 0.012, 0.045) * t * bloom.open;
    const lean = between(r, -0.05, 0.05) * t;
    const tone = between(r, 0.92, 1.04);
    const rows: number[][] = [];

    for (let ui = 0; ui <= us; ui++) {
      const row: number[] = [];
      for (let vi = 0; vi <= vs; vi++) {
        const u = (ui / us) * 2 - 1;
        const au = Math.abs(u);
        // Shorten the sides so the free edge is a rounded lobe with a slight point.
        const along = vi / vs;
        const v = along * (1 - 0.34 * Math.pow(au, 2.8) + 0.04 * (1 - au) * t);
        const quarter = Math.min(v * Math.PI * 0.5, Math.PI / 2);
        let radial = mix(0.05, rim, Math.pow(Math.sin(quarter), 0.9));
        let y = height * (1 - Math.cos(quarter));
        radial *= 1 - closing * v * v;
        // One edge tucks under its neighbour, which gives the spiral seen from above.
        radial += u * 0.05 * v * mix(0.8, 1.2, t);
        const roll = clamp01((v - 0.6) / 0.4);
        const side = clamp01((au - 0.55) / 0.45) * v;
        radial += curl * (roll * roll * 0.17 + side * side * 0.06);
        y -= curl * (roll * roll * 0.25 + side * side * 0.05);
        y += (Math.sin(u * 4.2 + wave) + 0.5 * Math.sin(u * 9.1 + wave * 2)) * ruffle * v * v + lean * u * v;
        const width = halfAngle * (0.45 + 0.55 * Math.sin(Math.min(1, v * 1.3) * Math.PI * 0.5));
        const a = angle + u * width;
        place(Math.cos(a) * radial, y - 0.2, Math.sin(a) * radial);
        // Light fades quickly between the petals and is brightest on the rims.
        const depth = bloom.blown ? mix(0.62, 1, v) : mix(0.3, 1, Math.pow(v, 1.4));
        row.push(
          b.vertex(p, {
            color: [depth * mix(0.86, 1, t) * tone, bloom.tipped ? -1 : bloom.age * mix(0.4, 1, t), hue],
            ao: bloom.ao * mix(bloom.blown ? 0.7 : 0.4, 1, v) * mix(0.84, 1, t),
            flex: bloom.flex,
            thin: mix(0.4, 0.95, t) * mix(0.4, 1, v),
            surface: Surface.petal,
            u: ui / us,
            v: along,
          }),
        );
      }
      rows.push(row);
    }
    b.sheet(rows);
  }

  if (bloom.blown && detail < 3) addStamens(b, bloom, detail, r, place, p);

  // Green sepals cup the base, and show most on a bud.
  if (detail < 2 || (detail === 2 && bud)) {
    const out = bud ? 0.4 : 0.85;
    for (let i = 0; i < 5; i++) {
      const a = spin + (i / 5) * Math.PI * 2;
      const point = (radial: number, y: number, da: number, light: number) =>
        b.vertex(place(Math.cos(a + da) * radial, y, Math.sin(a + da) * radial), {
          color: [0.075 * light, 0.13 * light, 0.035 * light],
          ao: bloom.ao * 0.8,
          flex: bloom.flex,
          thin: 0.3,
          surface: Surface.plain,
        });
      const root = point(0.03, -0.34, 0, 0.8);
      const left = point(out * 0.5, -0.19, -0.42, 1);
      const right = point(out * 0.5, -0.19, 0.42, 1);
      const tip = point(out, bud ? 0.46 : -0.24, 0, 1.2);
      b.quad(root, left, tip, right);
    }
  }
}

function addStamens(
  b: PlantBuilder,
  bloom: Bloom,
  detail: Detail,
  r: () => number,
  place: (x: number, y: number, z: number) => Vector3,
  p: Vector3,
): void {
  const info = (light: number): VertexInfo => ({
    color: [0.72 * light, 0.42 * light, 0.045 * light],
    ao: bloom.ao * 0.9,
    flex: bloom.flex,
    thin: 0.3,
    surface: Surface.plain,
  });
  const count = [58, 26, 7][detail];
  const wide = [0.02, 0.032, 0.09][detail];
  for (let i = 0; i < count; i++) {
    const a = i * GOLDEN_ANGLE;
    const reach = 0.3 * Math.sqrt((i + 0.5) / count) * between(r, 0.85, 1.15);
    const top = 0.14 - reach * 0.32 + between(r, -0.02, 0.03);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    place(cos * reach * 0.35, -0.12, sin * reach * 0.35);
    const root = b.vertex(p, info(0.45));
    place(cos * reach - sin * wide, top, sin * reach + cos * wide);
    const left = b.vertex(p, info(1.1));
    place(cos * reach * 1.12, top + 0.03, sin * reach * 1.12);
    const tip = b.vertex(p, info(0.8));
    place(cos * reach + sin * wide, top, sin * reach - cos * wide);
    const right = b.vertex(p, info(1.1));
    b.quad(root, left, tip, right);
  }
}

export interface Leaf {
  base: Vector3;
  /** Direction the leaf stalk points. */
  direction: Vector3;
  /** Length of one leaflet in metres. */
  size: number;
  /** 0 is mature and dark green, 1 is new bronze growth. */
  young: number;
  ao: number;
  flex: number;
  seed: number;
}

/** The leaf atlas is a grid of 4 by 3: single leaflets in the top two rows, whole sprigs below. */
function atlas(cell: number, u: number, v: number): { u: number; v: number } {
  return { u: ((cell % 4) + u) / 4, v: 1 - (Math.floor(cell / 4) + 1 - v) / 3 };
}

/** A rose leaf: five leaflets, two pairs and one at the tip. */
export function addLeaf(b: PlantBuilder, leaf: Leaf, detail: Detail): void {
  const r = random(leaf.seed);
  const along = leaf.direction.clone().normalize();
  const side = new Vector3().crossVectors(along, UP);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize();
  const up = new Vector3().crossVectors(side, along).normalize();
  const shade = between(r, 0.3, 0.66);
  const color: [number, number, number] = [
    shade * mix(0.85, 2.1, leaf.young),
    shade * mix(1, 0.72, leaf.young),
    shade * mix(0.95, 1.1, leaf.young),
  ];
  const info = (cell: number, u: number, v: number): VertexInfo => ({
    color,
    ao: leaf.ao,
    flex: leaf.flex,
    thin: 0.8,
    surface: Surface.leaf,
    ...atlas(cell, u, v),
  });

  /** One card from the atlas, folded along the midrib and drooping at the tip. */
  const card = (origin: Vector3, dir: Vector3, length: number, cell: number, across: number, rows: number) => {
    const right = new Vector3().crossVectors(dir, up).normalize();
    const fold = between(r, 0.08, 0.26);
    const droop = between(r, 0.04, 0.32);
    const twist = between(r, -0.12, 0.12);
    const grid: number[][] = [];
    for (let j = 0; j <= rows; j++) {
      const row: number[] = [];
      const v = j / rows;
      for (let i = 0; i <= across; i++) {
        const u = i / across;
        const w = u - 0.5;
        const lift = Math.abs(w) * fold * 2 - v * v * droop + w * twist * v;
        const at = origin
          .clone()
          .addScaledVector(dir, (v - 0.035) * length)
          .addScaledVector(right, w * length)
          .addScaledVector(up, lift * length);
        row.push(b.vertex(at, info(cell, u, v)));
      }
      grid.push(row);
    }
    b.sheet(grid);
  };

  const s = leaf.size;
  if (detail >= 2) {
    const cell = 8 + Math.floor(r() * 4);
    card(leaf.base, along, s * 3.1, cell, detail === 2 ? 2 : 1, 1);
    return;
  }
  const pick = () => (r() < 0.04 ? 6 + Math.floor(r() * 2) : Math.floor(r() * 6));
  const across = 2;
  const rows = detail === 0 ? 3 : 2;
  const tip = leaf.base.clone().addScaledVector(along, 1.95 * s);
  const stalk = (at: Vector3, w: number, v: number) =>
    b.vertex(at.clone().addScaledVector(side, w * 0.0016), {
      ...info(0, 0.5, v),
      color: [0.11, 0.13, 0.05],
      surface: Surface.plain,
    });
  b.quad(stalk(leaf.base, -1, 0), stalk(leaf.base, 1, 0), stalk(tip, 0.6, 1), stalk(tip, -0.6, 1));
  for (const [offset, scale] of [[0.75, 0.8], [1.5, 0.95]] as const) {
    const joint = leaf.base.clone().addScaledVector(along, offset * s);
    for (const sign of [-1, 1]) {
      const dir = along.clone().multiplyScalar(0.55).addScaledVector(side, sign * 0.85);
      dir.addScaledVector(up, between(r, -0.2, 0.14)).normalize();
      card(joint, dir, (s * scale) / 0.92, pick(), across, rows);
    }
  }
  card(tip, along, (s * 1.12) / 0.92, pick(), across, rows);
}

export type Curve = [Vector3, Vector3, Vector3];

export function pointOn([a, m, c]: Curve, t: number, out = new Vector3()): Vector3 {
  const k = 1 - t;
  return out
    .copy(a)
    .multiplyScalar(k * k)
    .addScaledVector(m, 2 * k * t)
    .addScaledVector(c, t * t);
}

export function tangentOn([a, m, c]: Curve, t: number): Vector3 {
  return m.clone().sub(a).multiplyScalar(1 - t).addScaledVector(c.clone().sub(m), t).normalize();
}

export interface Tube {
  curve: Curve;
  radius: [number, number];
  color: [number, number, number];
  ao: [number, number];
  flex: [number, number];
  surface?: number;
}

export function addTube(b: PlantBuilder, tube: Tube, sides: number, segments: number): void {
  const p = new Vector3();
  const rings: number[][] = [];
  const length = tube.curve[0].distanceTo(tube.curve[2]);
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = pointOn(tube.curve, t);
    const along = tangentOn(tube.curve, t);
    const side = new Vector3(along.z, 0.001, -along.x + 0.001).normalize();
    const other = new Vector3().crossVectors(along, side).normalize();
    const radius = mix(tube.radius[0], tube.radius[1], t);
    const ring: number[] = [];
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      p.copy(center)
        .addScaledVector(side, Math.cos(a) * radius)
        .addScaledVector(other, Math.sin(a) * radius);
      ring.push(
        b.vertex(p, {
          color: tube.color,
          ao: mix(tube.ao[0], tube.ao[1], t),
          flex: mix(tube.flex[0], tube.flex[1], t * t),
          thin: 0,
          surface: tube.surface ?? Surface.plain,
          u: j / sides,
          v: (t * length) / 0.35,
        }),
      );
    }
    rings.push(ring);
  }
  b.sheet(rings);
}

/** A thorn: a small flat hook on the side of a cane. */
export function addThorn(b: PlantBuilder, at: Vector3, out: Vector3, along: Vector3, ao: number, flex: number): void {
  const info = (light: number): VertexInfo => ({
    color: [0.24 * light, 0.075 * light, 0.045 * light],
    ao,
    flex,
    thin: 0.2,
    surface: Surface.plain,
  });
  const low = b.vertex(at.clone().addScaledVector(along, -0.004), info(0.7));
  const high = b.vertex(at.clone().addScaledVector(along, 0.005), info(0.7));
  const tip = b.vertex(at.clone().addScaledVector(out, 0.011).addScaledVector(along, -0.003), info(1.5));
  b.triangle(low, tip, high);
}
