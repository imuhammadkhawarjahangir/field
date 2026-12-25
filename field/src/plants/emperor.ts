/** The Emperor: a classic long-stemmed red rose with a high, spiralled heart. */
import { Quaternion, Vector3 } from 'three';
import { Surface, type PlantBuilder } from './builder';
import { between, random } from './random';
import type { Detail } from './rose';

const UP = new Vector3(0, 1, 0);
const GOLDEN_ANGLE = 2.399963;
const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export interface EmperorBloom {
  center: Vector3;
  /** Direction the flower faces. */
  axis: Vector3;
  /** Half the width of the open flower, in metres. */
  radius: number;
  /** 0 is a bud showing colour, 1 fully open. */
  open: number;
  ao: number;
  flex: number;
  seed: number;
}

const PETALS = [36, 28, 14, 7];
const ACROSS = [8, 6, 4, 2];
const ALONG = [8, 6, 3, 2];

/**
 * The heart is a tall cone of petals wound tightly round each other. Going
 * outwards they stand lower, open wider, and roll back along both sides of the
 * rim, which leaves each one with the soft point this kind of rose is known for.
 */
export function addEmperorBloom(b: PlantBuilder, bloom: EmperorBloom, detail: Detail): void {
  const r = random(bloom.seed);
  const turn = new Quaternion().setFromUnitVectors(UP, bloom.axis);
  const bud = bloom.open < 0.3;
  const petals = bud ? [12, 9, 6, 4][detail] : PETALS[detail];
  const us = ACROSS[detail];
  const vs = ALONG[detail];
  const spin = r() * Math.PI * 2;
  const hue = r();
  const p = new Vector3();
  const place = (x: number, y: number, z: number) =>
    p.set(x, y, z).multiplyScalar(bloom.radius).applyQuaternion(turn).add(bloom.center);

  for (let i = 0; i < petals; i++) {
    const step = i / (petals - 1);
    const t = bud ? step * 0.42 : step;
    const angle = spin + i * GOLDEN_ANGLE + between(r, -0.12, 0.12);
    const spread = bud ? 0.72 : mix(0.8, 1, bloom.open);
    const belly = mix(0.1, 0.74, Math.pow(t, 0.74)) * spread * between(r, 0.95, 1.05);
    const top = mix(0.84, 0.46, smooth(t)) * between(r, 0.95, 1.05) + (bud ? 0.18 : 0);
    const halfAngle = mix(2.5, [0.8, 0.8, 0.86, 0.95][detail], Math.pow(t, 0.5));
    const roll = smooth(clamp01((t - 0.12) / 0.7)) * bloom.open * between(r, 0.8, 1.2);
    const wrap = 0.62 * Math.pow(1 - t, 1.3);
    const wave = r() * 6.28;
    const tone = between(r, 0.9, 1.05);
    const rows: number[][] = [];
    for (let ui = 0; ui <= us; ui++) {
      const row: number[] = [];
      for (let vi = 0; vi <= vs; vi++) {
        const u = (ui / us) * 2 - 1;
        const au = Math.abs(u);
        const along = vi / vs;
        // Rounded shoulders rising to a point in the middle.
        const v = along * (1 - 0.26 * Math.pow(au, 1.9) + 0.09 * t * Math.pow(1 - au, 1.6));
        const quarter = Math.min(v, 1) * Math.PI * 0.5;
        let radial = 0.07 + (belly - 0.07) * Math.pow(Math.sin(quarter), 0.72);
        let y = -0.52 + (top + 0.52) * Math.pow(v, 1.12);
        // Inner petals lean in and close over the heart.
        radial *= 1 - wrap * v * v;
        // One edge of each petal slips under the next, which draws the spiral.
        radial += u * 0.055 * v * mix(1.1, 0.9, t);
        // The rim bends out and then under, following an arc, and the sides go
        // furthest. The middle is left standing as the petal's point.
        const rim = clamp01((v - 0.5) / 0.5);
        const bend = roll * rim * (1.15 + 1.25 * Math.pow(au, 1.4));
        radial += 0.31 * Math.sin(bend) * rim + 0.05 * roll * rim;
        y -= 0.42 * (1 - Math.cos(bend)) * rim + 0.1 * roll * rim * au;
        y += Math.sin(u * 3.7 + wave) * 0.016 * v * t;
        const width = halfAngle * (0.42 + 0.58 * Math.sin(Math.min(1, v * 1.35) * Math.PI * 0.5));
        const a = angle + u * width;
        place(Math.cos(a) * radial, y, Math.sin(a) * radial);
        // Velvet: almost black between the petals, rich on the open faces.
        const depth = mix(0.24, 1, Math.pow(v, 1.6));
        row.push(
          b.vertex(p, {
            color: [depth * mix(0.8, 1, t) * tone, 0, hue],
            ao: bloom.ao * mix(0.3, 1, Math.pow(v, 1.2)) * mix(0.82, 1, t),
            flex: bloom.flex,
            thin: mix(0.3, 0.8, t) * mix(0.3, 1, v),
            surface: Surface.petal,
            u: ui / us,
            // Starts above the pale base that the other roses show.
            v: mix(0.3, 1, along),
          }),
        );
      }
      rows.push(row);
    }
    b.sheet(rows);
  }

  if (detail === 3) return;
  // Long pointed sepals fold back from an open flower and clasp a bud.
  for (let i = 0; i < 5; i++) {
    const a = spin + (i / 5) * Math.PI * 2;
    const point = (radial: number, y: number, da: number, light: number) => {
      place(Math.cos(a + da) * radial, y, Math.sin(a + da) * radial);
      return b.vertex(p, {
        color: [0.07 * light, 0.125 * light, 0.035 * light],
        ao: bloom.ao * 0.8,
        flex: bloom.flex,
        thin: 0.3,
        surface: Surface.plain,
      });
    };
    const out = bud ? 0.42 : 0.62;
    const root = point(0.05, -0.64, 0, 0.8);
    const left = point(out * 0.55, -0.52, -0.42, 1);
    const right = point(out * 0.55, -0.52, 0.42, 1);
    const tip = point(out, bud ? 0.2 : -0.72, 0, 1.2);
    b.quad(root, left, tip, right);
  }
}
