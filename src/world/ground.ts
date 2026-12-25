import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, UniformsLib, UniformsUtils } from 'three';
import {
  HAZE_GLSL,
  NOISE_GLSL,
  OUTPUT_GLSL,
  SHADOW_PARS_FRAGMENT,
  SHADOW_PARS_VERTEX,
  UNIFORMS_GLSL,
} from '../shaders/common';
import { TERRAIN_GLSL } from './terrain';
import { shared } from './uniforms';

/**
 * A disc of ground centred on the visitor, dense underfoot and coarse at the
 * horizon. Past the last bushes the surface itself rises to their height and
 * takes on the colours of the drifts, so the field carries on out of sight.
 */
export function createGround(canopyFrom: number): Mesh {
  const rings = 110;
  const sectors = 144;
  const reach = 720;
  const positions = [0, 0, 0];
  const indices: number[] = [];
  for (let i = 1; i <= rings; i++) {
    const t = i / rings;
    const radius = 34 * t + (reach - 34) * Math.pow(t, 3.6);
    for (let j = 0; j < sectors; j++) {
      const a = (j / sectors) * Math.PI * 2;
      positions.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    }
  }
  const at = (ring: number, sector: number) => (ring === 0 ? 0 : 1 + (ring - 1) * sectors + (sector % sectors));
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < sectors; j++) {
      if (i > 0) indices.push(at(i, j), at(i, j + 1), at(i + 1, j + 1));
      indices.push(at(i, j), at(i + 1, j + 1), at(i + 1, j));
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(positions.length), 3));
  geometry.setIndex(indices);

  const material = new ShaderMaterial({
    lights: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.lights),
      ...shared,
      uCanopyFrom: { value: canopyFrom },
    },
    vertexShader: /* glsl */ `
      ${SHADOW_PARS_VERTEX}
      ${UNIFORMS_GLSL}
      ${TERRAIN_GLSL}
      uniform float uCanopyFrom;
      varying vec3 vWorld;
      varying float vCanopy;
      void main() {
        vec2 p = position.xz + uPlayer.xz;
        vCanopy = smoothstep(uCanopyFrom, uCanopyFrom + 22.0, length(position.xz));
        vec3 world = vec3(p.x, heightAt(p) + vCanopy * 0.55, p.y);
        vWorld = world;
        vec4 worldPosition = vec4(world, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        vec3 transformedNormal = mat3(viewMatrix) * groundNormal(p);
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${SHADOW_PARS_FRAGMENT.replace('#include <common>', `#include <common>\n${UNIFORMS_GLSL}`)}
      ${TERRAIN_GLSL}
      ${HAZE_GLSL}
      ${NOISE_GLSL}
      varying vec3 vWorld;
      varying float vCanopy;
      void main() {
        vec2 p = vWorld.xz;
        float clear = pathDistance(p) - PATH_HALF_WIDTH;
        float d = distance(vWorld, cameraPosition);
        float coarse = valueNoise(p * 0.9) * 0.65 + valueNoise(p * 2.3) * 0.35;
        float fine = d < 45.0 ? mix(fbm(p * 7.0), 0.5, smoothstep(20.0, 45.0, d)) : 0.5;
        if (d < 9.0) fine = mix(fine, valueNoise(p * 46.0) * 0.6 + valueNoise(p * 97.0) * 0.4, 0.55 * (1.0 - smoothstep(3.0, 9.0, d)));
        float rough = (fine - 0.5) * 0.5 + (coarse - 0.5) * 0.6;

        vec3 grass = mix(vec3(0.05, 0.085, 0.02), vec3(0.13, 0.17, 0.045), fine * 0.6 + coarse * 0.5);
        // Under the modelled grass the turf is darker, so the blades stand out.
        grass *= mix(0.42, 1.0, smoothstep(5.0, 9.0, d)) * mix(0.7, 1.3, fine);
        vec3 worn = mix(vec3(0.12, 0.088, 0.05), vec3(0.27, 0.215, 0.14), fine);
        float tread = smoothstep(-0.35, -1.0, clear + rough * 0.9);
        vec3 path = mix(grass, worn, tread * 0.7);
        vec3 soil = mix(vec3(0.032, 0.03, 0.014), vec3(0.05, 0.062, 0.02), fine);
        float bed = smoothstep(0.0, 0.55, clear + rough * 0.35);
        vec3 albedo = mix(path, soil, bed);

        // Beyond the last bushes: flower heads over leaf, seen as a texture.
        if (vCanopy > 0.0) {
          float speck = smoothstep(0.35, 0.65, valueNoise(p * 1.7) * 0.5 + valueNoise(p * 0.45 + 9.0) * 0.5);
          vec3 leaf = vec3(0.045, 0.08, 0.024);
          vec3 canopy = mix(leaf, varietyColor(p + (vec2(valueNoise(p * 0.31), valueNoise(p * 0.31 + 40.0)) - 0.5) * 16.0) * 0.55, 0.22 + 0.42 * speck);
          canopy = mix(grass * 0.8, canopy, smoothstep(-0.2, 0.8, clear));
          albedo = mix(albedo, canopy, vCanopy);
        }

        vec3 n = groundNormal(p);
        n = normalize(n + vec3(fine - 0.5, 0.0, valueNoise(p * 9.0 + 4.0) - 0.5) * 0.35 * (1.0 - vCanopy));
        float ao = mix(mix(1.0, 0.42, smoothstep(-0.1, 0.8, clear)), 0.85, vCanopy);
        float ndl = max(dot(n, uSunDir), 0.0);
        ndl = mix(ndl, 0.5 + 0.5 * ndl, vCanopy * 0.75);
        vec3 light = uSunColor * ndl * sunShadow(vWorld) * mix(ao, 1.0, 0.3)
          + mix(uGroundLight, uSkyLight, n.y * 0.5 + 0.5) * ao;
        gl_FragColor = vec4(applyHaze(albedo * light, vWorld), 1.0);
        ${OUTPUT_GLSL}
      }
    `,
  });
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  return mesh;
}
