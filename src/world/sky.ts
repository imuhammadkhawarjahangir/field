import {
  BackSide,
  CubeCamera,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NoBlending,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  WebGLCubeRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { DEVELOP_GLSL, HAZE_GLSL, NOISE_GLSL, OUTPUT_GLSL, UNIFORMS_GLSL } from '../shaders/common';
import { shaderSwitches, shared, SUN_AZIMUTH } from './uniforms';

/** Where the sun is in the photograph, as a fraction of its width. */
const SUN_U = 0.612;

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0);
    gl_Position.z = gl_Position.w * 0.999999; // behind everything, so hidden sky costs nothing
  }
`;

/**
 * Projects the photograph of the sky onto a cube map, whose blurred copies then
 * serve as haze and as reflections on leaves.
 */
function projectPhoto(renderer: WebGLRenderer, photo: Texture, size: number): Texture {
  const target = new WebGLCubeRenderTarget(size, {
    type: HalfFloatType,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
  });
  const material = new ShaderMaterial({
    side: BackSide,
    blending: NoBlending,
    uniforms: { uPhoto: { value: photo } },
    vertexShader: SKY_VERTEX,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform sampler2D uPhoto;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float up = asin(clamp(dir.y, -1.0, 1.0));
        // The photographed sun sits lower than ours. Lift the sky near the horizon to match.
        float k = 1.0 - max(up, 0.0) / (0.5 * PI);
        float at = (up - 0.173 * k * k) / (0.5 * PI);
        // Below the photographed horizon there is only its colour, without detail to smear.
        float vague = smoothstep(0.035, -0.01, at);
        at = max(at, 0.012 + 0.03 * vague);
        float around = ${SUN_U.toFixed(4)} + (atan(dir.x, -dir.z) - ${SUN_AZIMUTH.toFixed(4)}) / (2.0 * PI);
        vec3 c = pow(textureLod(uPhoto, vec2(around, at), 5.5 * vague).rgb, vec3(2.2));
        gl_FragColor = vec4(c / (1.0 - min(c, 0.985)), 1.0);
      }
    `,
  });
  const studio = new Scene();
  studio.add(new Mesh(new SphereGeometry(1, 48, 32), material));
  new CubeCamera(0.1, 200, target).update(renderer, studio);
  material.dispose();
  return target.texture;
}

/** The photographed sky, with ridges of wooded hills along the horizon. */
export function createSky(renderer: WebGLRenderer, photo: Texture, size: number): Mesh {
  shared.uSky.value = projectPhoto(renderer, photo, size);
  shared.uHazeLevel.value = Math.log2(size / 12);

  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    defines: { ...shaderSwitches },
    uniforms: { ...shared },
    vertexShader: SKY_VERTEX,
    fragmentShader: /* glsl */ `
      #include <common>
      ${UNIFORMS_GLSL}
      ${HAZE_GLSL}
      ${NOISE_GLSL}
      ${DEVELOP_GLSL}
      varying vec3 vDir;
      float ridge(float a, float seed) {
        return 0.5 * sin(a * 3.0 + seed) + 0.3 * sin(a * 7.0 + seed * 2.3)
          + 0.14 * sin(a * 17.0 + seed * 4.1) + 0.06 * sin(a * 39.0 + seed);
      }
      void main() {
        vec3 dir = normalize(vDir);
        vec3 color = textureLod(uSky, dir, 0.0).rgb;
        if (dir.y < 0.13) {
          // Morning mist lies along the horizon.
          vec3 haze = hazeColor(dir);
          color = mix(color, haze, smoothstep(0.13, 0.03, dir.y) * 0.8);
          float a = atan(dir.x, dir.z);
          float wide = max(fwidth(dir.y), 1e-5);
          for (int i = 0; i < 4; i++) {
            float k = float(i);
            float far = 1.0 - k / 3.0;
            float top = mix(0.016, 0.05, far) + ridge(a + k * 1.7, k * 2.9 + 0.8) * mix(0.009, 0.02, far);
            // Treetops break up the outline of the nearer ridges.
            float trees = valueNoise(vec2(a * 260.0, k * 9.0)) * 0.6 + valueNoise(vec2(a * 620.0, k * 5.0)) * 0.4;
            top += trees * mix(0.0052, 0.0012, far);
            float cover = 1.0 - smoothstep(top - wide, top + wide, dir.y);
            vec3 wood = vec3(0.05, 0.075, 0.05) * (0.8 + 0.4 * trees);
            vec3 hill = mix(haze, wood, mix(0.5, 0.1, far) * smoothstep(-0.03, top, dir.y));
            color = mix(color, hill, cover);
          }
        }
        gl_FragColor = vec4(color, 1.0);
        ${OUTPUT_GLSL}
        #ifdef DIRECT
          gl_FragColor.rgb += (hash12(gl_FragCoord.xy) - 0.5) / 160.0; // hides banding
        #endif
      }
    `,
  });
  const mesh = new Mesh(new SphereGeometry(1, 48, 32), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return mesh;
}
