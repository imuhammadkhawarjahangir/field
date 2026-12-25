import {
  BackSide,
  CubeCamera,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoToneMapping,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three';
import { HAZE_GLSL, NOISE_GLSL, OUTPUT_GLSL, UNIFORMS_GLSL } from '../shaders/common';
import { shared } from './uniforms';

const SKY_VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0);
    gl_Position.z = gl_Position.w * 0.999999; // behind everything, so hidden sky costs nothing
  }
`;

/** Early-morning sky with thin high cloud and three ridges of far hills. */
function paintedSky(): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { ...shared },
    vertexShader: SKY_VERTEX,
    fragmentShader: /* glsl */ `
      #include <common>
      ${UNIFORMS_GLSL}
      ${HAZE_GLSL}
      ${NOISE_GLSL}
      varying vec3 vDir;
      float ridge(float a, float seed) {
        return 0.5 * sin(a * 3.0 + seed) + 0.3 * sin(a * 7.0 + seed * 2.3)
          + 0.14 * sin(a * 17.0 + seed * 4.1) + 0.06 * sin(a * 39.0 + seed);
      }
      void main() {
        vec3 dir = normalize(vDir);
        vec3 horizon = hazeColor(dir);
        float h = max(dir.y, 0.0);
        vec3 zenith = vec3(0.13, 0.29, 0.56);
        vec3 color = mix(horizon, zenith, 1.0 - exp(-h * 3.4));

        vec2 q = dir.xz / (h + 0.16);
        float streak = fbm(q * vec2(0.55, 1.5) + fbm(q * 1.4) * 0.8);
        float cloud = smoothstep(0.42, 0.78, streak) * smoothstep(0.03, 0.22, h);
        float toSun = max(dot(dir, uSunDir), 0.0);
        color = mix(color, mix(vec3(0.86, 0.88, 0.93), vec3(1.5, 1.16, 0.84), pow(toSun, 3.0)), cloud * 0.6);

        color += uSunColor * (0.16 * pow(toSun, 7.0) + 0.32 * pow(toSun, 70.0));

        float a = atan(dir.x, dir.z);
        for (int i = 0; i < 3; i++) {
          float k = float(i);
          float top = mix(0.062, 0.02, k * 0.5) + ridge(a + k * 1.7, k * 2.9 + 0.8) * mix(0.024, 0.012, k * 0.5);
          float cover = 1.0 - smoothstep(top - 0.0012, top + 0.0012, dir.y);
          vec3 hill = mix(horizon * vec3(0.74, 0.8, 0.88), vec3(0.19, 0.27, 0.25), 0.12 + 0.2 * k);
          hill = mix(horizon, hill, smoothstep(-0.03, top, dir.y) * 0.85 + 0.05);
          color = mix(color, hill, cover);
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

/** Paints the sky once into a cube map, then only looks it up and adds the sun. */
export function createSky(renderer: WebGLRenderer, size: number): Mesh {
  const dome = new SphereGeometry(1, 48, 32);
  const target = new WebGLCubeRenderTarget(size, {
    type: HalfFloatType,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: false,
  });
  const studio = new Scene();
  const painted = paintedSky();
  studio.add(new Mesh(dome, painted));
  const toneMapping = renderer.toneMapping;
  renderer.toneMapping = NoToneMapping;
  new CubeCamera(0.1, 200, target).update(renderer, studio);
  renderer.toneMapping = toneMapping;
  painted.dispose();

  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { ...shared, uSky: { value: target.texture } },
    vertexShader: SKY_VERTEX,
    fragmentShader: /* glsl */ `
      #include <common>
      ${UNIFORMS_GLSL}
      ${NOISE_GLSL}
      uniform samplerCube uSky;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec3 color = textureCube(uSky, dir).rgb;
        color += vec3(1.0, 0.9, 0.72) * smoothstep(0.99955, 0.9998, dot(dir, uSunDir)) * 9.0;
        gl_FragColor = vec4(color, 1.0);
        ${OUTPUT_GLSL}
        gl_FragColor.rgb += (hash12(gl_FragCoord.xy) - 0.5) / 160.0; // hides banding
      }
    `,
  });
  const mesh = new Mesh(dome, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 7;
  return mesh;
}
