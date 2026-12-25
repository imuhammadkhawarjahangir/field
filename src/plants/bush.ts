import { BufferGeometry, Vector3 } from 'three';
import { PlantBuilder } from './builder';
import { between, random } from './random';
import { addBloom, addLeaf, addTube, pointOn, tangentOn, type Curve, type Detail } from './rose';

export const BUSH_VARIANTS = 4;

const CANE: [number, number, number] = [0.06, 0.085, 0.03];

/** One rose bush, about a metre tall. A variant keeps its shape at every detail. */
export function buildBush(variant: number, detail: Detail): BufferGeometry {
  const b = new PlantBuilder();
  const r = random(9001 + variant * 77);
  const canes = 9;
  const sides = detail === 0 ? 5 : 3;
  const segments = [5, 2, 1][detail];
  const lightAt = (y: number) => 0.22 + 0.78 * Math.pow(Math.min(1, Math.max(0, y / 0.95)), 1.4);

  const stem = (curve: Curve, thick: number, leaves: number, bloomSize: number, open: number) => {
    const [root, , tip] = curve;
    addTube(
      b,
      {
        curve,
        radius: [thick, thick * 0.55],
        color: CANE,
        ao: [lightAt(root.y), lightAt(tip.y)],
        flex: [root.y, tip.y],
      },
      sides,
      segments,
    );
    for (let i = 0; i < leaves; i++) {
      // Farther models drop some leaves and enlarge the rest to cover the same area.
      const skip = (detail === 1 && i % 3 === 2) || (detail === 2 && i % 2 === 1);
      const t = 0.22 + (0.74 * (i + r() * 0.7)) / leaves;
      const base = pointOn(curve, t);
      const a = r() * Math.PI * 2;
      const outward = new Vector3(base.x, 0, base.z).normalize().multiplyScalar(0.5);
      const direction = new Vector3(Math.cos(a), between(r, -0.15, 0.55), Math.sin(a)).add(outward);
      const leaf = {
        base,
        direction,
        size: between(r, 0.056, 0.084) * [1, 1.2, 1.25][detail],
        young: Math.max(0, t - 0.7) * 3 * r(),
        ao: lightAt(base.y),
        flex: base.y,
        seed: Math.floor(r() * 1e9),
      };
      if (!skip) addLeaf(b, leaf, detail);
    }
    const axis = tangentOn(curve, 1);
    axis.add(new Vector3(between(r, -0.35, 0.35), 0.35, between(r, -0.35, 0.35))).normalize();
    addBloom(
      b,
      {
        center: tip.clone().addScaledVector(axis, bloomSize * 0.22),
        axis,
        radius: bloomSize,
        open,
        ao: 0.35 + 0.65 * lightAt(tip.y),
        flex: tip.y,
        seed: Math.floor(r() * 1e9),
      },
      detail,
    );
  };

  for (let i = 0; i < canes; i++) {
    const a = (i / canes) * Math.PI * 2 + between(r, -0.3, 0.3);
    const inner = i % 3 === 0;
    const reach = inner ? between(r, 0.04, 0.18) : between(r, 0.28, 0.5);
    const height = inner ? between(r, 0.88, 1.08) : between(r, 0.58, 0.9);
    const root = new Vector3(Math.cos(a) * 0.05, -0.04, Math.sin(a) * 0.05);
    const tip = new Vector3(Math.cos(a) * reach, height, Math.sin(a) * reach);
    const middle = new Vector3(Math.cos(a) * reach * 0.75, height * 0.55, Math.sin(a) * reach * 0.75);
    const curve: Curve = [root, middle, tip];
    stem(curve, 0.0085, 9, between(r, 0.068, 0.092), between(r, 0.7, 1));

    // A side shoot carries a second flower or a bud.
    const from = pointOn(curve, between(r, 0.5, 0.68));
    const sa = a + between(r, 0.7, 1.7) * (r() < 0.5 ? -1 : 1);
    const length = between(r, 0.18, 0.3);
    const end = from
      .clone()
      .add(new Vector3(Math.cos(sa) * length * 0.75, length, Math.sin(sa) * length * 0.75));
    const bend = from.clone().lerp(end, 0.5).add(new Vector3(0, -0.03, 0));
    const isBud = i % 4 === 1;
    stem(
      [from, bend, end],
      0.0055,
      4,
      isBud ? 0.042 : between(r, 0.058, 0.082),
      isBud ? 0.12 : between(r, 0.6, 1),
    );
  }
  return b.build();
}
