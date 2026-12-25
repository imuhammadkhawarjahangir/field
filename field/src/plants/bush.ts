import { BufferGeometry, Vector3 } from 'three';
import { PlantBuilder } from './builder';
import { addEmperorBloom } from './emperor';
import { between, random } from './random';
import type { Kind } from '../world/terrain';
import { buildLavender } from './lavender';
import { addBloom, addLeaf, addThorn, addTube, pointOn, tangentOn, type Curve, type Detail } from './rose';
import { buildTulips } from './tulip';

/** One plant of any kind. A variant keeps its shape at every detail. */
export function buildPlant(kind: Kind, variant: number, detail: Detail): BufferGeometry {
  if (kind === 'tulip') return buildTulips(variant, detail);
  if (kind === 'lavender') return buildLavender(variant, detail);
  return buildBush(kind, variant, detail);
}

/**
 * One rose bush, about a metre tall. Garden roses are bushy with clusters of
 * cupped flowers. Emperors carry one large bloom on each tall stem.
 */
function buildBush(kind: Kind, variant: number, detail: Detail): BufferGeometry {
  const emperor = kind === 'emperor';
  const b = new PlantBuilder();
  const r = random({ garden: 9001, emperor: 5003, tipped: 1409, tulip: 0, lavender: 0 }[kind] + variant * 77);
  const canes = 9 + (variant % 3);
  const sides = [7, 5, 3, 3][detail];
  const segments = [7, 5, 2, 1][detail];
  const lightAt = (y: number) => 0.2 + 0.8 * Math.pow(Math.min(1, Math.max(0, y / 0.95)), 1.3);

  /** A flower at one of the ages found on any bush in June. */
  const flower = (center: Vector3, axis: Vector3, size: number, budding: boolean) => {
    const stage = r();
    if (emperor) {
      const open = budding ? between(r, 0.1, 0.2) : stage < 0.38 ? between(r, 0.5, 0.72) : between(r, 0.84, 1);
      const ao = 0.45 + 0.55 * lightAt(center.y);
      const seed = Math.floor(r() * 1e9);
      const at = center.clone().addScaledVector(axis, size * 0.56);
      addEmperorBloom(b, { center: at, axis, radius: size, open, ao, flex: center.y, seed }, detail);
      return;
    }
    const blown = !budding && stage > 0.86;
    const open = budding ? between(r, 0.08, 0.16) : blown ? 1 : stage < 0.3 ? between(r, 0.45, 0.65) : between(r, 0.78, 1);
    addBloom(
      b,
      {
        center: center.clone().addScaledVector(axis, size * 0.22),
        axis,
        radius: size * (blown ? 1.08 : 1),
        open,
        blown,
        tipped: kind === 'tipped',
        age: blown ? between(r, 0.4, 1) : Math.max(0, r() - 0.6),
        ao: 0.4 + 0.6 * lightAt(center.y),
        flex: center.y,
        seed: Math.floor(r() * 1e9),
      },
      detail,
    );
  };

  const stem = (curve: Curve, thick: number, leaves: number, bloomSize: number, budding: boolean) => {
    const [root, , tip] = curve;
    const woody = thick > 0.005;
    addTube(
      b,
      {
        curve,
        radius: [thick, thick * 0.5],
        color: woody ? [0.085, 0.095, 0.036] : [0.1, 0.14, 0.042],
        ao: [lightAt(root.y), lightAt(tip.y)],
        flex: [root.y, tip.y],
      },
      sides,
      segments,
    );
    for (let i = 0; i < leaves; i++) {
      // Farther models drop some leaves and enlarge the rest to cover the same area.
      const skip = (detail === 3 && i % 2 === 1) || (detail === 2 && i % 4 === 3);
      const t = 0.14 + (0.8 * (i + r() * 0.7)) / leaves;
      const base = pointOn(curve, t);
      const a = r() * Math.PI * 2;
      const outward = new Vector3(base.x, 0, base.z).normalize().multiplyScalar(0.5);
      const direction = new Vector3(Math.cos(a), between(r, -0.2, 0.6), Math.sin(a)).add(outward);
      const leaf = {
        base,
        direction,
        size: between(r, 0.04, 0.06) * [1, 1, 1.1, 1.3][detail],
        young: Math.max(0, t - 0.72) * 3.4 * r(),
        ao: lightAt(base.y),
        flex: base.y,
        seed: Math.floor(r() * 1e9),
      };
      if (!skip) addLeaf(b, leaf, detail);
    }
    if (detail === 0) {
      for (let i = 0; i < (woody ? 13 : 5); i++) {
        const t = between(r, 0.08, 0.8);
        const a = r() * Math.PI * 2;
        const out = new Vector3(Math.cos(a), 0, Math.sin(a));
        const at = pointOn(curve, t).addScaledVector(out, thick * mixRadius(t));
        addThorn(b, at, out, tangentOn(curve, t), lightAt(at.y), at.y);
      }
    }
    const axis = tangentOn(curve, 1);
    const nod = emperor ? 0.3 : 0.45;
    axis.add(new Vector3(between(r, -nod, nod), 0.25, between(r, -nod, nod))).normalize();
    flower(tip, axis, bloomSize, budding);
  };

  for (let i = 0; i < canes; i++) {
    const a = (i / canes) * Math.PI * 2 + between(r, -0.35, 0.35);
    const inner = i % 3 === 0;
    const reach = inner ? between(r, 0.04, 0.2) : between(r, 0.26, 0.5);
    const height = (inner ? between(r, 0.82, 1.06) : between(r, 0.54, 0.88)) * (emperor ? 1.04 : 1);
    const root = new Vector3(Math.cos(a) * 0.05, -0.04, Math.sin(a) * 0.05);
    const tip = new Vector3(Math.cos(a) * reach, height, Math.sin(a) * reach);
    const middle = new Vector3(Math.cos(a) * reach * 0.75, height * 0.55, Math.sin(a) * reach * 0.75);
    const curve: Curve = [root, middle, tip];
    stem(curve, 0.006, 10, emperor ? between(r, 0.1, 0.122) : between(r, 0.073, 0.098), false);

    // Side shoots carry more flowers and the next buds.
    const shoots = emperor ? i % 2 : 1 + (i % 2);
    for (let k = 0; k < shoots; k++) {
      const from = pointOn(curve, between(r, 0.5, 0.78));
      const sa = a + between(r, 0.7, 1.9) * (k === 0 ? 1 : -1);
      const length = between(r, 0.14, 0.27);
      const end = from
        .clone()
        .add(new Vector3(Math.cos(sa) * length * 0.75, length, Math.sin(sa) * length * 0.75));
      const bend = from.clone().lerp(end, 0.5).add(new Vector3(0, -0.03, 0));
      const budding = (i + k * 2) % 5 === 1 || (emperor && i % 4 === 3);
      const size = emperor ? between(r, 0.082, 0.1) : budding ? 0.043 : between(r, 0.062, 0.087);
      stem([from, bend, end], 0.0036, 5, size, budding);
    }
  }
  return b.build();
}

const mixRadius = (t: number) => 1 - 0.5 * t;
