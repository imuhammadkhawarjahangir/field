import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from 'three';
import { random } from '../plants/random';
import { DEVELOP_GLSL, HAZE_GLSL, LIGHT_GLSL, NOISE_GLSL, OUTPUT_GLSL, UNIFORMS_GLSL } from '../shaders/common';
import { TERRAIN_GLSL } from './terrain';
import { shaderSwitches, shared } from './uniforms';

/** Loose petals: most lying on the ground, the rest coming down on the wind. */
export function createPetals(count: number, falling: number, tile: number): Mesh {
  const r = random(88);
  const geometry = new InstancedBufferGeometry();
  const positions: number[] = [];
  const indices: number[] = [];
  const n = 3;
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const u = (i / n) * 2 - 1;
      const v = j / n;
      const width = 0.35 + 0.65 * Math.sin(Math.min(1, v * 1.25) * Math.PI * 0.5);
      const length = v * (1 - 0.25 * u * u);
      positions.push(u * width * 0.5, 0.28 * (u * u * 0.6 + (v - 0.5) * (v - 0.5) * 1.4), length - 0.5);
      if (i < n && j < n) {
        const a = j * (n + 1) + i;
        indices.push(a, a + n + 1, a + n + 2, a, a + n + 2, a + 1);
      }
    }
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const total = count + falling;
  const seeds = new Float32Array(total * 4);
  const falls = new Float32Array(total);
  for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  falls.fill(1, count);
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute('aFall', new InstancedBufferAttribute(falls, 1));
  geometry.instanceCount = total;

  const material = new ShaderMaterial({
    side: DoubleSide,
    defines: { ...shaderSwitches },
    uniforms: { ...shared, uTile: { value: tile } },
    vertexShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      ${TERRAIN_GLSL}
      attribute vec4 aSeed;
      attribute float aFall;
      uniform float uTile;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying float vShade;
      varying vec2 vAt;
      mat3 rotation(vec3 axis, float a) {
        float c = cos(a), s = sin(a), k = 1.0 - c;
        return mat3(
          axis.x * axis.x * k + c, axis.x * axis.y * k + axis.z * s, axis.z * axis.x * k - axis.y * s,
          axis.x * axis.y * k - axis.z * s, axis.y * axis.y * k + c, axis.y * axis.z * k + axis.x * s,
          axis.z * axis.x * k + axis.y * s, axis.y * axis.z * k - axis.x * s, axis.z * axis.z * k + c);
      }
      void main() {
        const float top = 4.5;
        float speed = 0.28 + 0.22 * aSeed.z;
        float cycle = uTime * speed * uWind / top + aSeed.w;
        float down = fract(cycle);
        vec2 local = aSeed.xy * uTile;
        local += aFall * (vec2(0.82, 0.57) * uTime * 0.45 * uWind + 0.35 * vec2(sin(cycle * 21.0), cos(cycle * 17.0)));
        vec2 p = local + floor((uPlayer.xz - local) / uTile + 0.5) * uTile;
        float reach = length(p - uPlayer.xz);
        float clear = pathDistance(p) - PATH_HALF_WIDTH;
        float size = mix(0.02, 0.036, aSeed.z) * (1.0 - smoothstep(uTile * 0.38, uTile * 0.49, reach));
        // Petals gather at the edges of the path, under the bushes that dropped them.
        float gather = mix(smoothstep(-1.2, -0.1, clear), 1.0, aFall);
        if (aSeed.w > 0.12 + gather) size = 0.0;
        if (size <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }

        vec3 axis = normalize(vec3(aSeed.x - 0.5, 0.35, aSeed.y - 0.5));
        mat3 rot = aFall > 0.5
          ? rotation(axis, uTime * uWind * (1.4 + aSeed.z * 1.5) + aSeed.w * 6.0)
          : rotation(normalize(vec3(aSeed.x - 0.5, 2.5, aSeed.y - 0.5)), aSeed.w * 40.0);
        float h = heightAt(p) + mix(0.012 + 0.02 * aSeed.z, top * (1.0 - down), aFall);
        vec3 world = vec3(p.x, h, p.y) + rot * position * size;
        vNormalW = rot * normal;
        vWorld = world;
        vec2 from = p + (aSeed.zw - 0.5) * 7.0;
        vColor = varietyColor(from) * (0.8 + 0.25 * aSeed.x);
        // Some of those on the ground have been there for days.
        vColor = mix(vColor, vec3(0.2, 0.11, 0.05), (1.0 - aFall) * smoothstep(0.55, 1.0, aSeed.x) * 0.7);
        vShade = cloudShade(p) * mix(mix(0.6, 0.2, smoothstep(-0.8, 0.3, clear)), 1.0, aFall);
        vAt = position.xz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      ${UNIFORMS_GLSL}
      ${HAZE_GLSL}
      ${LIGHT_GLSL}
      ${DEVELOP_GLSL}
      uniform sampler2D uPetal;
      varying float vShade;
      varying vec2 vAt;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      void main() {
        vec3 n = normalize(vNormalW) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 color = lightFoliage(vColor * texture2D(uPetal, vAt + 0.5).r * 1.16, n, normalize(cameraPosition - vWorld), 0.85, vShade, 0.8, 0.6, 1.0, 0.5);
        gl_FragColor = vec4(applyHaze(color, vWorld), 1.0);
        ${OUTPUT_GLSL}
      }
    `,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}
