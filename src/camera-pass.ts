import {
  DepthTexture,
  FloatType,
  HalfFloatType,
  LinearFilter,
  NearestFilter,
  NoBlending,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type IUniform,
  type PerspectiveCamera,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { DEVELOP_GLSL, NOISE_GLSL } from './shaders/common';
import { shared } from './world/uniforms';

const GLOW_LEVELS = 6;

const DEPTH_GLSL = /* glsl */ `
uniform sampler2D uDepth;
uniform vec2 uRange; // near, far
uniform vec2 uView; // tangents of half the field of view
float distanceAt(vec2 uv) {
  float d = textureLod(uDepth, uv, 0.0).r;
  return uRange.x * uRange.y / (uRange.y - d * (uRange.y - uRange.x));
}
`;

/**
 * Looks at the scene the way a camera does: crevices darken, bright sky glows
 * and throws shafts, very close things fall out of focus, and the picture is
 * developed with a film-like response.
 */
export class CameraPass {
  private readonly quad = new FullScreenQuad();
  private readonly size = new Vector2();
  private readonly shot: WebGLRenderTarget;
  private readonly crevice: WebGLRenderTarget;
  private readonly creviceSoft: WebGLRenderTarget;
  private readonly focused: WebGLRenderTarget;
  private readonly shafts: WebGLRenderTarget;
  private readonly glow: WebGLRenderTarget[] = [];
  private readonly glowUp: WebGLRenderTarget[] = [];
  private readonly lens = {
    uDepth: { value: null as DepthTexture | null },
    uRange: { value: new Vector2() },
    uView: { value: new Vector2() },
    uPixel: { value: new Vector2() },
  };
  private readonly materials;
  private readonly sun = new Vector3();

  constructor(private readonly renderer: WebGLRenderer) {
    const target = (filter: typeof LinearFilter | typeof NearestFilter = LinearFilter) =>
      new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: filter, magFilter: filter, depthBuffer: false });
    this.shot = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
    this.shot.depthTexture = new DepthTexture(1, 1, FloatType);
    this.lens.uDepth.value = this.shot.depthTexture;
    this.crevice = target();
    this.creviceSoft = target();
    this.focused = target();
    this.shafts = target();
    for (let i = 0; i < GLOW_LEVELS; i++) {
      this.glow.push(target());
      this.glowUp.push(target());
    }

    const pass = (uniforms: Record<string, IUniform>, fragment: string) =>
      new ShaderMaterial({
        blending: NoBlending,
        depthTest: false,
        depthWrite: false,
        uniforms: { ...this.lens, ...uniforms },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
        `,
        fragmentShader: `#include <common>\nvarying vec2 vUv;\nuniform vec2 uPixel;\n${DEPTH_GLSL}\n${fragment}`,
      });

    this.materials = {
      crevice: pass({}, /* glsl */ `
        vec3 at(vec2 uv) { float z = distanceAt(uv); return vec3((uv * 2.0 - 1.0) * uView * z, -z); }
        void main() {
          vec3 p = at(vUv);
          float z = -p.z;
          if (z > 70.0) { gl_FragColor = vec4(1.0); return; }
          vec3 l = p - at(vUv - vec2(uPixel.x, 0.0)), r = at(vUv + vec2(uPixel.x, 0.0)) - p;
          vec3 b = p - at(vUv - vec2(0.0, uPixel.y)), t = at(vUv + vec2(0.0, uPixel.y)) - p;
          vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
          float reach = mix(0.1, 0.7, smoothstep(0.6, 16.0, z)); // metres
          float spread = min(reach / (z * 2.0 * uView.y), 0.14);
          float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
          float sum = 0.0;
          const int TAPS = 14;
          for (int i = 0; i < TAPS; i++) {
            float a = turn + float(i) * 2.399963;
            float s = sqrt((float(i) + 0.5) / float(TAPS)) * spread;
            vec3 v = at(vUv + vec2(cos(a) * uView.y / uView.x, sin(a)) * s) - p;
            float vv = dot(v, v);
            sum += max(dot(v, n) - 0.004 * z, 0.0) / (vv + 0.0002 * z) * max(1.0 - vv / (reach * reach), 0.0);
          }
          float open = clamp(1.0 - sum * reach * 1.35 / float(TAPS), 0.0, 1.0);
          gl_FragColor = vec4(mix(open, 1.0, smoothstep(40.0, 70.0, z)));
        }
      `),
      soften: pass({ uImage: { value: null }, uStep: { value: new Vector2() } }, /* glsl */ `
        uniform sampler2D uImage;
        uniform vec2 uStep;
        void main() {
          float z = distanceAt(vUv);
          float sum = 0.0, weight = 0.0;
          for (int i = -3; i <= 3; i++) {
            vec2 uv = vUv + uStep * float(i);
            float w = exp(-float(i * i) * 0.14) * max(0.0, 1.0 - abs(distanceAt(uv) - z) / (0.035 * z + 0.01));
            sum += textureLod(uImage, uv, 0.0).r * w;
            weight += w;
          }
          gl_FragColor = vec4(weight > 0.0 ? sum / weight : textureLod(uImage, vUv, 0.0).r);
        }
      `),
      focus: pass({ uImage: { value: this.shot.texture }, uCrevice: { value: this.crevice.texture }, uBlur: { value: 0 } }, /* glsl */ `
        uniform sampler2D uImage;
        uniform sampler2D uCrevice;
        uniform float uBlur; // largest blur, as a fraction of the picture height
        /** How far out of focus something is. Only what is almost touching the lens, and the horizon a little. */
        float softness(float z) {
          float near = clamp((0.46 - z) / 0.34, 0.0, 1.0);
          return max(near, smoothstep(50.0, 260.0, z) * 0.11);
        }
        void main() {
          vec3 color = min(textureLod(uImage, vUv, 0.0).rgb, 60.0);
          float z = distanceAt(vUv);
          float own = softness(z);
          float weight = 1.0;
          if (uBlur > 0.0) {
            const int TAPS = 44;
            for (int i = 0; i < TAPS; i++) {
              float a = float(i) * 2.399963;
              float r = sqrt((float(i) + 0.5) / float(TAPS));
              vec2 uv = vUv + vec2(cos(a) * uView.y / uView.x, sin(a)) * r * uBlur;
              float there = distanceAt(uv);
              float soft = there < z ? softness(there) : min(softness(there), own);
              float w = smoothstep(r - 0.05, r + 0.05, soft);
              color += min(textureLod(uImage, uv, 0.0).rgb, 60.0) * w;
              weight += w;
            }
          }
          float open = textureLod(uCrevice, vUv, 0.0).r;
          gl_FragColor = vec4(color / weight * mix(open, 1.0, 0.12), 1.0);
        }
      `),
      shrink: pass({ uImage: { value: null }, uFirst: { value: 0 } }, /* glsl */ `
        uniform sampler2D uImage;
        uniform float uFirst;
        vec4 tap(vec2 o) {
          vec3 c = min(textureLod(uImage, vUv + o * uPixel, 0.0).rgb, 40.0);
          // Keeps single bright pixels from flickering through the glow.
          float w = uFirst > 0.5 ? 1.0 / (1.0 + max(c.r, max(c.g, c.b))) : 1.0;
          return vec4(c * w, w);
        }
        void main() {
          vec4 s = tap(vec2(0.0)) * 0.125;
          s += (tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0))) * 0.125;
          s += (tap(vec2(-2.0, 0.0)) + tap(vec2(2.0, 0.0)) + tap(vec2(0.0, -2.0)) + tap(vec2(0.0, 2.0))) * 0.0625;
          s += (tap(vec2(-2.0, -2.0)) + tap(vec2(2.0, -2.0)) + tap(vec2(-2.0, 2.0)) + tap(vec2(2.0, 2.0))) * 0.03125;
          gl_FragColor = vec4(s.rgb / s.a, 1.0);
        }
      `),
      grow: pass({ uImage: { value: null }, uSmaller: { value: null } }, /* glsl */ `
        uniform sampler2D uImage;
        uniform sampler2D uSmaller;
        void main() {
          vec3 s = vec3(0.0);
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            float w = (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0) / 16.0;
            s += textureLod(uSmaller, vUv + vec2(i, j) * uPixel, 0.0).rgb * w;
          }
          gl_FragColor = vec4(mix(textureLod(uImage, vUv, 0.0).rgb, s, 0.62), 1.0);
        }
      `),
      shafts: pass({ uImage: { value: this.glow[1].texture }, uSun: { value: new Vector2() } }, /* glsl */ `
        uniform sampler2D uImage;
        uniform vec2 uSun;
        void main() {
          const int STEPS = 36;
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          vec2 stride = (uSun - vUv) / float(STEPS) * 0.92;
          vec3 sum = vec3(0.0);
          float fade = 1.0;
          for (int i = 0; i < STEPS; i++) {
            vec2 uv = vUv + stride * (float(i) + jitter);
            float sky = step(500.0, distanceAt(uv));
            vec2 off = abs(uv - 0.5);
            sky *= smoothstep(0.62, 0.45, max(off.x, off.y));
            sum += min(textureLod(uImage, uv, 0.0).rgb, 8.0) * sky * fade;
            fade *= 0.965;
          }
          gl_FragColor = vec4(sum / float(STEPS), 1.0);
        }
      `),
      develop: pass(
        {
          uTime: shared.uTime,
          uWind: shared.uWind,
          uImage: { value: this.focused.texture },
          uGlow: { value: this.glowUp[0].texture },
          uShafts: { value: this.shafts.texture },
          uShaftStrength: { value: 0 },
        },
        /* glsl */ `
        uniform float uTime;
        uniform float uWind;
        uniform sampler2D uImage;
        uniform sampler2D uGlow;
        uniform sampler2D uShafts;
        uniform float uShaftStrength;
        ${NOISE_GLSL}
        ${DEVELOP_GLSL}
        void main() {
          vec3 color = textureLod(uImage, vUv, 0.0).rgb;
          // A touch of sharpening recovers what multisampling softens.
          vec3 around = textureLod(uImage, vUv + vec2(uPixel.x, 0.0), 0.0).rgb + textureLod(uImage, vUv - vec2(uPixel.x, 0.0), 0.0).rgb
            + textureLod(uImage, vUv + vec2(0.0, uPixel.y), 0.0).rgb + textureLod(uImage, vUv - vec2(0.0, uPixel.y), 0.0).rgb;
          vec3 crisp = color + (color - around * 0.25) * 0.35;
          color = clamp(crisp, min(color, around * 0.25) * 0.8, max(color, around * 0.25) * 1.2);
          color = mix(color, textureLod(uGlow, vUv, 0.0).rgb, 0.05);
          color += textureLod(uShafts, vUv, 0.0).rgb * uShaftStrength;
          vec2 c = (vUv - 0.5) * vec2(1.0, 0.86);
          color *= mix(1.0, 0.7, smoothstep(0.16, 0.62, dot(c, c) * 1.6));
          color = develop(color);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
          float grain = hash12(gl_FragCoord.xy + fract(uTime) * 311.0) - 0.5;
          gl_FragColor.rgb += grain * 0.014;
        }
      `,
      ),
    };
  }

  /** Matches the size of the canvas. Call after the renderer has been resized. */
  resize(): void {
    this.renderer.getDrawingBufferSize(this.size);
    const { x: w, y: h } = this.size;
    const part = (n: number, by: number) => Math.max(1, Math.round(n / by));
    this.shot.setSize(w, h);
    this.focused.setSize(w, h);
    this.crevice.setSize(part(w, 2), part(h, 2));
    this.creviceSoft.setSize(part(w, 2), part(h, 2));
    this.shafts.setSize(part(w, 4), part(h, 4));
    for (let i = 0; i < GLOW_LEVELS; i++) {
      this.glow[i].setSize(part(w, 2 ** (i + 1)), part(h, 2 ** (i + 1)));
      this.glowUp[i].setSize(part(w, 2 ** (i + 1)), part(h, 2 ** (i + 1)));
    }
  }

  /** Drops the close-up blur, the most expensive step, on machines that struggle. */
  simplify(): void {
    this.blur = 0;
  }
  private blur = 0.014;

  private draw(material: ShaderMaterial, to: WebGLRenderTarget | null, from: WebGLRenderTarget): void {
    this.lens.uPixel.value.set(1 / from.width, 1 / from.height);
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }

  render(scene: Scene, camera: PerspectiveCamera): void {
    const { renderer, materials: m, glow, glowUp } = this;
    this.lens.uRange.value.set(camera.near, camera.far);
    const tall = Math.tan((camera.fov * Math.PI) / 360);
    this.lens.uView.value.set(tall * camera.aspect, tall);

    renderer.setRenderTarget(this.shot);
    renderer.render(scene, camera);

    this.draw(m.crevice, this.crevice, this.crevice);
    m.soften.uniforms.uImage.value = this.crevice.texture;
    m.soften.uniforms.uStep.value.set(1 / this.crevice.width, 0);
    this.draw(m.soften, this.creviceSoft, this.crevice);
    m.soften.uniforms.uImage.value = this.creviceSoft.texture;
    m.soften.uniforms.uStep.value.set(0, 1 / this.crevice.height);
    this.draw(m.soften, this.crevice, this.crevice);

    m.focus.uniforms.uBlur.value = this.blur;
    this.draw(m.focus, this.focused, this.shot);

    let from = this.focused;
    glow.forEach((to, i) => {
      m.shrink.uniforms.uImage.value = from.texture;
      m.shrink.uniforms.uFirst.value = i === 0 ? 1 : 0;
      this.draw(m.shrink, to, from);
      from = to;
    });
    for (let i = GLOW_LEVELS - 2; i >= 0; i--) {
      const smaller = i === GLOW_LEVELS - 2 ? glow[i + 1] : glowUp[i + 1];
      m.grow.uniforms.uImage.value = glow[i].texture;
      m.grow.uniforms.uSmaller.value = smaller.texture;
      this.draw(m.grow, glowUp[i], smaller);
    }

    // Shafts fan out from the sun, and only show while it is roughly in view.
    this.sun.copy(shared.uSunDir.value).multiplyScalar(500).add(camera.position).project(camera);
    const ahead = this.sun.z < 1 ? 1 : 0;
    const off = Math.max(Math.abs(this.sun.x), Math.abs(this.sun.y));
    const strength = ahead * Math.max(0, 1 - Math.max(0, off - 0.7) / 0.9);
    m.develop.uniforms.uShaftStrength.value = strength * 0.04;
    m.shafts.uniforms.uSun.value.set(this.sun.x * 0.5 + 0.5, this.sun.y * 0.5 + 0.5);
    if (strength > 0) this.draw(m.shafts, this.shafts, this.shafts);

    this.draw(m.develop, null, this.focused);
  }
}
