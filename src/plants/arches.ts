import {
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { fromPathGrid, hash, heightAt, PALETTE, pathGrid, PATH_SPACING_X, PATH_SPACING_Z } from '../world/terrain';
import { shared } from '../world/uniforms';
import { ARCH_HALF_WIDTH, buildArch } from './arch';
import { castOnly, plantDepthMaterial, plantMaterial } from './materials';

const CAPACITY = 48;
const CLOSE = 7;
const MID = 15;
const REACH = 135;
const UP = new Vector3(0, 1, 0);

export interface Arch {
  x: number;
  z: number;
  /** Rotation about y that lines the passage up with the path. */
  turn: number;
  color: Color;
}

/** Arches stand over the long paths, halfway between crossings, at about two spots in three. */
export function archAt(column: number, row: number): Arch | null {
  const h = hash(column * 31 + 5, row * 17 - 3);
  const first = column === 0 && row === -1;
  if (!first && h % 100 > 62) return null;
  const [x, z] = fromPathGrid(column * PATH_SPACING_X, (row + 0.5) * PATH_SPACING_Z);
  const e = 0.05;
  const [u] = pathGrid(x, z);
  const gx = pathGrid(x + e, z)[0] - u;
  const gz = pathGrid(x, z + e)[0] - u;
  const color = PALETTE[first ? 5 : (h >>> 8) % PALETTE.length];
  return { x, z, turn: Math.atan2(-gz, gx), color };
}

export class Arches {
  readonly group = new Group();
  private readonly meshes: InstancedMesh[];
  private readonly origin = new Vector3(Infinity, 0, 0);
  private standing: Arch[] = [];

  constructor() {
    const distant = buildArch(2);
    const distantMaterial = plantMaterial([MID - 2, MID + 2, REACH - 25, REACH - 5]);
    this.meshes = [
      new InstancedMesh(buildArch(0), plantMaterial([-2, -1, CLOSE - 1, CLOSE + 1]), CAPACITY),
      new InstancedMesh(buildArch(1), plantMaterial([CLOSE - 1, CLOSE + 1, MID - 2, MID + 2]), CAPACITY),
      new InstancedMesh(distant, distantMaterial, CAPACITY),
      new InstancedMesh(distant, distantMaterial, CAPACITY),
    ];
    const [close, mid, far, caster] = this.meshes;
    close.instanceColor = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    for (const mesh of [mid, far, caster]) {
      mesh.instanceColor = close.instanceColor;
      mesh.instanceMatrix = close.instanceMatrix;
    }
    castOnly(caster, plantDepthMaterial());
    for (const mesh of this.meshes) {
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
  }

  update(player: Vector3): void {
    let nearest = Infinity;
    for (const arch of this.standing) {
      nearest = Math.min(nearest, Math.hypot(arch.x - player.x, arch.z - player.z));
    }
    this.meshes[0].visible = nearest < CLOSE + 1;
    this.meshes[1].visible = nearest < MID + 2;
    this.meshes[3].visible = nearest < shared.uShadowRadius.value + 6;
    if (Math.hypot(this.origin.x - player.x, this.origin.z - player.z) < 8) return;
    this.origin.copy(player);

    const [u, v] = pathGrid(player.x, player.z);
    const column = Math.round(u / PATH_SPACING_X);
    const row = Math.round(v / PATH_SPACING_Z - 0.5);
    this.standing = [];
    for (let j = -3; j <= 3; j++) {
      for (let i = -4; i <= 4; i++) {
        const arch = archAt(column + i, row + j);
        if (arch && Math.hypot(arch.x - player.x, arch.z - player.z) < REACH) this.standing.push(arch);
      }
    }
    this.standing.length = Math.min(this.standing.length, CAPACITY);
    const matrix = new Matrix4();
    const { instanceMatrix, instanceColor } = this.meshes[0];
    this.standing.forEach((arch, i) => {
      matrix
        .compose(
          new Vector3(arch.x, heightAt(arch.x, arch.z), arch.z),
          new Quaternion().setFromAxisAngle(UP, arch.turn),
          new Vector3(1, 1, 1),
        )
        .toArray(instanceMatrix.array, i * 16);
      arch.color.toArray(instanceColor!.array, i * 3);
    });
    instanceMatrix.needsUpdate = true;
    instanceColor!.needsUpdate = true;
    for (const mesh of this.meshes) mesh.count = this.standing.length;
  }

  /** Keeps the visitor from walking through the timber sides. */
  collide(position: Vector3): void {
    for (const arch of this.standing) {
      const dx = position.x - arch.x;
      const dz = position.z - arch.z;
      if (dx * dx + dz * dz > 9) continue;
      const c = Math.cos(arch.turn);
      const s = Math.sin(arch.turn);
      const across = dx * c - dz * s;
      const along = dx * s + dz * c;
      const side = Math.sign(across) || 1;
      const ox = across - side * ARCH_HALF_WIDTH;
      const oz = along - Math.max(-0.45, Math.min(0.45, along));
      const gap = Math.hypot(ox, oz);
      const radius = 0.38;
      if (gap >= radius || gap === 0) continue;
      const nx = side * ARCH_HALF_WIDTH + (ox / gap) * radius;
      const nz = along - oz + (oz / gap) * radius;
      position.x = arch.x + nx * c + nz * s;
      position.z = arch.z - nx * s + nz * c;
    }
  }
}
