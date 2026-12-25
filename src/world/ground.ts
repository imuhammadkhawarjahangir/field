import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial, UniformsLib, UniformsUtils, type Texture } from 'three';
import {
  DEVELOP_GLSL,
  HAZE_GLSL,
  LIGHT_GLSL,
  NOISE_GLSL,
  OUTPUT_GLSL,
  SHADOW_PARS_FRAGMENT,
  SHADOW_PARS_VERTEX,
  UNIFORMS_GLSL,
} from '../shaders/common';
import { TERRAIN_GLSL } from './terrain';
import { shaderSwitches, shared } from './uniforms';

/** Photographs of the ground. Normal maps carry the height of the surface in blue. */
export interface GroundTextures {
  path: Texture;
  pathNormal: Texture;
  soil: Texture;
  soilNormal: Texture;
  turf: Texture;
  turfNormal: Texture;
}

/**
 * A disc of ground centred on the visitor, dense underfoot and coarse at the
 * horizon. Past the last bushes the surface itself rises to their height and
 * takes on the colours of the drifts, so the field carries on out of sight.
 */
export function createGround(canopyFrom: number, textures: GroundTextures): Mesh {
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
    defines: { ...shaderSwitches },
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.lights),
      ...shared,
      uCanopyFrom: { value: canopyFrom },
      uPath: { value: textures.path },
      uPathNormal: { value: textures.pathNormal },
      uSoil: { value: textures.soil },
      uSoilNormal: { value: textures.soilNormal },
      uTurf: { value: textures.turf },
      uTurfNormal: { value: textures.turfNormal },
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
      ${SHADOW_PARS_FRAGMENT}
      ${TERRAIN_GLSL}
      ${HAZE_GLSL}
      ${NOISE_GLSL}
      ${LIGHT_GLSL}
      ${DEVELOP_GLSL}
      uniform sampler2D uPath;
      uniform sampler2D uPathNormal;
      uniform sampler2D uSoil;
      uniform sampler2D uSoilNormal;
      uniform sampler2D uTurf;
      uniform sampler2D uTurfNormal;
      varying vec3 vWorld;
      varying float vCanopy;
      void main() {
        vec2 p = vWorld.xz;
        float d = distance(vWorld, cameraPosition);
        float clear = pathDistance(p) - PATH_HALF_WIDTH;
        float broad = valueNoise(p * 0.35);
        float mid = valueNoise(p * 1.3 + 7.0);

        // Turn the photographs a little against the paths so their repeats do not line up.
        vec2 q = mat2(0.94, 0.342, -0.342, 0.94) * p;
        vec2 pathUv = q / 2.3, soilUv = q.yx / 1.9, turfUv = q / 1.7;
        vec3 pathMap = texture2D(uPathNormal, pathUv).rgb;
        vec3 soilMap = texture2D(uSoilNormal, soilUv).rgb;
        vec3 turfMap = texture2D(uTurfNormal, turfUv).rgb;

        vec3 worn = texture2D(uPath, pathUv).rgb * mix(0.65, 1.0, broad);
        vec3 soil = texture2D(uSoil, soilUv).rgb * vec3(0.86, 0.94, 1.05) * mix(1.4, 2.3, mid);
        vec3 turf = texture2D(uTurf, turfUv).rgb * vec3(1.0, 1.5, 0.66) * mix(0.8, 1.5, mid);
        // Far from the modelled blades the ground has to be the colour of the grass itself.
        float blades = 1.0 - smoothstep(4.0, 11.0, d);
        turf = mix(mix(turf, vec3(0.105, 0.15, 0.036) * mix(0.7, 1.3, mid), 0.75), turf * 0.7, blades);

        // Higher parts of the lower layer show through first, as stones and roots do.
        float edge = (mid - 0.5) * 0.55 + (broad - 0.5) * 0.35;
        float grassy = smoothstep(-0.16, 0.16, clear + 0.38 + edge - (pathMap.b - 0.5) * 0.5);
        float bed = smoothstep(-0.2, 0.2, clear - 0.32 + edge * 0.5 + (soilMap.b - 0.5) * 0.5);
        vec3 albedo = mix(mix(worn, turf, grassy), soil, bed);
        vec2 slope = mix(mix(pathMap.rg, turfMap.rg, grassy), soilMap.rg, bed) * 2.0 - 1.0;
        float height = mix(mix(pathMap.b, 0.5, grassy), soilMap.b, bed);

        // Beyond the last bushes: flower heads over leaf, seen as a texture.
        if (vCanopy > 0.0) {
          float speck = smoothstep(0.35, 0.68, valueNoise(p * 2.1) * 0.55 + valueNoise(p * 0.6 + 9.0) * 0.45);
          vec2 wander = (vec2(valueNoise(p * 0.31), valueNoise(p * 0.31 + 40.0)) - 0.5) * 16.0;
          vec3 canopy = mix(vec3(0.04, 0.07, 0.02), varietyColor(p + wander) * 0.62, 0.16 + 0.5 * speck);
          canopy = mix(vec3(0.09, 0.13, 0.035), canopy, smoothstep(-0.2, 0.8, clear));
          albedo = mix(albedo, canopy, vCanopy);
        }

        vec3 n = groundNormal(p);
        slope *= (1.0 - vCanopy) * mix(1.1, 0.4, smoothstep(6.0, 30.0, d));
        vec3 bent = normalize(n + vec3(slope.x, 0.0, -slope.y) * 0.9);
        float open = mix(1.0, 0.45, smoothstep(-0.25, 0.75, clear));
        float ao = mix(open * mix(0.55, 1.0, height), 0.8, vCanopy);
        float ndl = max(dot(bent, uSunDir), 0.0);
        ndl = mix(ndl, 0.35 + 0.45 * ndl, vCanopy);
        float estimate = mix(mix(0.42, 0.12, smoothstep(-0.6, 0.5, clear)), 0.8, vCanopy);
        vec3 light = uSunColor * ndl * sunShadow(vWorld, estimate) * cloudShade(p) * mix(ao, 1.0, 0.4)
          + ambientLight(bent) * bouncedOcclusion(ao, albedo);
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
