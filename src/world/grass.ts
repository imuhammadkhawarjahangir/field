import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
} from 'three';
import { between, random } from '../plants/random';
import {
  FOLIAGE_LIGHT_GLSL,
  HAZE_GLSL,
  NOISE_GLSL,
  OUTPUT_GLSL,
  SHADOW_PARS_FRAGMENT,
  SHADOW_PARS_VERTEX,
  UNIFORMS_GLSL,
  WIND_GLSL,
} from '../shaders/common';
import { TERRAIN_GLSL } from './terrain';
import { shared } from './uniforms';

const BLADES = 5;

/**
 * Grass on the paths and at their edges. The tufts live on a square tile that
 * wraps around the visitor, so a fixed number of them covers any distance.
 */
export function createGrass(tufts: number, tile: number): Mesh {
  const r = random(1207);
  const geometry = new InstancedBufferGeometry();
  const positions: number[] = [];
  const blades: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < BLADES; i++) {
    const a = r() * Math.PI * 2;
    const ox = between(r, -0.075, 0.075);
    const oz = between(r, -0.075, 0.075);
    const width = between(r, 0.0045, 0.0075);
    const lean = between(r, 0.15, 0.6);
    const tall = between(r, 0.6, 1.1);
    const base = positions.length / 3;
    for (const [t, w] of [[0, 1], [0.5, 0.8], [1, 0]] as const) {
      for (const side of w === 0 ? [0] : [-1, 1]) {
        positions.push(
          ox - Math.sin(a) * width * w * side,
          t * tall,
          oz + Math.cos(a) * width * w * side,
        );
        blades.push(Math.cos(a) * lean * t * t, Math.sin(a) * lean * t * t, t);
      }
    }
    indices.push(base, base + 1, base + 3, base, base + 3, base + 2, base + 2, base + 3, base + 4);
  }
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(positions.length), 3));
  geometry.setAttribute('aBlade', new BufferAttribute(new Float32Array(blades), 3));
  geometry.setIndex(indices);
  const seeds = new Float32Array(tufts * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = tufts;

  const material = new ShaderMaterial({
    side: DoubleSide,
    lights: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.lights),
      ...shared,
      uTile: { value: tile },
    },
    vertexShader: /* glsl */ `
      ${SHADOW_PARS_VERTEX}
      ${UNIFORMS_GLSL}
      ${TERRAIN_GLSL}
      ${NOISE_GLSL}
      ${WIND_GLSL}
      attribute vec3 aBlade;
      attribute vec4 aSeed;
      uniform float uTile;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying float vTip;
      void main() {
        vec2 local = aSeed.xy * uTile;
        vec2 p = local + floor((uPlayer.xz - local) / uTile + 0.5) * uTile;
        float reach = length(p - uPlayer.xz);
        float clear = pathDistance(p) - PATH_HALF_WIDTH;
        float patchy = valueNoise(p * 1.3);
        // Short where feet fall, tallest along the verge, thin under the roses.
        float tread = smoothstep(-1.15, -0.25, clear + (patchy - 0.5) * 0.5);
        float under = smoothstep(0.35, 1.1, clear);
        float tall = mix(0.034, 0.15, tread) * mix(1.0, 0.75, under) * (0.65 + 0.7 * aSeed.z);
        float keep = mix(mix(0.62, 1.0, tread), 0.35, under);
        tall *= 1.0 - smoothstep(uTile * 0.34, uTile * 0.49, reach);
        if (aSeed.w > keep || tall < 0.004) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }

        float turn = aSeed.z * 40.0;
        mat2 rot = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
        vec2 bend = rot * aBlade.xy * tall;
        vec3 world = vec3(p.x, heightAt(p) - 0.005, p.y);
        world.xz += rot * position.xz + bend;
        world.y += position.y * tall;
        world.xz += windLean(p, aSeed.z) * aBlade.z * aBlade.z * tall * 5.0;
        vec2 away = world.xz - uPlayer.xz;
        float press = smoothstep(0.45, 0.1, length(away)) * aBlade.z;
        world.y -= press * tall * 0.7;

        vNormalW = normalize(vec3(bend.x, tall, bend.y) + groundNormal(p));
        vTip = aBlade.z;
        vWorld = world;
        vec3 green = mix(vec3(0.07, 0.13, 0.025), vec3(0.16, 0.2, 0.05), patchy * 0.7 + aSeed.z * 0.35);
        vColor = mix(green, vec3(0.27, 0.25, 0.1), step(0.93, aSeed.z) * 0.5);
        vec4 worldPosition = vec4(world, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        vec3 transformedNormal = mat3(viewMatrix) * vNormalW;
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${SHADOW_PARS_FRAGMENT.replace('#include <common>', `#include <common>\n${UNIFORMS_GLSL}`)}
      ${HAZE_GLSL}
      ${FOLIAGE_LIGHT_GLSL}
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying float vTip;
      void main() {
        vec3 v = normalize(cameraPosition - vWorld);
        vec3 albedo = vColor * mix(0.55, 1.15, vTip);
        vec3 color = lightFoliage(albedo, normalize(vNormalW), v, mix(0.45, 1.0, vTip), sunShadow(vWorld), 0.8, 0.04);
        gl_FragColor = vec4(applyHaze(color, vWorld), 1.0);
        ${OUTPUT_GLSL}
      }
    `,
  });
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}
