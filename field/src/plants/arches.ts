import {
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { fromPathGrid, hash, heightAt, PALETTE, pathGrid, ROSE_COUNT, PATH_SPACING_X, PATH_SPACING_Z } from '../world/terrain';
import { ARCH_HALF_WIDTH, buildArch } from './arch';
import type { Band } from './beds';
import { castOnly, plantDepthMaterial, plantMaterial, type Window4 } from './materials';
import type { Detail } from './rose';

const CAPACITY = 48;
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
  // The first arch on the way in is red.
  const color = PALETTE[first ? 1 : (h >>> 8) % ROSE_COUNT];
  return { x, z, turn: Math.atan2(-gz, gx), color };
}

export class Arches {
  readonly group = new Group();
  private readonly meshes: { mesh: InstancedMesh; from: number; until: number }[] = [];
  private readonly origin = new Vector3(Infinity, 0, 0);
  private standing: Arch[] = [];

  constructor(bands: Band[], shadowRadius: number) {
    const matrices = new InstancedBufferAttribute(new Float32Array(CAPACITY * 16), 16);
    const colors = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    const add = (detail: Detail, window: Window4, caster: boolean) => {
      const mesh = new InstancedMesh(buildArch(detail), plantMaterial(window), CAPACITY);
      mesh.instanceMatrix = matrices;
      mesh.instanceColor = colors;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      if (caster) castOnly(mesh, plantDepthMaterial(window));
      this.meshes.push({ mesh, from: window[0], until: window[3] });
      this.group.add(mesh);
    };
    // Arches are bigger than bushes, so each model has to hold up for longer.
    let from = -2;
    for (const { detail, until } of bands) {
      const end = detail === 3 ? REACH : until * 1.5 + 1;
      add(detail, [from, from + 1, detail === 3 ? REACH - 25 : end, detail === 3 ? REACH - 5 : end + 1], false);
      from = end - 1;
    }
    add(3, [-1, 0, 0, shadowRadius + 8], true);
  }

  update(player: Vector3): void {
    const away = this.standing.map((arch) => Math.hypot(arch.x - player.x, arch.z - player.z));
    for (const { mesh, from, until } of this.meshes) mesh.visible = away.some((d) => d >= from && d <= until);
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
    const { instanceMatrix, instanceColor } = this.meshes[0].mesh;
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
    for (const { mesh } of this.meshes) mesh.count = this.standing.length;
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
