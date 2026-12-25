/** The parts of a rose: bloom, leaf and cane. */
import { Quaternion, Vector3 } from 'three';
import type { PlantBuilder } from './builder';
import { between, random } from './random';

/** 0 is the close-up model, 1 is for a few metres away, 2 for farther off and for casting shadows. */
export type Detail = 0 | 1 | 2;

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
  ao: number;
  flex: number;
  seed: number;
}

/**
 * Petals sit on a golden-angle spiral, as they do on a real rose. Inner petals
 * are tall, narrow and wrapped around the heart; outer ones lie open with the
 * rim rolled back.
 */
export function addBloom(b: PlantBuilder, bloom: Bloom, detail: Detail): void {
  const r = random(bloom.seed);
  const turn = new Quaternion().setFromUnitVectors(UP, bloom.axis);
  const bud = bloom.open < 0.3;
  const petals = bud ? [7, 4, 3][detail] : [22, 9, 5][detail];
  const us = [5, 3, 2][detail];
  const vs = [4, 2, 1][detail];
  const p = new Vector3();
  const spin = r() * Math.PI * 2;

  for (let i = 0; i < petals; i++) {
    const t = i / (petals - 1);
    const angle = spin + i * GOLDEN_ANGLE + between(r, -0.14, 0.14);
    const spread = mix(0.34, 1, bloom.open);
    const rim = mix(0.1, 0.96, Math.pow(t, 0.82)) * spread * between(r, 0.94, 1.05);
    const height = mix(1.02, mix(1.05, 0.66, bloom.open), smooth(t)) * between(r, 0.95, 1.05);
    const halfAngle = mix(1.75, detail === 0 ? 0.7 : 0.85, Math.pow(t, 0.55));
    const curl = smooth(clamp01((t - 0.3) / 0.7)) * bloom.open;
    const closing = 0.42 * (1 - t);
    const wave = r() * 6.28;
    const tone = between(r, 0.93, 1.04);
    const rows: number[][] = [];

    for (let vi = 0; vi <= vs; vi++) {
      const row: number[] = [];
      for (let ui = 0; ui <= us; ui++) {
        const u = (ui / us) * 2 - 1;
        const au = Math.abs(u);
        // Shorten the sides so the free edge is a rounded lobe with a slight point.
        const v = (vi / vs) * (1 - 0.34 * Math.pow(au, 2.8) + 0.03 * (1 - au) * t);
        const quarter = v * Math.PI * 0.5;
        let radial = mix(0.05, rim, Math.pow(Math.sin(Math.min(quarter, Math.PI / 2)), 0.9));
        let y = height * (1 - Math.cos(quarter));
        radial *= 1 - closing * v * v;
        // One edge tucks under its neighbour, which gives the spiral seen from above.
        radial += u * 0.045 * v * mix(0.8, 1.2, t);
        const roll = clamp01((v - 0.62) / 0.38);
        radial += curl * roll * roll * 0.16;
        y -= curl * roll * roll * 0.24;
        y += Math.sin(u * 4.2 + wave) * 0.022 * v * t;
        const width = halfAngle * (0.45 + 0.55 * Math.sin(Math.min(1, v * 1.3) * Math.PI * 0.5));
        const a = angle + u * width;
        p.set(Math.cos(a) * radial, y - 0.2, Math.sin(a) * radial)
          .multiplyScalar(bloom.radius)
          .applyQuaternion(turn)
          .add(bloom.center);
        // Light fades quickly between the petals and is brightest on the rims.
        const depth = mix(0.22, 1, Math.pow(v, 1.5));
        const light = depth * mix(0.82, 1, t) * tone * (1 + 0.1 * roll);
        row.push(
          b.vertex(p, {
            color: [light, light, light],
            petal: 1,
            ao: bloom.ao * mix(0.35, 1, v) * mix(0.8, 1, t),
            flex: bloom.flex,
            thin: mix(0.35, 0.95, t) * v,
          }),
        );
      }
      rows.push(row);
    }
    for (let vi = 0; vi < vs; vi++) {
      for (let ui = 0; ui < us; ui++) {
        b.quad(rows[vi][ui], rows[vi + 1][ui], rows[vi + 1][ui + 1], rows[vi][ui + 1]);
      }
    }
  }

  // Green sepals cup the base, and show most on a bud.
  if (detail === 0 || (detail === 1 && bud)) {
    const length = bud ? 0.75 : 0.62;
    const out = bud ? 0.4 : 0.8;
    for (let i = 0; i < 5; i++) {
      const a = spin + (i / 5) * Math.PI * 2;
      const at = (radial: number, y: number, da: number) =>
        p.set(Math.cos(a + da) * radial, y, Math.sin(a + da) * radial)
          .multiplyScalar(bloom.radius)
          .applyQuaternion(turn)
          .add(bloom.center);
      const info = { color: SEPAL, petal: 0, ao: bloom.ao * 0.8, flex: bloom.flex, thin: 0.3 };
      const root = b.vertex(at(0.03, -0.34, 0), info);
      const left = b.vertex(at(out * 0.55, -0.18, -0.5), info);
      const right = b.vertex(at(out * 0.55, -0.18, 0.5), info);
      const tip = b.vertex(at(out, bud ? length * 0.6 : -0.22, 0), info);
      b.quad(root, left, tip, right);
    }
  }
}

const SEPAL: [number, number, number] = [0.07, 0.13, 0.035];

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

const MATURE: [number, number, number] = [0.036, 0.085, 0.022];
const FRESH: [number, number, number] = [0.085, 0.15, 0.03];
const BRONZE: [number, number, number] = [0.17, 0.07, 0.035];

/** A rose leaf: five leaflets, two pairs and one at the tip. */
export function addLeaf(b: PlantBuilder, leaf: Leaf, detail: Detail): void {
  const r = random(leaf.seed);
  const along = leaf.direction.clone().normalize();
  const side = new Vector3().crossVectors(along, UP);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize();
  const up = new Vector3().crossVectors(side, along).normalize();
  const shade = r();
  const color = [0, 1, 2].map((i) =>
    mix(mix(MATURE[i], FRESH[i], shade * 0.8), BRONZE[i], leaf.young * 0.6),
  ) as [number, number, number];

  const leaflet = (origin: Vector3, dir: Vector3, size: number) => {
    const across = new Vector3().crossVectors(dir, up).normalize();
    const fold = between(r, 0.1, 0.24);
    const droop = between(r, 0.05, 0.3);
    const at = (l: number, w: number) =>
      origin
        .clone()
        .addScaledVector(dir, l * size)
        .addScaledVector(across, w * size)
        .addScaledVector(up, (Math.abs(w) * fold * 2 - l * l * droop) * size);
    const info = (light: number) => ({
      color: color.map((c) => c * light) as [number, number, number],
      petal: 0,
      ao: leaf.ao,
      flex: leaf.flex,
      thin: 0.75,
    });
    const root = b.vertex(at(0, 0), info(0.8));
    const tip = b.vertex(at(1, 0), info(1.1));
    if (detail !== 0) {
      const left = b.vertex(at(0.45, -0.34), info(1));
      const right = b.vertex(at(0.45, 0.34), info(1));
      b.triangle(root, tip, left);
      b.triangle(root, right, tip);
      return;
    }
    const rib = b.vertex(at(0.5, 0), info(0.82));
    const l1 = b.vertex(at(0.28, -0.31), info(1));
    const l2 = b.vertex(at(0.66, -0.27), info(1.08));
    const r1 = b.vertex(at(0.28, 0.31), info(1));
    const r2 = b.vertex(at(0.66, 0.27), info(1.08));
    b.triangle(root, rib, l1);
    b.triangle(l1, rib, l2);
    b.triangle(l2, rib, tip);
    b.triangle(root, r1, rib);
    b.triangle(r1, r2, rib);
    b.triangle(r2, tip, rib);
  };

  if (detail === 2) {
    leaflet(leaf.base, along, leaf.size * 2.6);
    return;
  }
  const s = leaf.size;
  for (const [offset, scale] of [[0.75, 0.8], [1.55, 0.95]] as const) {
    const joint = leaf.base.clone().addScaledVector(along, offset * s);
    for (const sign of [-1, 1]) {
      const dir = along.clone().multiplyScalar(0.55).addScaledVector(side, sign * 0.85);
      dir.addScaledVector(up, between(r, -0.18, 0.12)).normalize();
      leaflet(joint, dir, s * scale);
    }
  }
  leaflet(leaf.base.clone().addScaledVector(along, 1.95 * s), along, s * 1.1);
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
}

export function addTube(b: PlantBuilder, tube: Tube, sides: number, segments: number): void {
  const rings: number[][] = [];
  const p = new Vector3();
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = pointOn(tube.curve, t);
    const along = tangentOn(tube.curve, t);
    const side = new Vector3(along.z, 0.001, -along.x + 0.001).normalize();
    const other = new Vector3().crossVectors(along, side).normalize();
    const radius = mix(tube.radius[0], tube.radius[1], t);
    const ring: number[] = [];
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      p.copy(center)
        .addScaledVector(side, Math.cos(a) * radius)
        .addScaledVector(other, Math.sin(a) * radius);
      ring.push(
        b.vertex(p, {
          color: tube.color,
          petal: 0,
          ao: mix(tube.ao[0], tube.ao[1], t),
          flex: mix(tube.flex[0], tube.flex[1], t * t),
          thin: 0,
        }),
      );
    }
    rings.push(ring);
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const k = (j + 1) % sides;
      b.quad(rings[i][j], rings[i][k], rings[i + 1][k], rings[i + 1][j]);
    }
  }
}
