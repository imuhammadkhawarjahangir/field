import {
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderTarget,
  type BufferGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { IMPOSTOR_COLUMNS, IMPOSTOR_ROW, IMPOSTOR_SIZE, impostorMaterial } from './materials';

const CELL = 512;

/** Photographs each plant from the side into a grid, to stand in for it far away. */
export function bakeImpostors(renderer: WebGLRenderer, plants: BufferGeometry[]): { atlas: Texture; facing: Texture } {
  const scene = new Scene();
  const rows = Math.ceil(plants.length / IMPOSTOR_COLUMNS);
  const half = IMPOSTOR_SIZE / 2;
  const tall = half * rows * IMPOSTOR_ROW;
  const camera = new OrthographicCamera(-half * IMPOSTOR_COLUMNS, half * IMPOSTOR_COLUMNS, tall, -tall, 0.1, 20);
  // Slightly from above, matching how a standing person sees a bush.
  camera.position.set(0, half - 0.05 + 1.2, 8);
  camera.lookAt(0, half - 0.05, 0);
  camera.updateMatrixWorld();
  // Spread the plants out along the picture itself, so each is seen from the same angle.
  const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
  const meshes = plants.map((geometry, i) => {
    const mesh = new Mesh(geometry);
    const column = (i % IMPOSTOR_COLUMNS) - (IMPOSTOR_COLUMNS - 1) / 2;
    const row = Math.floor(i / IMPOSTOR_COLUMNS) - (rows - 1) / 2;
    // Each stands at the bottom of its row.
    mesh.position.copy(up).multiplyScalar(row * IMPOSTOR_SIZE * IMPOSTOR_ROW - half * (IMPOSTOR_ROW - 1));
    mesh.position.x += column * IMPOSTOR_SIZE;
    scene.add(mesh);
    return mesh;
  });

  const shoot = (facing: boolean): Texture => {
    const target = new WebGLRenderTarget(CELL * IMPOSTOR_COLUMNS, Math.round(CELL * rows * IMPOSTOR_ROW), {
      samples: 4,
      generateMipmaps: true,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      anisotropy: 4,
    });
    const material = impostorMaterial(facing);
    for (const mesh of meshes) mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    material.dispose();
    return target.texture;
  };
  return { atlas: shoot(false), facing: shoot(true) };
}
