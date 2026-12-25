import { BasicShadowMap, DirectionalLight, NoToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { CameraPass } from './camera-pass';
import { Arches } from './plants/arches';
import { RoseField } from './plants/beds';
import { LEVELS, type Level, type Quality } from './quality';
import { loadTextures } from './textures';
import { createDaisies } from './world/daisies';
import { createGrass } from './world/grass';
import { createGround } from './world/ground';
import { createPetals } from './world/petals';
import { createSky } from './world/sky';
import { shaderSwitches, shared } from './world/uniforms';

type Photographs = Awaited<ReturnType<typeof loadTextures>>;

/** The scene: everything that grows, the light, and the renderer that draws it. */
export class Garden {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(62, 1, 0.06, 1200);
  readonly arches: Arches;
  private readonly roses: RoseField;
  private readonly lens: CameraPass | null;
  private readonly sun: DirectionalLight | SunLight;
  private pixelRatio: number;
  private readonly pace = { frames: 0, time: 0, before: 0, from: 0, wait: 2, simpler: false };
  private frame = 0;

  static async create(canvas: HTMLCanvasElement, level: Level): Promise<Garden> {
    const quality = LEVELS[level];
    // Without this the soft edges of leaves would let the page show through.
    const context = canvas.getContext('webgl2', {
      alpha: false,
      antialias: !quality.camera, // the camera pass smooths edges itself
      powerPreference: 'high-performance',
    });
    if (!context) throw new Error('WebGL 2 is not available');
    const renderer = new WebGLRenderer({ canvas, context });
    const photographs = await loadTextures(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
    return new Garden(renderer, quality, photographs);
  }

  private constructor(
    readonly renderer: WebGLRenderer,
    private readonly quality: Quality,
    photographs: Photographs,
  ) {
    if (quality.fine) shaderSwitches.FINE = '';
    if (!quality.camera) shaderSwitches.DIRECT = '';
    shared.uShadowRadius.value = quality.shadowRadius;
    renderer.toneMapping = NoToneMapping; // the shaders develop the picture themselves
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = quality.fine ? PCFShadowMap : BasicShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.pixelRatio = Math.min(devicePixelRatio, quality.maxPixelRatio);

    const sky = createSky(renderer, photographs.sky, quality.sky);
    photographs.sky.dispose();
    this.roses = new RoseField(renderer, quality);
    this.arches = new Arches(quality.bands, quality.shadowRadius);
    this.scene.add(
      sky,
      createGround(quality.farRadius - 26, photographs.ground),
      this.roses.group,
      this.arches.group,
      createGrass(quality.grass, quality.grassTile),
      createDaisies(quality.daisies, quality.grassTile),
      createPetals(quality.petals, Math.round(quality.petals / 14), quality.grassTile + 6),
    );
    this.sun = quality.cascades ? this.wideSun() : this.simpleSun();
    this.sun.castShadow = true;
    this.scene.add(this.sun);
    this.lens = quality.camera ? new CameraPass(renderer) : null;
    this.resize();
  }

  /** One shadow map in a square around the visitor. */
  private simpleSun(): DirectionalLight {
    const sun = new DirectionalLight(0xffffff, 1);
    const r = this.quality.shadowRadius + 1;
    Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 120 });
    sun.shadow.mapSize.setScalar(this.quality.shadowMap);
    sun.shadow.bias = -0.0008;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 1;
    this.scene.add(sun.target);
    return sun;
  }

  /** Two shadow maps fitted to the view: fine petals and leaves close by, whole beds beyond. */
  private wideSun(): SunLight {
    const sun = new SunLight(0xffffff, 1);
    sun.position.copy(shared.uSunDir.value).multiplyScalar(100);
    sun.shadow.camera.far = this.quality.shadowRadius;
    sun.shadow.mapSize.setScalar(this.quality.shadowMap);
    sun.shadow.bias = -0.00015;
    sun.shadow.normalBias = 0.006;
    sun.shadow.radius = 1.6;
    return sun;
  }

  resize(): void {
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.lens?.resize();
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
    if (this.sun instanceof DirectionalLight) this.moveShadow(this.sun);
  }

  /** Moves the shadow in whole texels, or its edges shimmer as the visitor walks. */
  private moveShadow(sun: DirectionalLight): void {
    const direction = shared.uSunDir.value;
    const texel = (2 * (this.quality.shadowRadius + 1)) / this.quality.shadowMap;
    const right = new Vector3(0, 1, 0).cross(direction).normalize();
    const up = direction.clone().cross(right);
    const snap = (axis: Vector3) => Math.round(this.camera.position.dot(axis) / texel) * texel;
    sun.target.position
      .copy(right)
      .multiplyScalar(snap(right))
      .addScaledVector(up, snap(up))
      .addScaledVector(direction, this.camera.position.dot(direction));
    sun.position.copy(sun.target.position).addScaledVector(direction, 60);
  }

  render(): void {
    // A single map only sways, so every other frame is often enough to redraw it.
    // Fitted maps follow the view and have to keep up with it.
    this.renderer.shadowMap.needsUpdate = this.quality.cascades || this.frame++ % 2 === 0;
    if (this.lens) this.lens.render(this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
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
    if (average <= 1 / 40) return;
    if (this.pixelRatio > this.quality.minPixelRatio) {
      pace.before = average;
      pace.from = this.pixelRatio;
      this.setPixelRatio(Math.max(this.quality.minPixelRatio, this.pixelRatio * 0.82));
      pace.wait = 1;
    } else if (!pace.simpler) {
      pace.simpler = true;
      this.lens?.simplify();
    }
  }

  private setPixelRatio(value: number): void {
    this.pixelRatio = value;
    this.renderer.setPixelRatio(value);
    this.lens?.resize();
  }
}
