import { BufferGeometry, Vector3 } from 'three';
import { PlantBuilder } from './builder';
import { between, random } from './random';
import { addBloom, addLeaf, addTube, type Curve, type Detail } from './rose';

export const ARCH_HALF_WIDTH = 1.35;
export const ARCH_HALF_DEPTH = 0.45;
const SPRING = 1.75; // height at which the sides start to curve over

const OAK: [number, number, number] = [0.2, 0.165, 0.125];
const VINE: [number, number, number] = [0.07, 0.075, 0.035];

/** Point and outward direction on the arch profile. s runs 0 to 1, foot to foot. */
function profile(s: number): { x: number; y: number; nx: number; ny: number } {
  const curveLength = Math.PI * ARCH_HALF_WIDTH;
  const total = SPRING * 2 + curveLength;
  const d = s * total;
  if (d < SPRING) return { x: -ARCH_HALF_WIDTH, y: d, nx: -1, ny: 0 };
  if (d > SPRING + curveLength) {
    return { x: ARCH_HALF_WIDTH, y: total - d, nx: 1, ny: 0 };
  }
  const a = Math.PI - ((d - SPRING) / curveLength) * Math.PI;
  return {
    x: Math.cos(a) * ARCH_HALF_WIDTH,
    y: SPRING + Math.sin(a) * ARCH_HALF_WIDTH,
    nx: Math.cos(a),
    ny: Math.sin(a),
  };
}

/** A timber arch over the path, covered in climbing roses. */
export function buildArch(detail: Detail): BufferGeometry {
  const b = new PlantBuilder();
  const r = random(4242);
  const at = (s: number, depth: number, off = 0) => {
    const q = profile(s);
    return new Vector3(q.x + q.nx * off, q.y + q.ny * off - 0.05, depth);
  };
  const beam = (p: Vector3, q: Vector3, radius: number, color = OAK) => {
    const curve: Curve = [p, p.clone().lerp(q, 0.5), q];
    addTube(b, { curve, radius: [radius, radius], color, ao: [0.85, 0.85], flex: [0, 0] }, detail === 0 ? 8 : 4, 1);
  };

  const steps = 22;
  for (const depth of [-ARCH_HALF_DEPTH, ARCH_HALF_DEPTH]) {
    for (let i = 0; i < steps; i++) beam(at(i / steps, depth), at((i + 1) / steps, depth), 0.032);
  }
  for (let i = 1; i < 16; i++) {
    beam(at(i / 16, -ARCH_HALF_DEPTH - 0.06), at(i / 16, ARCH_HALF_DEPTH + 0.06), 0.017);
  }

  // Climbing canes wander up each side and over the top.
  for (let v = 0; v < 10; v++) {
    const fromLeft = v % 2 === 0;
    const reach = between(r, 0.42, 0.62);
    let depth = between(r, -ARCH_HALF_DEPTH, ARCH_HALF_DEPTH);
    let last = at(fromLeft ? 0 : 1, depth, 0.03);
    for (let i = 1; i <= 12; i++) {
      const s = (i / 12) * reach;
      depth = Math.max(-0.5, Math.min(0.5, depth + between(r, -0.14, 0.14)));
      const next = at(fromLeft ? s : 1 - s, depth, between(r, 0.02, 0.07));
      beam(last, next, 0.011 * (1.2 - (0.7 * i) / 12), VINE);
      last = next;
    }
  }

  const leafy = [2400, 1000, 380][detail];
  for (let i = 0; i < 2400; i++) {
    const s = r();
    const q = profile(s);
    const outward = between(r, -0.08, 0.2);
    const base = at(s, between(r, -ARCH_HALF_DEPTH - 0.14, ARCH_HALF_DEPTH + 0.14), outward);
    const direction = new Vector3(
      q.nx + between(r, -0.9, 0.9),
      q.ny * 0.6 + between(r, -0.6, 0.6),
      between(r, -1.2, 1.2),
    );
    const size = between(r, 0.058, 0.095) * [1, 1.35, 1.7][detail];
    const young = r() < 0.15 ? 0.6 : 0;
    const seed = Math.floor(r() * 1e9);
    if (i < leafy) {
      addLeaf(b, { base, direction, size, young, ao: outward < 0 ? 0.55 : 0.9, flex: 0.12, seed }, detail === 0 ? 1 : detail);
    }
  }

  // Flowers come in loose clusters, as they do on a climber.
  for (let c = 0; c < 110; c++) {
    const s = r();
    const depth = between(r, -ARCH_HALF_DEPTH - 0.1, ARCH_HALF_DEPTH + 0.1);
    const inside = r() < 0.2;
    const sign = inside ? -1 : 1;
    const flowers = 2 + Math.floor(r() * 4);
    for (let i = 0; i < flowers; i++) {
      const fs = Math.min(1, Math.max(0, s + between(r, -0.018, 0.018)));
      const fd = depth + between(r, -0.12, 0.12);
      const q = profile(fs);
      const axis = new Vector3(
        q.nx * sign + between(r, -0.4, 0.4),
        q.ny * sign + between(r, -0.2, 0.5),
        fd * 1.8 + between(r, -0.5, 0.5),
      ).normalize();
      addBloom(
        b,
        {
          center: at(fs, fd, inside ? -0.07 : between(r, 0.1, 0.22)),
          axis,
          radius: between(r, 0.055, 0.085),
          open: r() < 0.12 ? 0.15 : between(r, 0.65, 1),
          ao: 0.95,
          flex: 0.12,
          seed: Math.floor(r() * 1e9),
        },
        detail === 0 && i % 2 === 1 ? 1 : detail,
      );
    }
  }
  return b.build();
}
