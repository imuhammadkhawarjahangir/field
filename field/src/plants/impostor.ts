import {
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  Scene,
  WebGLRenderTarget,
  type BufferGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { IMPOSTOR_SIZE, impostorMaterial } from './materials';

const CELL = 512;

/** Photographs each bush from the side into one strip, to stand in for it far away. */
export function bakeImpostors(renderer: WebGLRenderer, bushes: BufferGeometry[]): { atlas: Texture; facing: Texture } {
  const scene = new Scene();
  const half = IMPOSTOR_SIZE / 2;
  const camera = new OrthographicCamera(-half * bushes.length, half * bushes.length, half, -half, 0.1, 20);
  // Slightly from above, matching how a standing person sees a bush.
  camera.position.set(0, half - 0.05 + 1.2, 8);
  camera.lookAt(0, half - 0.05, 0);
  const meshes = bushes.map((geometry, i) => {
    const mesh = new Mesh(geometry);
    mesh.position.x = (i - (bushes.length - 1) / 2) * IMPOSTOR_SIZE;
    scene.add(mesh);
    return mesh;
  });

  const shoot = (facing: boolean): Texture => {
    const target = new WebGLRenderTarget(CELL * bushes.length, CELL, {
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
