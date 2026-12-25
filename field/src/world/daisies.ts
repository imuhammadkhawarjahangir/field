import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from 'three';
import { random } from '../plants/random';
import { DEVELOP_GLSL, HAZE_GLSL, LIGHT_GLSL, NOISE_GLSL, OUTPUT_GLSL, UNIFORMS_GLSL, WIND_GLSL } from '../shaders/common';
import { TERRAIN_GLSL } from './terrain';
import { shaderSwitches, shared } from './uniforms';

/** Daisies, buttercups and small violet flowers scattered through the grass beside the paths. */
export function createDaisies(count: number, tile: number): Mesh {
  const r = random(616);
  const positions: number[] = [];
  const kinds: number[] = []; // 0 stem, 1 petal, 2 heart; and height up the stem
  const indices: number[] = [];
  const add = (x: number, y: number, z: number, kind: number) => {
    positions.push(x, y, z);
    kinds.push(kind);
    return positions.length / 3 - 1;
  };
  // Stem of height 1, scaled per flower. The head is drawn around its top at its true size.
  const w = 0.0016;
  indices.push(add(-w, 0, 0, 0), add(w, 0, 0, 0), add(0, 1, 0, 0));
  const rays = 13;
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2;
    const half = 0.2;
    const lift = i % 2 ? 0.05 : -0.02;
    const at = (radius: number, da: number, y: number) => add(Math.cos(a + da) * radius, y, Math.sin(a + da) * radius, 1);
    const root = at(0.16, 0, 0);
    const left = at(0.74, -half, 0.06 + lift);
    const right = at(0.74, half, 0.06 + lift);
    const tip = at(1, 0, 0.02 + lift);
    indices.push(root, left, tip, root, tip, right);
  }
  const top = add(0, 0.17, 0, 2);
  const ring = Array.from({ length: 8 }, (_, i) => add(Math.cos((i / 8) * 6.2832) * 0.27, 0.05, Math.sin((i / 8) * 6.2832) * 0.27, 2));
  ring.forEach((v, i) => indices.push(top, ring[(i + 1) % 8], v));

  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('aKind', new BufferAttribute(new Float32Array(kinds), 1));
  geometry.setIndex(indices);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < seeds.length; i++) seeds[i] = r();
  geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
  geometry.instanceCount = count;

  const material = new ShaderMaterial({
    side: DoubleSide,
    defines: { ...shaderSwitches },
    uniforms: { ...shared, uTile: { value: tile } },
    vertexShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      ${WIND_GLSL}
      ${TERRAIN_GLSL}
      attribute float aKind;
      attribute vec4 aSeed;
      uniform float uTile;
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying float vShade;
      varying float vThin;
      void main() {
        vec2 local = aSeed.xy * uTile;
        vec2 p = local + floor((uPlayer.xz - local) / uTile + 0.5) * uTile;
        float reach = length(p - uPlayer.xz);
        float clear = pathDistance(p) - PATH_HALF_WIDTH;
        // In the verge, gathered into loose patches.
        float patchy = smoothstep(0.3, 0.58, valueNoise(p * 0.55 + 3.0) * 0.7 + valueNoise(p * 1.9) * 0.3);
        float verge = smoothstep(-0.72, -0.4, clear) * (1.0 - smoothstep(0.25, 0.6, clear));
        float grow = 1.0 - smoothstep(uTile * 0.36, uTile * 0.48, reach);
        if (aSeed.w > patchy * verge || grow <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }

        float kind = fract(aSeed.z * 7.13 + floor(valueNoise(p * 0.23 + 8.0) * 5.0) * 0.21);
        bool butter = kind > 0.8;
        bool violet = kind > 0.62 && !butter;
        float size = (butter ? 0.018 : violet ? 0.017 : 0.031) * (0.8 + 0.45 * aSeed.z) * grow;
        float tall = mix(0.12, 0.26, fract(aSeed.z * 3.7)) * grow;
        float turn = aSeed.w * 90.0;
        mat2 rot = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
        vec2 lean = windLean(p, aSeed.z) * tall * 3.5 + (aSeed.xy - 0.5) * 0.09;
        vec2 away = p - uPlayer.xz;
        float press = smoothstep(0.5, 0.1, length(away));
        vec3 base = vec3(p.x, heightAt(p), p.y);
        vec3 head = base + vec3(lean.x, tall * (1.0 - press * 0.6), lean.y);
        // Heads face up, nod to every side, and turn slightly to whoever is looking.
        vec3 look = normalize(cameraPosition - head) * vec3(0.55, 0.0, 0.55);
        vec3 up = normalize(vec3(0.0, 1.0, 0.0) + look + vec3(aSeed.x - 0.5, 0.0, aSeed.y - 0.5) * 0.9);
        vec3 side = normalize(cross(up, vec3(0.0, 0.0, 1.0)));
        vec3 forward = cross(side, up);
        vec3 world;
        if (aKind < 0.5) {
          world = mix(base, head, position.y) + vec3(position.x, 0.0, 0.0);
          vNormalW = vec3(0.0, 1.0, 0.0);
          vColor = vec3(0.09, 0.15, 0.04) * mix(0.5, 1.0, position.y);
        } else {
          vec2 q = rot * position.xz;
          world = head + (side * q.x + up * position.y + forward * q.y) * size;
          vNormalW = normalize(up + (side * q.x + forward * q.y) * 0.35);
          vec3 petal = butter ? vec3(0.85, 0.6, 0.03) : violet ? vec3(0.3, 0.22, 0.68) : vec3(0.86, 0.86, 0.82);
          vColor = aKind < 1.5 ? petal * mix(0.78, 1.0, length(position.xz)) : vec3(0.78, 0.47, 0.03);
        }
        vThin = aKind < 1.5 ? 0.7 : 0.1;
        vWorld = world;
        vShade = cloudShade(p) * mix(0.85, 0.45, smoothstep(-0.2, 0.5, clear));
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      ${UNIFORMS_GLSL}
      ${HAZE_GLSL}
      ${LIGHT_GLSL}
      ${DEVELOP_GLSL}
      varying vec3 vWorld;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying float vShade;
      varying float vThin;
      void main() {
        vec3 color = lightFoliage(vColor, normalize(vNormalW), normalize(cameraPosition - vWorld), 0.92, vShade, vThin, 0.7, 0.4, 0.0);
        gl_FragColor = vec4(applyHaze(color, vWorld), 1.0);
        ${OUTPUT_GLSL}
      }
    `,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}
