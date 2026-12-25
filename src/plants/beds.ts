import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Sphere,
  Vector3,
  type PerspectiveCamera,
  type ShaderMaterial,
  type WebGLRenderer,
} from 'three';
import { heightAt, hash, PALETTE, PATH_HALF_WIDTH, pathDistance, varietyAt } from '../world/terrain';
import { buildBush, BUSH_VARIANTS } from './bush';
import { bakeImpostors } from './impostor';
import { castOnly, distantBushMaterial, plantDepthMaterial, plantMaterial } from './materials';

const BED = 10; // metres along one side of a bed
const ROWS = 12;
const CAPACITY = ROWS * ROWS;
const BED_RADIUS = BED * Math.SQRT1_2 + 2.5;
/** Half-widths in metres of the bands where one level of detail fades into the next. */
const CLOSE_FADE = 0.3;
const MID_FADE = 0.6;

export interface FieldQuality {
  /** Distance to which individual bushes are drawn. */
  farRadius: number;
  /** Distance at which bushes switch from models to cards. */
  modelRadius: number;
  /** Distance at which the middle models give way to the lightest ones. */
  midRadius: number;
  /** Distance at which close-up models give way to the middle ones. */
  closeRadius: number;
  /** Distance to which the sun's shadows are drawn. */
  shadowRadius: number;
}

/** Everything planted in one square of the field. Pooled and replanted as the visitor moves. */
class Bed {
  key = '';
  cx = 0;
  cz = 0;
  count = 0;
  readonly starts = new Int32Array(BUSH_VARIANTS + 1);
  readonly mesh: InstancedMesh;
  readonly matrices: InstancedBufferAttribute;
  readonly colors: InstancedBufferAttribute;
  readonly variants: InstancedBufferAttribute;
  readonly sphere = new Sphere();

  constructor(card: BufferGeometry, material: ShaderMaterial) {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', card.getAttribute('position'));
    geometry.setIndex(card.getIndex());
    this.variants = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1);
    geometry.setAttribute('aVariant', this.variants);
    this.mesh = new InstancedMesh(geometry, material, CAPACITY);
    this.matrices = this.mesh.instanceMatrix;
    this.colors = new InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    this.mesh.instanceColor = this.colors;
    this.mesh.boundingSphere = this.sphere;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 4;
  }
}

/** Bushes drawn as models this frame: one instanced mesh per variant, refilled every frame. */
class ModelSet {
  readonly meshes: InstancedMesh[];
  private readonly counts = new Int32Array(BUSH_VARIANTS);

  constructor(shapes: BufferGeometry[], material: ShaderMaterial, private readonly capacity: number) {
    this.meshes = shapes.map((shape) => {
      const mesh = new InstancedMesh(shape, material, capacity);
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      return mesh;
    });
  }

  clear(): void {
    this.counts.fill(0);
  }

  add(bed: Bed, variant: number, index: number): void {
    const slot = this.counts[variant];
    if (slot >= this.capacity) return;
    this.counts[variant]++;
    const { instanceMatrix, instanceColor } = this.meshes[variant];
    const to = instanceMatrix.array;
    const from = bed.matrices.array;
    for (let i = 0; i < 16; i++) to[slot * 16 + i] = from[index * 16 + i];
    for (let i = 0; i < 3; i++) instanceColor!.array[slot * 3 + i] = bed.colors.array[index * 3 + i];
  }

  commit(): void {
    this.meshes.forEach((mesh, v) => {
      const count = this.counts[v];
      mesh.count = count;
      for (const attribute of [mesh.instanceMatrix, mesh.instanceColor!]) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, count * attribute.itemSize);
        attribute.needsUpdate = count > 0;
      }
    });
  }
}

export class RoseField {
  readonly group = new Group();
  private readonly beds = new Map<string, Bed>();
  private readonly spareBeds: Bed[] = [];
  private queue: { cx: number; cz: number; d: number }[] = [];
  private lastCell = '';
  private readonly card: BufferGeometry;
  private readonly cardMaterial: ShaderMaterial;
  private readonly close: ModelSet;
  private readonly mid: ModelSet;
  private readonly light: ModelSet;
  private readonly casters: ModelSet;
  private readonly frustum = new Frustum();

  constructor(renderer: WebGLRenderer, private readonly quality: FieldQuality) {
    const shapes = ([0, 1, 2] as const).map((detail) =>
      Array.from({ length: BUSH_VARIANTS }, (_, v) => buildBush(v, detail)),
    );
    const { closeRadius: c, midRadius: h, modelRadius: m, farRadius: f } = quality;
    const lightMaterial = plantMaterial([h - MID_FADE, h + MID_FADE, m - 3, m + 1]);
    this.close = new ModelSet(shapes[0], plantMaterial([-2, -1, c - CLOSE_FADE, c + CLOSE_FADE]), 160);
    this.mid = new ModelSet(shapes[1], plantMaterial([c - CLOSE_FADE, c + CLOSE_FADE, h - MID_FADE, h + MID_FADE]), 400);
    this.light = new ModelSet(shapes[2], lightMaterial, 700);
    this.casters = new ModelSet(shapes[2], lightMaterial, 700);
    const depth = plantDepthMaterial();
    for (const mesh of this.casters.meshes) castOnly(mesh, depth);
    // Nearest first, so what they hide is never shaded.
    [this.close, this.mid, this.light].forEach((set, order) => {
      for (const mesh of set.meshes) {
        mesh.receiveShadow = true;
        mesh.renderOrder = order;
      }
      this.group.add(...set.meshes);
    });
    this.group.add(...this.casters.meshes);
    this.cardMaterial = distantBushMaterial(
      bakeImpostors(renderer, shapes[0]),
      BUSH_VARIANTS,
      [m - 3, m + 1, f - 24, f - 4],
    );
    this.card = new BufferGeometry();
    this.card.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3),
    );
    this.card.setIndex([0, 1, 2, 0, 2, 3]);
  }

  /** Plants new beds ahead of the visitor. Spends at most `budget` milliseconds. */
  update(player: Vector3, camera: PerspectiveCamera, budget: number): void {
    const px = Math.floor(player.x / BED);
    const pz = Math.floor(player.z / BED);
    const cell = `${px},${pz}`;
    if (cell !== this.lastCell) {
      this.lastCell = cell;
      this.retarget(player, px, pz);
    }
    const deadline = performance.now() + budget;
    while (this.queue.length > 0) {
      const next = this.queue.pop()!;
      this.plant(next.cx, next.cz);
      if (performance.now() > deadline) break;
    }
    this.gather(player, camera);
  }

  private retarget(player: Vector3, px: number, pz: number): void {
    const { farRadius } = this.quality;
    const reach = Math.ceil(farRadius / BED);
    const distance = (cx: number, cz: number) =>
      Math.hypot((cx + 0.5) * BED - player.x, (cz + 0.5) * BED - player.z);

    for (const [key, bed] of this.beds) {
      if (distance(bed.cx, bed.cz) > farRadius + BED * 1.5) {
        this.group.remove(bed.mesh);
        this.beds.delete(key);
        this.spareBeds.push(bed);
      }
    }
    this.queue = [];
    for (let j = -reach; j <= reach; j++) {
      for (let i = -reach; i <= reach; i++) {
        const cx = px + i;
        const cz = pz + j;
        const d = distance(cx, cz);
        if (d < farRadius && !this.beds.has(`${cx},${cz}`)) this.queue.push({ cx, cz, d });
      }
    }
    this.queue.sort((a, b) => b.d - a.d);
  }

  private plant(cx: number, cz: number): void {
    const bed = this.spareBeds.pop() ?? new Bed(this.card, this.cardMaterial);
    bed.key = `${cx},${cz}`;
    bed.cx = cx;
    bed.cz = cz;
    fillBed(bed);
    this.beds.set(bed.key, bed);
    this.group.add(bed.mesh);
  }

  /** Picks the bushes near enough, and in view, to be drawn as models. */
  private gather(player: Vector3, camera: PerspectiveCamera): void {
    const { modelRadius, midRadius, closeRadius, shadowRadius } = this.quality;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const sets = [this.close, this.mid, this.light, this.casters];
    for (const set of sets) set.clear();
    const reach = Math.max(modelRadius + 1, shadowRadius);
    const near: { bed: Bed; d: number }[] = [];
    for (const bed of this.beds.values()) {
      const d = Math.hypot(bed.sphere.center.x - player.x, bed.sphere.center.z - player.z);
      bed.mesh.visible = bed.count > 0 && d + BED_RADIUS > modelRadius - 3;
      if (d - BED_RADIUS < reach) near.push({ bed, d });
    }
    near.sort((a, b) => a.d - b.d);
    for (const { bed } of near) {
      const m = bed.matrices.array;
      for (let v = 0; v < BUSH_VARIANTS; v++) {
        for (let i = bed.starts[v]; i < bed.starts[v + 1]; i++) {
          const x = m[i * 16 + 12];
          const y = m[i * 16 + 13] + 0.6;
          const z = m[i * 16 + 14];
          const away = Math.hypot(x - player.x, z - player.z);
          if (away > reach) continue;
          // How far outside the view the bush stands, in metres.
          let outside = 0;
          for (const plane of this.frustum.planes) {
            const { normal, constant } = plane;
            outside = Math.max(outside, -(normal.x * x + normal.y * y + normal.z * z + constant));
          }
          if (away < shadowRadius && outside < 4) this.casters.add(bed, v, i);
          if (outside > 1.2) continue;
          if (away < closeRadius + CLOSE_FADE) this.close.add(bed, v, i);
          if (away > closeRadius - CLOSE_FADE && away < midRadius + MID_FADE) this.mid.add(bed, v, i);
          if (away > midRadius - MID_FADE && away < modelRadius + 1) this.light.add(bed, v, i);
        }
      }
    }
    for (const set of sets) set.commit();
  }
}

const viewProjection = new Matrix4();
const matrix = new Matrix4();
const position = new Vector3();
const turn = new Quaternion();
const size = new Vector3();
const tint = new Color();
const UP = new Vector3(0, 1, 0);
const planned = new Float32Array(CAPACITY * 9);

function fillBed(bed: Bed): void {
  let n = 0;
  const counts = new Int32Array(BUSH_VARIANTS);
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < ROWS; i++) {
      const gx = bed.cx * ROWS + i;
      const gz = bed.cz * ROWS + j;
      const h = hash(gx, gz);
      const h2 = hash(gx + 7919, gz - 104729);
      const x = ((gx + 0.15 + (0.7 * (h & 1023)) / 1023) / ROWS) * BED;
      const z = ((gz + 0.15 + (0.7 * ((h >>> 10) & 1023)) / 1023) / ROWS) * BED;
      const clear = pathDistance(x, z) - PATH_HALF_WIDTH;
      if (clear < 0.42) continue;
      // Bushes stay lower beside the path so the field shows over them.
      const edge = Math.min(1, (clear - 0.42) / 2);
      const scale = (0.76 + 0.2 * edge) * (0.85 + (0.32 * (h2 & 255)) / 255);
      const variant = (h >>> 20) % BUSH_VARIANTS;

      // Look the variety up slightly off position, so neighbouring drifts mingle.
      const spreadX = (((h2 >>> 8) & 255) / 255 - 0.5) * 6;
      const spreadZ = (((h2 >>> 16) & 255) / 255 - 0.5) * 6;
      const vary = ((h2 >>> 24) & 255) / 255;
      tint.copy(PALETTE[varietyAt(x + spreadX, z + spreadZ)]);
      tint.multiplyScalar(0.86 + 0.24 * vary);

      planned.set([x, z, scale, variant, (h >>> 4) & 1023, tint.r, tint.g, tint.b, vary], n * 9);
      counts[variant]++;
      n++;
    }
  }

  bed.count = n;
  bed.starts[0] = 0;
  for (let v = 0; v < BUSH_VARIANTS; v++) bed.starts[v + 1] = bed.starts[v] + counts[v];
  const cursor = bed.starts.slice(0, BUSH_VARIANTS);
  for (let k = 0; k < n; k++) {
    const [x, z, scale, variant, spin, r, g, b, vary] = planned.subarray(k * 9, k * 9 + 9);
    const slot = cursor[variant]++;
    position.set(x, heightAt(x, z) - 0.02, z);
    turn.setFromAxisAngle(UP, (spin / 1023) * Math.PI * 2);
    size.set(scale, scale * (0.94 + 0.12 * vary), scale);
    matrix.compose(position, turn, size).toArray(bed.matrices.array, slot * 16);
    bed.colors.array.set([r, g, b], slot * 3);
    bed.variants.array[slot] = variant;
  }
  bed.mesh.count = n;
  bed.matrices.needsUpdate = true;
  bed.colors.needsUpdate = true;
  bed.variants.needsUpdate = true;
  const x = (bed.cx + 0.5) * BED;
  const z = (bed.cz + 0.5) * BED;
  bed.sphere.set(new Vector3(x, heightAt(x, z) + 0.5, z), BED_RADIUS);
}
