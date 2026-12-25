import {
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoToneMapping,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  type BufferGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { IMPOSTOR_LEAF, IMPOSTOR_SIZE } from './materials';

const CELL = 512;

/**
 * Photographs each bush from the side into one strip. Red holds petal
 * brightness, green leaf brightness and blue sky visibility, so a distant bush
 * can still be tinted to any variety and lit by the same sun as a near one.
 */
export function bakeImpostors(renderer: WebGLRenderer, bushes: BufferGeometry[]): Texture {
  const target = new WebGLRenderTarget(CELL * bushes.length, CELL, {
    samples: 4,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    anisotropy: 4,
  });
  const leaf = (IMPOSTOR_LEAF[0] + IMPOSTOR_LEAF[1] + IMPOSTOR_LEAF[2]) / 3;
  const material = new ShaderMaterial({
    side: DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec4 aData;
      varying vec3 vOut;
      varying vec3 vN;
      void main() {
        float lum = dot(aColor, vec3(1.0 / 3.0));
        vOut = vec3(aData.x * aColor.r, (1.0 - aData.x) * lum / ${leaf.toFixed(5)} * 0.5, aData.y);
        vN = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vOut;
      varying vec3 vN;
      void main() {
        float up = abs(normalize(vN).y);
        gl_FragColor = vec4(vOut.rg * mix(0.75, 1.05, up), vOut.b, 1.0);
      }
    `,
  });
  const scene = new Scene();
  const half = IMPOSTOR_SIZE / 2;
  const camera = new OrthographicCamera(-half * bushes.length, half * bushes.length, half, -half, 0.1, 20);
  // Slightly from above, matching how a standing person sees a bush.
  camera.position.set(0, half - 0.05 + 1.2, 8);
  camera.lookAt(0, half - 0.05, 0);
  bushes.forEach((geometry, i) => {
    const mesh = new Mesh(geometry, material);
    mesh.position.x = (i - (bushes.length - 1) / 2) * IMPOSTOR_SIZE;
    scene.add(mesh);
  });

  const toneMapping = renderer.toneMapping;
  renderer.toneMapping = NoToneMapping;
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  renderer.toneMapping = toneMapping;
  material.dispose();
  return target.texture;
}
