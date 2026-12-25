import {
  AmbientLight,
  DirectionalLight,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { Arches } from './plants/arches';
import { RoseField, type FieldQuality } from './plants/beds';
import { createGrass } from './world/grass';
import { createGround } from './world/ground';
import { createPetals } from './world/petals';
import { createSky } from './world/sky';
import { shared } from './world/uniforms';

interface Quality extends FieldQuality {
  shadowMap: number;
  grass: number;
  petals: number;
  maxPixelRatio: number;
  sky: number;
}

const FULL: Quality = {
  farRadius: 165,
  modelRadius: 27,
  midRadius: 15,
  closeRadius: 7,
  shadowRadius: 24,
  shadowMap: 2048,
  sky: 1024,
  grass: 30000,
  petals: 2600,
  maxPixelRatio: 2,
};

/** Laptops and desktops that share memory with the processor. */
const MEDIUM: Quality = {
  farRadius: 135,
  modelRadius: 17,
  midRadius: 8.5,
  closeRadius: 4.2,
  shadowRadius: 15,
  shadowMap: 1024,
  sky: 768,
  grass: 22000,
  petals: 1500,
  maxPixelRatio: 1.25,
};

/** Phones and tablets. */
const LIGHT: Quality = {
  farRadius: 110,
  modelRadius: 14,
  midRadius: 6.5,
  closeRadius: 3,
  shadowRadius: 12,
  shadowMap: 1024,
  sky: 512,
  grass: 12000,
  petals: 1200,
  maxPixelRatio: 1.5,
};

const GRASS_TILE = 18;
/** Below this the flowers turn soft, which is worse than a few lost frames. */
const MIN_PIXEL_RATIO = 0.8;
const INTEGRATED = /intel|uhd graphics|iris|radeon\(tm\) graphics|vega \d+ graphics|swiftshader|llvmpipe/i;

function pickQuality(renderer: WebGLRenderer, touch: boolean): Quality {
  if (touch) return LIGHT;
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return INTEGRATED.test(name) && !/arc/i.test(name) ? MEDIUM : FULL;
}

/** The scene: everything that grows, the light, and the renderer that draws it. */
export class Garden {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(62, 1, 0.06, 1200);
  readonly renderer: WebGLRenderer;
  readonly arches = new Arches();
  private readonly roses: RoseField;
  private readonly sun = new DirectionalLight(0xffffff, 1);
  private readonly quality: Quality;
  private pixelRatio: number;
  private readonly pace = { frames: 0, time: 0, before: 0, from: 0, wait: 2 };
  private frame = 0;

  constructor(canvas: HTMLCanvasElement, touch: boolean) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.quality = pickQuality(this.renderer, touch);
    shared.uShadowRadius.value = this.quality.shadowRadius;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.pixelRatio = Math.min(devicePixelRatio, this.quality.maxPixelRatio);

    this.roses = new RoseField(this.renderer, this.quality);
    this.scene.add(
      createSky(this.renderer, this.quality.sky),
      createGround(this.quality.farRadius - 26),
      this.roses.group,
      this.arches.group,
      createGrass(this.quality.grass, GRASS_TILE),
      createPetals(this.quality.petals, touch ? 60 : 130, 26),
    );
    this.addSun();
    this.resize();
  }

  private addSun(): void {
    const { shadow } = this.sun;
    const r = this.quality.shadowRadius + 1;
    Object.assign(shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 120 });
    shadow.mapSize.set(this.quality.shadowMap, this.quality.shadowMap);
    shadow.bias = -0.0006;
    shadow.normalBias = 0.03;
    shadow.radius = 1;
    this.sun.castShadow = true;
    this.scene.add(this.sun, this.sun.target, new AmbientLight(0xffffff, 0));
  }

  resize(): void {
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    // Keep a comfortable width of view on tall, narrow screens.
    this.camera.fov = this.camera.aspect < 0.8 ? 74 : 62;
    this.camera.updateProjectionMatrix();
  }

  /** Follows the visitor with the planting, the arches and the sun's shadow. */
  update(player: Vector3, elapsed: number, budget: number): void {
    shared.uTime.value = elapsed;
    shared.uPlayer.value.set(player.x, 0, player.z);
    this.roses.update(player, this.camera, budget);
    this.arches.update(player);

    // Move the shadow in whole texels, or its edges shimmer as the visitor walks.
    const direction = shared.uSunDir.value;
    const texel = (2 * (this.quality.shadowRadius + 1)) / this.quality.shadowMap;
    const right = new Vector3(0, 1, 0).cross(direction).normalize();
    const up = direction.clone().cross(right);
    const snap = (axis: Vector3) => {
      const along = this.camera.position.dot(axis);
      return Math.round(along / texel) * texel;
    };
    this.sun.target.position
      .copy(right)
      .multiplyScalar(snap(right))
      .addScaledVector(up, snap(up))
      .addScaledVector(direction, this.camera.position.dot(direction));
    this.sun.position.copy(this.sun.target.position).addScaledVector(direction, 60);
  }

  render(): void {
    // Shadows only sway, so every other frame is often enough to redraw them.
    this.renderer.shadowMap.needsUpdate = this.frame++ % 2 === 0;
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Trades sharpness for smoothness when frames run long. If a step down does not
   * help, something other than drawing is the limit (a remote desktop, a 30 Hz
   * screen), so the step is undone. Call before render: resizing clears the canvas.
   */
  adapt(frame: number): void {
    const pace = this.pace;
    if (frame > 0.25) return;
    pace.time += frame;
    if (++pace.frames < 45) return;
    const average = pace.time / pace.frames;
    pace.frames = pace.time = 0;
    if (pace.wait > 0) {
      pace.wait--;
      return;
    }
    if (pace.from > 0) {
      const helped = average < pace.before * 0.92;
      if (!helped) {
        this.setPixelRatio(pace.from);
        pace.wait = Infinity;
      }
      pace.from = 0;
      return;
    }
    if (average > 1 / 40 && this.pixelRatio > MIN_PIXEL_RATIO) {
      pace.before = average;
      pace.from = this.pixelRatio;
      this.setPixelRatio(Math.max(MIN_PIXEL_RATIO, this.pixelRatio * 0.82));
      pace.wait = 1;
    }
  }

  private setPixelRatio(value: number): void {
    this.pixelRatio = value;
    this.renderer.setPixelRatio(value);
  }
}
