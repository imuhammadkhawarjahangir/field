import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

export interface VertexInfo {
  /** Leaf and wood: the colour itself. Petals: light to dark multiplier in all channels. */
  color: [number, number, number];
  /** 1 where the vertex takes the variety's colour, 0 for leaf and wood. */
  petal: number;
  /** How much sky reaches this point, 0 to 1. */
  ao: number;
  /** How far the wind can move this point, 0 at the root to 1 at the tips. */
  flex: number;
  /** Translucency: petals and leaves glow against the sun, wood does not. */
  thin: number;
}

/** Collects triangles for one plant and turns them into a geometry. */
export class PlantBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];
  private data: number[] = [];
  private indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  vertex(p: Vector3, info: VertexInfo): number {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(0, 0, 0);
    this.colors.push(...info.color);
    this.data.push(info.petal, info.ao, info.flex, info.thin);
    return this.vertexCount - 1;
  }

  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
    const p = this.positions;
    const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
    const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      this.normals[i * 3] += nx;
      this.normals[i * 3 + 1] += ny;
      this.normals[i * 3 + 2] += nz;
    }
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.triangle(a, b, c);
    this.triangle(a, c, d);
  }

  build(): BufferGeometry {
    const n = this.normals;
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l;
      n[i + 1] /= l;
      n[i + 2] /= l;
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(n), 3));
    geometry.setAttribute('aColor', new BufferAttribute(new Float32Array(this.colors), 3));
    geometry.setAttribute('aData', new BufferAttribute(new Float32Array(this.data), 4));
    geometry.setIndex(this.indices);
    return geometry;
  }
}
