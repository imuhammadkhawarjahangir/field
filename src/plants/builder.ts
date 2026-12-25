import { BufferAttribute, BufferGeometry, Vector3 } from 'three';

/** What a vertex is made of, which decides the texture and the shading. */
export const Surface = { plain: 0, petal: 1, leaf: 2, bark: 3 } as const;

export interface VertexInfo {
  /**
   * Plain: the colour itself. Leaf and bark: multiplies the texture.
   * Petal: brightness, age (0 fresh, 1 fading) and a tint shift, instead of a colour.
   */
  color: [number, number, number];
  /** How much sky reaches this point, 0 to 1. */
  ao: number;
  /** How far the wind can move this point, 0 at the root to 1 at the tips. */
  flex: number;
  /** Translucency: petals and leaves glow against the sun, wood does not. */
  thin: number;
  surface: number;
  u?: number;
  v?: number;
}

/** Collects triangles for one plant and turns them into a geometry. */
export class PlantBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private colors: number[] = [];
  private data: number[] = [];
  private surfaces: number[] = [];
  private indices: number[] = [];

  vertex(p: Vector3, info: VertexInfo): number {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(0, 0, 0);
    this.colors.push(info.color[0], info.color[1], info.color[2]);
    this.data.push(info.ao, info.flex, info.thin);
    this.surfaces.push(info.u ?? 0, info.v ?? 0, info.surface);
    return this.positions.length / 3 - 1;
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

  /** Joins neighbouring rows of vertices into a sheet. */
  sheet(rows: number[][]): void {
    for (let j = 0; j + 1 < rows.length; j++) {
      for (let i = 0; i + 1 < rows[j].length; i++) {
        this.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
      }
    }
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
    const add = (name: string, values: number[]) =>
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), 3));
    add('position', this.positions);
    add('normal', n);
    add('aColor', this.colors);
    add('aData', this.data);
    add('aSurface', this.surfaces);
    geometry.setIndex(this.indices);
    return geometry;
  }
}
