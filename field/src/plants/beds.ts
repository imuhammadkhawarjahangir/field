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
import { hasBorder, heightAt, hash, kindOf, LAVENDER, PALETTE, PATH_HALF_WIDTH, pathDistance, varietyAt, type Kind } from '../world/terrain';
import { buildPlant } from './bush';
import { bakeImpostors } from './impostor';
import { castOnly, distantBushMaterial, plantDepthMaterial, plantMaterial, type Window4 } from './materials';
import type { Detail } from './rose';

const BED = 10; // metres along one side of a bed
const ROWS = 12;
const CAPACITY = ROWS * ROWS;
const BED_RADIUS = BED * Math.SQRT1_2 + 2.5;
/** Bushes per square metre at most, used to size the instance buffers. */
const DENSITY = (ROWS / BED) ** 2;

/** Width in metres over which a model fades in, and then the previous one out. */
const fadeAt = (radius: number) => Math.min(1.5, 0.1 + radius * 0.04);

/** A model used out to a distance from the visitor. */
export interface Band {
  detail: Detail;
  until: number;
}

export interface FieldQuality {
  /** Distance to which individual bushes are drawn. */
  farRadius: number;
  /** Models from nearest to farthest. Past the last one bushes are drawn as cards. */
  bands: Band[];
  /** Models used to cast shadows. The last one reaches the edge of the shadows. */
  casters: Band[];
  /** How many different shapes there are of each kind of plant. */
  variants: Record<Kind, number>;
}

/** Every shape in the field, kind after kind, so that a shape has one number. */
class Catalogue {
  readonly shapes: { kind: Kind; variant: number }[] = [];
  private readonly first = {} as Record<Kind, number>;

  constructor(private readonly variants: Record<Kind, number>) {
    for (const kind of Object.keys(variants) as Kind[]) {
      this.first[kind] = this.shapes.length;
      for (let variant = 0; variant < variants[kind]; variant++) this.shapes.push({ kind, variant });
    }
  }

  /** The number of one of a kind's shapes, chosen by a random whole number. */
  pick(kind: Kind, lot: number): number {
    return this.first[kind] + (lot % this.variants[kind]);
  }
}

/** Everything planted in one square of the field. Pooled and replanted as the visitor moves. */
class Bed {
  key = '';
  cx = 0;
  cz = 0;
  count = 0;
  readonly starts: Int32Array;
  readonly mesh: InstancedMesh;
  readonly matrices: InstancedBufferAttribute;
  readonly colors: InstancedBufferAttribute;
  readonly variants: InstancedBufferAttribute;
  readonly sphere = new Sphere();

  constructor(card: BufferGeometry, material: ShaderMaterial, variants: number) {
    this.starts = new Int32Array(variants + 1);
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
  private readonly counts: Int32Array;

  constructor(
    shapes: BufferGeometry[],
    material: ShaderMaterial,
    private readonly capacities: number[],
    readonly from: number,
    readonly until: number,
  ) {
    this.counts = new Int32Array(shapes.length);
    this.meshes = shapes.map((shape, i) => {
      const capacity = capacities[i];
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
    if (slot >= this.capacities[variant]) return;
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
  /** Distance from which bushes start to be drawn as cards. */
  private readonly cardFrom: number;
  /** Distance to which any bush is drawn as a model. */
  private readonly reach: number;
  private readonly models: ModelSet[] = [];
  private readonly casters: ModelSet[] = [];
  private readonly frustum = new Frustum();

  private readonly catalogue: Catalogue;

  constructor(renderer: WebGLRenderer, private readonly quality: FieldQuality) {
    const { bands, casters, farRadius } = quality;
    this.catalogue = new Catalogue(quality.variants);
    const list = this.catalogue.shapes;
    const shapes = new Map<Detail, BufferGeometry[]>();
    const shapesAt = (detail: Detail) => {
      let made = shapes.get(detail);
      if (!made) {
        made = list.map(({ kind, variant }) => buildPlant(kind, variant, detail));
        shapes.set(detail, made);
      }
      return made;
    };
    /** Room for each shape in a ring, given that at most `share` of it is in view, all of one kind. */
    const room = (from: number, until: number, share: number) =>
      list.map(
        ({ kind }) =>
          Math.ceil(((Math.PI * (until * until - from * from) * DENSITY * share) / quality.variants[kind]) * 1.5) + 24,
      );

    let from = 0;
    bands.forEach(({ detail, until }, order) => {
      const start = from === 0 ? [-2, -1] : [from - fadeAt(from), from];
      const window = [...start, until, until + fadeAt(until)] as Window4;
      const inner = from === 0 ? 0 : window[0];
      const set = new ModelSet(shapesAt(detail), plantMaterial(window), room(inner, window[3], 0.45), inner, window[3]);
      for (const mesh of set.meshes) {
        mesh.receiveShadow = true;
        mesh.renderOrder = order; // nearest first, so what they hide is never shaded
      }
      this.models.push(set);
      from = until;
    });
    this.reach = from + fadeAt(from);

    let castFrom = 0;
    for (const { detail, until } of casters) {
      const window = [castFrom === 0 ? -1 : castFrom, 0, 0, until] as Window4;
      const set = new ModelSet(shapesAt(detail), plantMaterial(window), room(castFrom, until, 0.8), castFrom, until);
      const depth = plantDepthMaterial(window);
      for (const mesh of set.meshes) castOnly(mesh, depth);
      this.casters.push(set);
      castFrom = until;
    }
    for (const set of [...this.models, ...this.casters]) this.group.add(...set.meshes);

    const { atlas, facing } = bakeImpostors(renderer, shapesAt(Math.min(1, bands[0].detail) as Detail));
    this.cardFrom = from - fadeAt(from);
    this.cardMaterial = distantBushMaterial(atlas, facing, list.length, [
      this.cardFrom,
      from,
      farRadius - 24,
      farRadius - 4,
    ]);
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
    const bed = this.spareBeds.pop() ?? new Bed(this.card, this.cardMaterial, this.catalogue.shapes.length);
    bed.key = `${cx},${cz}`;
    bed.cx = cx;
    bed.cz = cz;
    fillBed(bed, this.catalogue);
    this.beds.set(bed.key, bed);
    this.group.add(bed.mesh);
  }

  /** Picks the bushes near enough, and in view, to be drawn as models. */
  private gather(player: Vector3, camera: PerspectiveCamera): void {
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    /** How far outside the view a point is, in metres. */
    const outsideBy = (x: number, y: number, z: number) => {
      let outside = 0;
      for (const { normal, constant } of this.frustum.planes) {
        outside = Math.max(outside, -(normal.x * x + normal.y * y + normal.z * z + constant));
      }
      return outside;
    };
    const { models, casters } = this;
    for (const set of [...models, ...casters]) set.clear();
    const castReach = casters[casters.length - 1].until;
    const reach = Math.max(this.reach, castReach);
    const near: { bed: Bed; d: number }[] = [];
    for (const bed of this.beds.values()) {
      const { x, y, z } = bed.sphere.center;
      const d = Math.hypot(x - player.x, z - player.z);
      bed.mesh.visible = bed.count > 0 && d + BED_RADIUS > this.cardFrom;
      if (d - BED_RADIUS < reach && outsideBy(x, y, z) < BED_RADIUS + CAST_MARGIN) near.push({ bed, d });
    }
    near.sort((a, b) => a.d - b.d);
    for (const { bed } of near) {
      const m = bed.matrices.array;
      for (let v = 0; v < this.catalogue.shapes.length; v++) {
        for (let i = bed.starts[v]; i < bed.starts[v + 1]; i++) {
          const x = m[i * 16 + 12];
          const z = m[i * 16 + 14];
          const away = Math.hypot(x - player.x, z - player.z);
          if (away > reach) continue;
          const outside = outsideBy(x, m[i * 16 + 13] + 0.6, z);
          if (outside > CAST_MARGIN) continue;
          for (const set of casters) if (away >= set.from && away < set.until) set.add(bed, v, i);
          if (outside > 1.2) continue;
          for (const set of models) if (away >= set.from && away < set.until) set.add(bed, v, i);
        }
      }
    }
    for (const set of [...models, ...casters]) set.commit();
  }
}

/** The sun is low, so a bush this far outside the view can still shade something in it. */
const CAST_MARGIN = 5.5;
const viewProjection = new Matrix4();
const matrix = new Matrix4();
const position = new Vector3();
const turn = new Quaternion();
const size = new Vector3();
const tint = new Color();
const UP = new Vector3(0, 1, 0);
const planned = new Float32Array(CAPACITY * 9);

function fillBed(bed: Bed, catalogue: Catalogue): void {
  const variants = catalogue.shapes.length;
  let n = 0;
  const counts = new Int32Array(variants);
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < ROWS; i++) {
      const gx = bed.cx * ROWS + i;
      const gz = bed.cz * ROWS + j;
      const h = hash(gx, gz);
      const h2 = hash(gx + 7919, gz - 104729);
      const x = ((gx + 0.15 + (0.7 * (h & 1023)) / 1023) / ROWS) * BED;
      const z = ((gz + 0.15 + (0.7 * ((h >>> 10) & 1023)) / 1023) / ROWS) * BED;
      const clear = pathDistance(x, z) - PATH_HALF_WIDTH;
      const border = clear > 0.1 && clear < 0.66 && hasBorder(x, z);
      if (clear < 0.42 && !border) continue;
      // Look the variety up slightly off position, so neighbouring drifts mingle.
      const spreadX = (((h2 >>> 8) & 255) / 255 - 0.5) * 6;
      const spreadZ = (((h2 >>> 16) & 255) / 255 - 0.5) * 6;
      const vary = ((h2 >>> 24) & 255) / 255;
      const variety = varietyAt(x + spreadX, z + spreadZ);
      const kind = border ? 'lavender' : kindOf(variety);
      const variant = catalogue.pick(kind, h >>> 20);
      tint.copy(border ? LAVENDER : PALETTE[variety]);

      // Roses stay lower beside the path so the field shows over them.
      const edge = Math.min(1, Math.max(0, clear - 0.42) / 2);
      const grown = kind === 'lavender' ? 1.02 : kind === 'tulip' ? 0.98 : 0.76 + 0.2 * edge;
      const scale = grown * (0.85 + (0.32 * (h2 & 255)) / 255);
      tint.multiplyScalar(0.86 + 0.24 * vary);

      planned.set([x, z, scale, variant, (h >>> 4) & 1023, tint.r, tint.g, tint.b, vary], n * 9);
      counts[variant]++;
      n++;
    }
  }

  bed.count = n;
  bed.starts[0] = 0;
  for (let v = 0; v < variants; v++) bed.starts[v + 1] = bed.starts[v] + counts[v];
  const cursor = bed.starts.slice(0, variants);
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
