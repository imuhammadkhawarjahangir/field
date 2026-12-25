import { DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils, Vector4, type InstancedMesh, type Texture } from 'three';
import {
  DITHER_GLSL,
  FOLIAGE_LIGHT_GLSL,
  HAZE_GLSL,
  OUTPUT_GLSL,
  SHADOW_PARS_FRAGMENT,
  SHADOW_PARS_VERTEX,
  UNIFORMS_GLSL,
  WIND_GLSL,
} from '../shaders/common';
import { shared } from '../world/uniforms';

/**
 * Distances over which a level of detail fades in and back out:
 * [in start, in end, out start, out end], in metres from the visitor.
 */
export type Window4 = [number, number, number, number];

const PLACE_GLSL = /* glsl */ `
attribute vec3 aColor;
attribute vec4 aData; // petal, ao, flex, thin
uniform vec4 uLod;

/** World position of this vertex after wind, and after the visitor brushes past. */
vec3 placeVertex(vec3 origin) {
  vec3 world = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
  float flex = aData.z;
  float phase = fract(origin.x * 0.37 + origin.z * 0.73);
  vec2 lean = windLean(origin.xz, phase) * flex * flex;
  float flutter = sin(uTime * 4.3 + phase * 40.0 + world.x * 9.0 + world.z * 7.0) * 0.005 * uWind * flex;
  world.xz += lean + flutter;
  world.y -= dot(lean, lean) * 0.6;
  vec2 away = world.xz - uPlayer.xz;
  float gap = length(away);
  float push = smoothstep(1.05, 0.1, gap) * min(flex, 1.0);
  world.xz += away / max(gap, 0.05) * push * 0.6;
  world.y -= push * 0.32 * flex;
  return world;
}
`;

export function plantMaterial(lod: Window4): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    lights: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.lights),
      ...shared,
      uLod: { value: new Vector4(...lod) },
    },
    vertexShader: /* glsl */ `
      ${SHADOW_PARS_VERTEX}
      ${UNIFORMS_GLSL}
      ${WIND_GLSL}
      ${PLACE_GLSL}
      varying vec3 vColor;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec3 vInfo; // petal, ao, thin
      varying vec2 vFade;
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        float d = distance(origin.xz, uPlayer.xz);
        vFade = vec2(smoothstep(uLod.x, uLod.y, d), 1.0 - smoothstep(uLod.z, uLod.w, d));
        if (min(vFade.x, vFade.y) <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }

        vec3 world = placeVertex(origin);
        vNormalW = normalize(mat3(instanceMatrix) * normal);
        vWorld = world;
        vInfo = vec3(aData.x, aData.y, aData.w);
        // Petals deepen in colour towards the heart as well as darkening.
        vec3 tint = instanceColor;
        vec3 petal = mix(tint * tint * 0.7, tint * 1.04, aColor.r) * mix(0.55, 1.0, aColor.r);
        vColor = mix(aColor, petal, aData.x);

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
      ${DITHER_GLSL}
      varying vec3 vColor;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec3 vInfo;
      varying vec2 vFade;
      void main() {
        float noise = ditherNoise();
        if (vFade.x < 1.0 && 1.0 - noise > vFade.x) discard;
        if (vFade.y < 1.0 && noise > vFade.y) discard;
        vec3 n = normalize(vNormalW) * (gl_FrontFacing ? 1.0 : -1.0);
        vec3 v = normalize(cameraPosition - vWorld);
        float gloss = mix(0.16, 0.03, vInfo.x);
        vec3 color = lightFoliage(vColor, n, v, vInfo.y, sunShadow(vWorld), vInfo.z, gloss);
        gl_FragColor = vec4(applyHaze(color, vWorld), 1.0);
        ${OUTPUT_GLSL}
      }
    `,
  });
}

/** Writes plants into the sun's shadow map, moving exactly as the visible ones do. */
export function plantDepthMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...shared, uLod: { value: new Vector4() } },
    vertexShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${WIND_GLSL}
      ${PLACE_GLSL}
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        if (distance(origin.xz, uPlayer.xz) > uShadowRadius + 6.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        gl_Position = projectionMatrix * viewMatrix * vec4(placeVertex(origin), 1.0);
      }
    `,
    fragmentShader: /* glsl */ `void main() { gl_FragColor = vec4(1.0); }`,
  });
}

/** Mature leaf colour that the impostor atlas stores leaf brightness against. */
export const IMPOSTOR_LEAF = [0.055, 0.11, 0.028] as const;

/** Bushes in the distance: one card each, textured from a render of the real model. */
export function distantBushMaterial(atlas: Texture, variants: number, lod: Window4): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    alphaToCoverage: true,
    uniforms: { ...shared, uAtlas: { value: atlas }, uLod: { value: new Vector4(...lod) } },
    vertexShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${WIND_GLSL}
      attribute float aVariant;
      uniform vec4 uLod;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vWorld;
      varying vec3 vRight;
      varying vec3 vToEye;
      varying vec2 vFade;
      varying vec2 vCard;
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        vec2 toEye = cameraPosition.xz - origin.xz;
        float d = length(origin.xz - uPlayer.xz);
        vFade = vec2(smoothstep(uLod.x, uLod.y, d), 1.0 - smoothstep(uLod.z, uLod.w, d));
        if (min(vFade.x, vFade.y) <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        float scale = length(instanceMatrix[1].xyz);
        // Far off, half the bushes shrink away and the rest widen to fill the gaps.
        float sparse = smoothstep(40.0, 85.0, d);
        float pick = fract(origin.x * 3.71 + origin.z * 5.93);
        scale *= pick < 0.5 ? 1.0 - smoothstep(pick * 1.6, pick * 1.6 + 0.2, sparse) : 1.0 + 0.3 * sparse;
        if (scale <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        vToEye = normalize(vec3(toEye.x, 0.001, toEye.y));
        vRight = vec3(vToEye.z, 0.0, -vToEye.x);
        float flip = fract(origin.x * 7.31 + origin.z * 3.17) < 0.5 ? -1.0 : 1.0;
        vCard = vec2(position.x * 2.0, position.y);
        vec3 world = origin + (vRight * position.x + vec3(0.0, position.y - 0.05, 0.0)) * scale * IMPOSTOR_SIZE;
        float phase = fract(origin.x * 0.37 + origin.z * 0.73);
        world.xz += windLean(origin.xz, phase) * position.y * position.y;
        vWorld = world;
        vTint = instanceColor;
        vUv = vec2((aVariant + 0.5 + position.x * flip) / VARIANTS, position.y);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      ${UNIFORMS_GLSL}
      ${HAZE_GLSL}
      ${FOLIAGE_LIGHT_GLSL}
      ${DITHER_GLSL}
      uniform sampler2D uAtlas;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vWorld;
      varying vec3 vRight;
      varying vec3 vToEye;
      varying vec2 vFade;
      varying vec2 vCard;
      void main() {
        float noise = ditherNoise();
        if (vFade.x < 1.0 && 1.0 - noise > vFade.x) discard;
        if (vFade.y < 1.0 && noise > vFade.y) discard;
        vec4 t = texture2D(uAtlas, vUv);
        // Smaller mip levels average the silhouette away, so give some of it back.
        vec2 texel = vUv * vec2(textureSize(uAtlas, 0));
        float level = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
        float alpha = t.a * (1.0 + level * 0.22);
        alpha = clamp((alpha - 0.5) / max(fwidth(alpha), 1e-3) + 0.5, 0.0, 1.0);
        if (alpha < 0.02) discard;
        vec3 s = t.rgb / max(t.a, 0.05);
        float petal = s.r / max(s.r + s.g, 1e-3);
        vec3 bloom = mix(vTint * vTint * 0.7, vTint * 1.04, clamp(s.r, 0.0, 1.0)) * s.r;
        vec3 albedo = bloom + vec3(IMPOSTOR_LEAF_R, IMPOSTOR_LEAF_G, IMPOSTOR_LEAF_B) * s.g * 2.0;
        vec3 n = normalize(vRight * vCard.x * 0.7 + vToEye * 0.45 + vec3(0.0, 0.35 + vCard.y * 0.6, 0.0));
        vec3 v = normalize(cameraPosition - vWorld);
        vec3 color = lightFoliage(albedo, n, v, s.b, 0.8, mix(0.45, 0.7, petal), 0.0);
        gl_FragColor = vec4(applyHaze(color, vWorld), alpha);
        ${OUTPUT_GLSL}
      }
    `,
    defines: {
      VARIANTS: variants.toFixed(1),
      IMPOSTOR_SIZE: IMPOSTOR_SIZE.toFixed(3),
      IMPOSTOR_LEAF_R: IMPOSTOR_LEAF[0].toFixed(4),
      IMPOSTOR_LEAF_G: IMPOSTOR_LEAF[1].toFixed(4),
      IMPOSTOR_LEAF_B: IMPOSTOR_LEAF[2].toFixed(4),
    },
  });
}

/** Width and height in metres of the square each bush is photographed in. */
export const IMPOSTOR_SIZE = 1.56;

/** Makes a mesh appear in the shadow map and nowhere else. */
export function castOnly(mesh: InstancedMesh, depth: ShaderMaterial): void {
  mesh.castShadow = true;
  mesh.customDepthMaterial = depth;
  let casting = 0;
  mesh.onBeforeRender = () => {
    casting = mesh.count;
    mesh.count = 0;
  };
  mesh.onAfterRender = () => {
    mesh.count = casting;
  };
}
