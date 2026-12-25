/** A clump of tulips: straight stems, broad blue-green leaves and egg-shaped cups. */
import { BufferGeometry, Vector3 } from 'three';
import { PlantBuilder, Surface } from './builder';
import { between, random } from './random';
import { addTube, type Curve, type Detail } from './rose';

const GOLDEN_ANGLE = 2.399963;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function buildTulips(variant: number, detail: Detail): BufferGeometry {
  const b = new PlantBuilder();
  const r = random(3301 + variant * 91);
  const p = new Vector3();
  const lightAt = (y: number) => 0.3 + 0.7 * Math.min(1, Math.max(0, y / 0.42));

  const cup = (at: Vector3, lean: Vector3, size: number, open: number, tone: number) => {
    const us = [6, 4, 2, 2][detail];
    const vs = [7, 5, 3, 2][detail];
    const count = detail === 3 ? 4 : 6;
    const spin = r() * 6.28;
    const hue = r();
    for (let i = 0; i < count; i++) {
      const inner = i % 2 === 1;
      const angle = spin + (i / count) * Math.PI * 2;
      const rows: number[][] = [];
      for (let ui = 0; ui <= us; ui++) {
        const row: number[] = [];
        for (let vi = 0; vi <= vs; vi++) {
          const u = (ui / us) * 2 - 1;
          const v = vi / vs;
          // Swells low down, draws in towards the lip, and ends in a point.
          const belly = Math.sin(Math.min(1, v * 1.5) * Math.PI * 0.5) * (1 - 0.34 * v * v * (1 - open));
          const radial = (inner ? 0.43 : 0.5) * belly + open * 0.2 * v * v * v;
          const width = (count === 4 ? 1.05 : 0.74) * Math.pow(Math.sin(Math.PI * Math.min(0.985, 0.13 + v * 0.86)), 0.55);
          const a = angle + u * width;
          const y = v * 1.42 - Math.abs(u) * 0.1 * v;
          p.set(Math.cos(a) * radial, y, Math.sin(a) * radial).multiplyScalar(size);
          p.addScaledVector(lean, p.y).add(at);
          const light = mix(0.5, 1, Math.pow(v, 0.8)) * tone * (inner ? 0.86 : 1);
          row.push(
            b.vertex(p, {
              color: [light, 0, hue],
              ao: mix(0.6, 1, v),
              flex: at.y + 0.2,
              thin: 0.9,
              surface: Surface.petal,
              u: ui / us,
              v: mix(0.12, 1, v),
            }),
          );
        }
        rows.push(row);
      }
      b.sheet(rows);
    }
  };

  const blade = (root: Vector3, angle: number, length: number, width: number) => {
    const steps = [6, 4, 2, 1][detail];
    const out = new Vector3(Math.cos(angle), 0, Math.sin(angle));
    const side = new Vector3(-out.z, 0, out.x);
    const shade = between(r, 0.75, 1.15);
    const rows: number[][] = [];
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      const w = width * Math.pow(Math.sin(Math.PI * Math.min(0.99, 0.16 + t * 0.84)), 0.7);
      const row = [-1, 0, 1].map((s) => {
        p.copy(root)
          .addScaledVector(out, length * (0.18 * t + 0.42 * t * t))
          .addScaledVector(side, s * w);
        p.y += length * (0.98 * t - 0.36 * t * t) + Math.abs(s) * w * 0.55;
        return b.vertex(p, {
          color: [0.05 * shade, 0.125 * shade, 0.06 * shade],
          ao: lightAt(p.y),
          flex: p.y * 0.8,
          thin: 0.55,
          surface: Surface.plain,
        });
      });
      rows.push(row);
    }
    b.sheet(rows);
  };

  const flowers = [32, 30, 25, 18][detail];
  for (let i = 0; i < 32; i++) {
    const a = i * GOLDEN_ANGLE + between(r, -0.3, 0.3);
    const reach = 0.5 * Math.sqrt((((i * 13) % 32) + 0.4) / 32);
    const root = new Vector3(Math.cos(a) * reach, -0.03, Math.sin(a) * reach);
    const height = between(r, 0.36, 0.54);
    const lean = new Vector3(between(r, -0.1, 0.1) + Math.cos(a) * 0.08, 0, between(r, -0.1, 0.1) + Math.sin(a) * 0.08);
    const tip = root.clone().addScaledVector(lean, height).setY(height);
    const middle = root.clone().lerp(tip, 0.5).add(new Vector3(between(r, -0.02, 0.02), 0, between(r, -0.02, 0.02)));
    const curve: Curve = [root, middle, tip];
    const size = between(r, 0.056, 0.07) * [1, 1, 1.05, 1.2][detail];
    const open = r() < 0.2 ? between(r, 0.7, 1) : between(r, 0, 0.4);
    const tone = between(r, 0.9, 1.04);
    const leaves = [between(r, 0, 6.28), between(r, 0, 6.28), between(r, 0.24, 0.38), between(r, 0.024, 0.036)];
    if (i >= flowers) continue;
    addTube(
      b,
      { curve, radius: [0.0042, 0.0034], color: [0.085, 0.15, 0.05], ao: [0.35, 0.95], flex: [0, height] },
      [6, 5, 3, 3][detail],
      [4, 3, 1, 1][detail],
    );
    cup(tip, lean, size, open, tone);
    blade(root, leaves[0], leaves[2], leaves[3]);
    if (detail < 3) blade(root, leaves[1], leaves[2] * 0.8, leaves[3] * 0.9);
  }
  return b.build();
}
