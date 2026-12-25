import { DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils, Vector4, type InstancedMesh, type Texture } from 'three';
import {
  DEVELOP_GLSL,
  FADE_GLSL,
  HAZE_GLSL,
  LIGHT_GLSL,
  NOISE_GLSL,
  OUTPUT_GLSL,
  SHADOW_PARS_FRAGMENT,
  SHADOW_PARS_VERTEX,
  UNIFORMS_GLSL,
  WIND_GLSL,
} from '../shaders/common';
import { shaderSwitches, shared } from '../world/uniforms';

/**
 * Distances over which a level of detail fades in and back out:
 * [in start, in end, out start, out end], in metres from the visitor. A model
 * only starts to fade out once the next one is fully there, so no gap opens.
 */
export type Window4 = [number, number, number, number];

const PLACE_GLSL = /* glsl */ `
attribute vec3 aColor;
attribute vec3 aData; // ao, flex, thin
attribute vec3 aSurface; // u, v, kind
uniform vec4 uLod;

/** World position of this vertex after wind, and after the visitor brushes past. */
vec3 placeVertex(vec3 origin) {
  vec3 world = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
  float flex = aData.y;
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

/**
 * Reads the surface textures. The kind of surface never changes within a
 * triangle, so it is safe to branch on it around a texture lookup. Leaves are cut out of their photograph; petals
 * pale towards the base and brown at the rim as they age.
 */
const SURFACE_GLSL = /* glsl */ `
uniform sampler2D uLeaf;
uniform sampler2D uLeafNormal;
uniform sampler2D uPetal;
uniform sampler2D uBark;
uniform sampler2D uBarkNormal;

float leafCover(vec2 uv) {
  // Smaller mip levels average the outline away, so give some of it back.
  vec2 texel = uv * vec2(textureSize(uLeafNormal, 0));
  float level = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
  return texture2D(uLeafNormal, uv).b * (1.0 + level * 0.2);
}
float cutOut(float cover) {
  return clamp((cover - 0.5) / max(fwidth(cover), 1e-3) + 0.5, 0.0, 1.0);
}
vec3 petalColor(vec3 color, float tone, vec2 uv, float age) {
  // Veins and blotches are deeper in colour, not just darker.
  float spot = tone * 1.16;
  color = pow(color, vec3(1.0 + (1.0 - spot) * 1.1)) * spot * spot;
  color = mix(color, mix(color, vec3(0.9, 0.82, 0.5), 0.55), smoothstep(0.34, 0.02, uv.y));
  if (age < 0.0) {
    float tip = smoothstep(0.5, 1.02, uv.y + abs(uv.x - 0.5) * 0.35 + (tone - 0.86) * 0.8);
    return mix(color, vec3(0.78, 0.075, 0.2) * dot(color, vec3(0.36)), tip * 0.88);
  }
  float rim = smoothstep(0.62, 1.0, uv.y + (tone - 0.86) * 1.4 + abs(uv.x - 0.5) * 0.24);
  return mix(color, color * vec3(0.62, 0.42, 0.26) + vec3(0.03, 0.018, 0.006), age * rim * 0.75);
}
`;

export function plantMaterial(lod: Window4): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    lights: true,
    alphaToCoverage: true,
    defines: { ...shaderSwitches },
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.lights),
      ...shared,
      uLod: { value: new Vector4(...lod) },
    },
    vertexShader: /* glsl */ `
      ${SHADOW_PARS_VERTEX}
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      ${WIND_GLSL}
      ${PLACE_GLSL}
      varying vec3 vColor;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec4 vInfo; // ao, thin, cloud shade, petal age
      varying vec3 vSurface;
      varying vec2 vFade;
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        float d = distance(origin.xz, uPlayer.xz);
        vFade = vec2(smoothstep(uLod.x, uLod.y, d), 1.0 - smoothstep(uLod.z, uLod.w, d));
        if (min(vFade.x, vFade.y) <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }

        vec3 world = placeVertex(origin);
        vNormalW = normalize(mat3(instanceMatrix) * normal);
        vWorld = world;
        vSurface = aSurface;
        vInfo = vec4(aData.x, aData.z, cloudShade(origin.xz), aColor.g);
        vColor = aColor;
        if (aSurface.z > 0.5 && aSurface.z < 1.5) {
          // Petals deepen in colour towards the heart as well as darkening.
          float hue = fract(aColor.b + origin.x * 0.31 + origin.z * 0.17) - 0.5;
          vec3 tint = instanceColor * (1.0 + hue * vec3(0.12, 0.26, 0.22));
          // Even the deepest red petal reflects a little of every colour.
          tint = tint * 0.82 + 0.012;
          vColor = mix(tint * tint * 0.75, tint, aColor.r) * mix(0.6, 1.0, aColor.r);
        }

        vec4 worldPosition = vec4(world, 1.0);
        vec4 mvPosition = viewMatrix * worldPosition;
        vec3 transformedNormal = mat3(viewMatrix) * vNormalW;
        gl_Position = projectionMatrix * mvPosition;
        #include <shadowmap_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      ${SHADOW_PARS_FRAGMENT}
      ${HAZE_GLSL}
      ${LIGHT_GLSL}
      ${FADE_GLSL}
      ${SURFACE_GLSL}
      ${DEVELOP_GLSL}
      varying vec3 vColor;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec4 vInfo;
      varying vec3 vSurface;
      varying vec2 vFade;
      void main() {

        vec2 uv = vSurface.xy;
        int kind = int(vSurface.z + 0.5);
        float cover = 1.0;
        if (kind == 2) cover = leafCover(uv);
        float alpha = fadeCover(cutOut(cover), vFade);
        if (alpha < 0.02) discard;

        float face = gl_FrontFacing ? 1.0 : -1.0;
        vec3 n = normalize(vNormalW) * face;
        vec3 albedo = max(vColor, 0.0);
        float rough = 0.7;
        float velvet = 0.0;
        vec2 slope = vec2(0.0);
        if (kind == 1) {
          vec3 map = texture2D(uPetal, uv).rgb;
          albedo = petalColor(albedo, map.r, uv, vInfo.w);
          slope = (map.gb * 2.0 - 1.0) * 1.7;
          rough = 0.62;
          velvet = 1.0;
        } else if (kind == 2) {
          albedo *= texture2D(uLeaf, uv).rgb;
          // The underside of a rose leaf is paler and matt.
          albedo = face > 0.0 ? albedo : mix(albedo, vec3(dot(albedo, vec3(0.4))), 0.35) * 1.25;
          rough = face > 0.0 ? 0.42 : 0.75;
          #ifdef FINE
            slope = (texture2D(uLeafNormal, uv).rg * 2.0 - 1.0) * 1.1;
          #endif
        } else if (kind == 3) {
          albedo *= texture2D(uBark, uv).rgb;
          rough = 0.85;
          #ifdef FINE
            slope = (texture2D(uBarkNormal, uv).rg * 2.0 - 1.0) * 1.4;
          #endif
        }
        #ifdef FINE
          float near = 1.0 - smoothstep(5.0, 24.0, distance(cameraPosition, vWorld));
          n = bendNormal(n, vWorld, uv, slope * face * near);
        #endif

        vec3 v = cameraPosition - vWorld;
        float d = length(v);
        v /= d;
        rough = mix(rough, 0.9, smoothstep(3.0, 22.0, d));
        float sun = sunShadow(vWorld, mix(0.22, 0.95, clamp(vInfo.x * vInfo.x, 0.0, 1.0))) * vInfo.z;
        vec3 color = lightFoliage(albedo, n, v, vInfo.x, sun, vInfo.y, rough, velvet, 1.0 - smoothstep(4.0, 18.0, d));
        gl_FragColor = vec4(applyHaze(color, vWorld), alpha);
        ${OUTPUT_GLSL}
      }
    `,
  });
}

/** Writes plants into the sun's shadow map, moving exactly as the visible ones do. */
export function plantDepthMaterial(lod: Window4): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    uniforms: { ...shared, uLod: { value: new Vector4(...lod) } },
    vertexShader: /* glsl */ `
      #include <common>
      ${UNIFORMS_GLSL}
      ${WIND_GLSL}
      ${PLACE_GLSL}
      varying vec3 vSurface;
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        float d = distance(origin.xz, uPlayer.xz);
        if (d < uLod.x || d > uLod.w) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        vSurface = aSurface;
        gl_Position = projectionMatrix * viewMatrix * vec4(placeVertex(origin), 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uLeafNormal;
      varying vec3 vSurface;
      void main() {
        float cover = texture2D(uLeafNormal, vSurface.xy).b;
        if (vSurface.z > 1.5 && vSurface.z < 2.5 && cover < 0.4) discard;
        gl_FragColor = vec4(1.0);
      }
    `,
  });
}

/** Leaf colour that the impostor atlas stores leaf brightness against. */
const IMPOSTOR_LEAF = [0.075, 0.135, 0.028] as const;
const leafMean = (IMPOSTOR_LEAF[0] + IMPOSTOR_LEAF[1] + IMPOSTOR_LEAF[2]) / 3;

/** Width and height in metres of the square each bush is photographed in. */
export const IMPOSTOR_SIZE = 1.56;
/** How many plants stand side by side in the picture they are taken from. */
export const IMPOSTOR_COLUMNS = 4;
/** Height of a row there, with clear air at the top so the small copies do not run into the row above. */
export const IMPOSTOR_ROW = 1.3;

/**
 * Photographs a bush for use far away. The first picture holds petal brightness,
 * leaf brightness and sky visibility; the second which way each point faces.
 */
export function impostorMaterial(facing: boolean): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    defines: facing ? { FACING: '' } : {},
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec3 aData;
      attribute vec3 aSurface;
      varying vec3 vColor;
      varying vec3 vSurface;
      varying vec3 vN;
      varying float vAo;
      void main() {
        vColor = aColor;
        vSurface = aSurface;
        vAo = aData.x;
        vN = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      ${SURFACE_GLSL}
      varying vec3 vColor;
      varying vec3 vSurface;
      varying vec3 vN;
      varying float vAo;
      void main() {
        vec2 uv = vSurface.xy;
        int kind = int(vSurface.z + 0.5);
        if (kind == 2 && leafCover(uv) < 0.5) discard;
        #ifdef FACING
          vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
          gl_FragColor = vec4(n * 0.5 + 0.5, 1.0);
        #else
          float petal = 0.0;
          vec3 color = vColor;
          if (kind == 1) petal = vColor.r * texture2D(uPetal, uv).r * 1.1;
          if (kind == 2) color *= texture2D(uLeaf, uv).rgb;
          float leaf = kind == 1 ? 0.0 : dot(color, vec3(1.0 / 3.0)) / ${leafMean.toFixed(5)} * 0.5;
          gl_FragColor = vec4(petal, leaf, vAo, 1.0);
        #endif
      }
    `,
  });
}

/** Bushes in the distance: one card each, textured from a render of the real model. */
export function distantBushMaterial(atlas: Texture, facing: Texture, variants: number, lod: Window4): ShaderMaterial {
  return new ShaderMaterial({
    side: DoubleSide,
    alphaToCoverage: true,
    uniforms: {
      ...shared,
      uAtlas: { value: atlas },
      uFacing: { value: facing },
      uLod: { value: new Vector4(...lod) },
    },
    vertexShader: /* glsl */ `
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      ${WIND_GLSL}
      attribute float aVariant;
      uniform vec4 uLod;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vWorld;
      varying vec3 vRight;
      varying vec3 vToEye;
      varying vec2 vFade;
      varying float vShade;
      void main() {
        vec3 origin = instanceMatrix[3].xyz;
        vec2 toEye = cameraPosition.xz - origin.xz;
        float d = length(origin.xz - uPlayer.xz);
        vFade = vec2(smoothstep(uLod.x, uLod.y, d), 1.0 - smoothstep(uLod.z, uLod.w, d));
        if (min(vFade.x, vFade.y) <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        float scale = length(instanceMatrix[1].xyz);
        // Far off, half the bushes shrink away and the rest widen to fill the gaps.
        float sparse = smoothstep(SPARSE_FROM, SPARSE_FROM * 2.1, d);
        float pick = fract(origin.x * 3.71 + origin.z * 5.93);
        scale *= pick < 0.5 ? 1.0 - smoothstep(pick * 1.6, pick * 1.6 + 0.2, sparse) : 1.0 + 0.3 * sparse;
        if (scale <= 0.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
        vToEye = normalize(vec3(toEye.x, 0.001, toEye.y));
        float flip = fract(origin.x * 7.31 + origin.z * 3.17) < 0.5 ? -1.0 : 1.0;
        vec3 right = vec3(vToEye.z, 0.0, -vToEye.x);
        vRight = right * flip;
        vec3 world = origin + (right * position.x + vec3(0.0, position.y - 0.05, 0.0)) * scale * IMPOSTOR_SIZE;
        float phase = fract(origin.x * 0.37 + origin.z * 0.73);
        world.xz += windLean(origin.xz, phase) * position.y * position.y;
        vWorld = world;
        vTint = instanceColor;
        vShade = cloudShade(origin.xz);
        vUv = (vec2(mod(aVariant, COLUMNS), floor(aVariant / COLUMNS)) * vec2(1.0, ROW) + vec2(0.5 + position.x * flip, position.y)) / vec2(COLUMNS, ROWS * ROW);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      ${UNIFORMS_GLSL}
      ${HAZE_GLSL}
      ${LIGHT_GLSL}
      ${FADE_GLSL}
      ${DEVELOP_GLSL}
      uniform sampler2D uAtlas;
      uniform sampler2D uFacing;
      varying vec2 vUv;
      varying vec3 vTint;
      varying vec3 vWorld;
      varying vec3 vRight;
      varying vec3 vToEye;
      varying vec2 vFade;
      varying float vShade;
      void main() {
        vec4 t = texture2D(uAtlas, vUv);
        vec2 texel = vUv * vec2(textureSize(uAtlas, 0));
        float level = max(0.0, 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel)))));
        float alpha = t.a * (1.0 + level * 0.22);
        alpha = clamp((alpha - 0.5) / max(fwidth(alpha), 1e-3) + 0.5, 0.0, 1.0);
        alpha = fadeCover(alpha, vFade);
        if (alpha < 0.02) discard;
        vec3 s = t.rgb / max(t.a, 0.05);
        float petal = s.r / max(s.r + s.g, 1e-3);
        float light = clamp(s.r, 0.0, 1.0);
        vec3 bloom = mix(vTint * vTint * 0.75, vTint, light) * mix(0.6, 1.0, light) * smoothstep(0.0, 0.2, s.r);
        vec3 albedo = mix(vec3(IMPOSTOR_LEAF) * s.g * 2.0, bloom, petal);
        vec3 f = texture2D(uFacing, vUv).rgb / max(t.a, 0.05) * 2.0 - 1.0;
        vec3 n = normalize(vRight * f.x + vec3(0.0, f.y + 0.12, 0.0) + vToEye * max(f.z, 0.0) + vec3(0.0, 1e-3, 0.0));
        vec3 v = normalize(cameraPosition - vWorld);
        float ao = s.b;
        vec3 color = lightFoliage(albedo, n, v, ao, mix(0.22, 0.95, ao * ao) * vShade, 0.75, 0.9, petal, 0.0);
        gl_FragColor = vec4(applyHaze(color, vWorld), alpha);
        ${OUTPUT_GLSL}
      }
    `,
    defines: {
      ...('DIRECT' in shaderSwitches ? { DIRECT: '' } : {}),
      COLUMNS: IMPOSTOR_COLUMNS.toFixed(1),
      ROW: IMPOSTOR_ROW.toFixed(2),
      ROWS: Math.ceil(variants / IMPOSTOR_COLUMNS).toFixed(1),
      SPARSE_FROM: Math.max(40, lod[0] * 1.3).toFixed(1),
      IMPOSTOR_SIZE: IMPOSTOR_SIZE.toFixed(3),
      IMPOSTOR_LEAF: IMPOSTOR_LEAF.map((c) => c.toFixed(4)).join(', '),
    },
  });
}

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
