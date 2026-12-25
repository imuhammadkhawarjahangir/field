/** A cushion of lavender: grey-green leaves below, a dome of violet spikes above. */
import { BufferGeometry, Vector3 } from 'three';
import { PlantBuilder, Surface } from './builder';
import { between, random } from './random';
import type { Detail } from './rose';

const GOLDEN_ANGLE = 2.399963;

export function buildLavender(variant: number, detail: Detail): BufferGeometry {
  const b = new PlantBuilder();
  const r = random(7207 + variant * 53);
  const p = new Vector3();
  const UP = new Vector3(0, 1, 0);

  /** A strip that keeps its width towards every side by crossing two flat ones. */
  const ribbon = (from: Vector3, to: Vector3, w0: number, w1: number, color: [number, number, number], ao: [number, number]) => {
    const along = to.clone().sub(from).normalize();
    const side = new Vector3().crossVectors(along, UP).normalize();
    const other = new Vector3().crossVectors(along, side);
    for (const s of detail < 2 ? [side, other] : [side]) {
      const at = (o: Vector3, w: number, k: number) => {
        p.copy(o).addScaledVector(s, w);
        return b.vertex(p, { color, ao: ao[k], flex: Math.max(0, p.y), thin: 0.45, surface: Surface.plain });
      };
      b.quad(at(from, -w0, 0), at(from, w0, 0), at(to, w1, 1), at(to, -w1, 1));
    }
  };

  /** One little flower on the spike: a pair of lips that stand away from the stem. */
  const floret = (at: Vector3, out: Vector3, along: Vector3, size: number, light: number, ao: number, hue: number) => {
    const side = new Vector3().crossVectors(along, out).normalize();
    const point = (o: number, s: number, a: number, k: number) => {
      p.copy(at).addScaledVector(out, o * size).addScaledVector(side, s * size).addScaledVector(along, a * size);
      return b.vertex(p, { color: [light * k, 0, hue], ao, flex: at.y, thin: 0.6, surface: Surface.petal, u: 0.5 + s * 0.4, v: 0.7 });
    };
    b.quad(point(0.1, 0, -0.5, 0.6), point(0.75, 0.5, 0.05, 1), point(1, 0, 0.6, 1.1), point(0.75, -0.5, 0.05, 1));
  };

  const stems = [72, 58, 40, 24][detail];
  const grow = [1, 1.05, 1.2, 1.55][detail];
  for (let i = 0; i < stems; i++) {
    const a = i * GOLDEN_ANGLE;
    const k = Math.sqrt((i + 0.5) / stems);
    const tilt = k * between(r, 0.62, 0.85);
    const length = between(r, 0.4, 0.52) * (1 - 0.18 * k);
    const direction = new Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt));
    const root = new Vector3(Math.cos(a) * 0.09 * k, 0, Math.sin(a) * 0.09 * k);
    const spike = length * between(r, 0.2, 0.28);
    const neck = root.clone().addScaledVector(direction, length - spike);
    const tip = root.clone().addScaledVector(direction, length);
    ribbon(root, neck, 0.0016 * grow, 0.0012 * grow, [0.11, 0.15, 0.08], [0.35, 0.9]);

    const hue = r();
    const side = new Vector3().crossVectors(direction, UP).normalize();
    if (side.lengthSq() < 0.1) side.set(1, 0, 0);
    const other = new Vector3().crossVectors(direction, side);
    if (detail < 2) {
      const whorls = detail === 0 ? 8 : 6;
      const each = detail === 0 ? 6 : 5;
      for (let w = 0; w < whorls; w++) {
        const t = w / (whorls - 1);
        const at = neck.clone().lerp(tip, t);
        const size = 0.0125 * (1 - 0.45 * t) * (detail === 0 ? 1 : 1.2);
        for (let j = 0; j < each; j++) {
          const f = (j / each) * Math.PI * 2 + w * 0.9;
          const out = side.clone().multiplyScalar(Math.cos(f)).addScaledVector(other, Math.sin(f));
          floret(at, out, direction, size, between(r, 0.62, 1), 0.65 + 0.35 * t, hue);
        }
      }
    } else {
      // From farther away the whole spike is one pointed strip, crossed with another.
      for (const s of detail === 2 ? [side, other] : [side]) {
        const at = (o: Vector3, w: number, light: number, ao: number) => {
          p.copy(o).addScaledVector(s, w);
          return b.vertex(p, { color: [light, 0, hue], ao, flex: p.y, thin: 0.6, surface: Surface.petal, u: 0.5, v: 0.7 });
        };
        const w = 0.0105 * grow;
        const belly = neck.clone().lerp(tip, 0.35);
        const low = at(neck, 0, 0.55, 0.7);
        const left = at(belly, -w, 0.9, 0.85);
        const right = at(belly, w, 0.9, 0.85);
        const top = at(tip, 0, 1, 1);
        b.quad(low, right, top, left);
      }
    }
  }

  const leaves = [150, 110, 60, 30][detail];
  for (let i = 0; i < leaves; i++) {
    const a = r() * Math.PI * 2;
    const tilt = between(r, 0.2, 1.35);
    const length = between(r, 0.12, 0.24);
    const root = new Vector3(Math.cos(a) * 0.07 * r(), 0.01, Math.sin(a) * 0.07 * r());
    const tip = root
      .clone()
      .add(new Vector3(Math.cos(a) * Math.sin(tilt), Math.cos(tilt), Math.sin(a) * Math.sin(tilt)).multiplyScalar(length));
    const shade = between(r, 0.8, 1.25);
    ribbon(root, tip, 0.0035 * grow, 0.001, [0.115 * shade, 0.15 * shade, 0.095 * shade], [0.3, 0.75]);
  }
  return b.build();
}
