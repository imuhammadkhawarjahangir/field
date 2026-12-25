import { MathUtils, Vector3, type PerspectiveCamera } from 'three';
import { heightAt, PATH_HALF_WIDTH, pathDistance } from './world/terrain';

const EYE = 1.62;
const WALK = 2.3; // metres per second
const HURRY = 4.8;
const LOOK = 0.0021; // radians per pixel of mouse movement
const TOUCH_LOOK = 0.0052;
const TURN = 1.7; // radians per second with the arrow keys
const STICK_REACH = 52; // pixels of thumb travel for full speed
const MAX_PITCH = 1.35;

type Listener = () => void;

/**
 * The person in the garden. Walks with W A S D or a thumb, looks with the
 * mouse, a drag or the arrow keys.
 */
export class Visitor {
  readonly position = new Vector3();
  yaw = 0;
  pitch = 0;
  walking = false;
  /** Called when the visit is interrupted, for example with Esc. */
  onPause: Listener = () => {};

  private readonly keys = new Set<string>();
  private readonly velocity = new Vector3();
  private readonly stick = { id: -1, startX: 0, startY: 0, x: 0, y: 0 };
  private readonly look = { id: -1, x: 0, y: 0 };
  private stride = 0;
  private bob = 0;
  private ground = 0;

  constructor(
    private readonly surface: HTMLElement,
    private readonly thumb: HTMLElement,
    private readonly calm: boolean,
  ) {
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      if (!document.pointerLockElement && this.walking) this.pause();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.walking || document.pointerLockElement !== this.surface) return;
      // Some browsers report one huge jump just after the pointer is captured.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
      this.turnBy(e.movementX * LOOK, e.movementY * LOOK);
    });
    // Keeps Safari from reading a drag off the left edge as "go back".
    surface.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    surface.addEventListener('pointerdown', this.onPointerDown);
    surface.addEventListener('pointermove', this.onPointerMove);
    surface.addEventListener('pointerup', this.onPointerEnd);
    surface.addEventListener('pointercancel', this.onPointerEnd);
  }

  placeAt(x: number, z: number, yaw: number): void {
    this.position.set(x, 0, z);
    this.ground = heightAt(x, z);
    this.yaw = yaw;
    this.pitch = 0;
  }

  async start(touch: boolean): Promise<void> {
    this.walking = true;
    this.keys.clear();
    if (touch || !this.surface.requestPointerLock) return;
    try {
      await this.surface.requestPointerLock();
    } catch {
      // The browser would not capture the mouse. Dragging still looks around.
    }
  }

  pause(): void {
    if (!this.walking) return;
    this.walking = false;
    this.keys.clear();
    this.releaseStick();
    this.look.id = -1;
    if (document.pointerLockElement) document.exitPointerLock();
    this.onPause();
  }

  update(dt: number, collide: (position: Vector3) => void): void {
    const held = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    let forward = 0;
    let right = 0;
    if (this.walking) {
      forward = held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown') - this.stick.y;
      right = held('KeyD') - held('KeyA') + this.stick.x;
      this.yaw -= (held('ArrowRight') - held('ArrowLeft')) * TURN * dt;
    }
    const amount = Math.hypot(forward, right);
    if (amount > 1) {
      forward /= amount;
      right /= amount;
    }
    // Pushing through a bed is slower than keeping to the path.
    const clear = pathDistance(this.position.x, this.position.z) - PATH_HALF_WIDTH;
    const drag = MathUtils.lerp(1, 0.62, MathUtils.smoothstep(clear, 0.1, 0.8));
    const speed = (held('ShiftLeft', 'ShiftRight') ? HURRY : WALK) * drag;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    this.velocity.x = MathUtils.damp(this.velocity.x, (-sin * forward + cos * right) * speed, 7, dt);
    this.velocity.z = MathUtils.damp(this.velocity.z, (-cos * forward - sin * right) * speed, 7, dt);
    this.position.addScaledVector(this.velocity, dt);
    collide(this.position);

    const pace = Math.hypot(this.velocity.x, this.velocity.z);
    this.stride += (pace * dt * Math.PI) / 0.78;
    this.bob = MathUtils.damp(this.bob, this.calm ? 0 : Math.min(1, pace / WALK), 6, dt);
    this.ground = MathUtils.damp(this.ground, heightAt(this.position.x, this.position.z), 14, dt);
  }

  aim(camera: PerspectiveCamera): void {
    camera.position.set(
      this.position.x + Math.cos(this.yaw) * Math.sin(this.stride * 0.5) * 0.012 * this.bob,
      this.ground + EYE + Math.sin(this.stride) * 0.02 * this.bob,
      this.position.z - Math.sin(this.yaw) * Math.sin(this.stride * 0.5) * 0.012 * this.bob,
    );
    camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  private turnBy(dx: number, dy: number): void {
    this.yaw -= dx;
    this.pitch = MathUtils.clamp(this.pitch - dy, -MAX_PITCH, MAX_PITCH);
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (!this.walking || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape') {
      this.pause();
      return;
    }
    if (/^(Arrow|Key[WASD]|Shift|Space)/.test(e.code)) {
      e.preventDefault();
      this.keys.add(e.code);
    }
  };

  private readonly onPointerDown = (e: PointerEvent) => {
    if (!this.walking || document.pointerLockElement) return;
    if (e.pointerType !== 'mouse' && e.clientX < innerWidth / 2 && this.stick.id < 0) {
      Object.assign(this.stick, { id: e.pointerId, startX: e.clientX, startY: e.clientY, x: 0, y: 0 });
      this.thumb.style.translate = `${e.clientX}px ${e.clientY}px`;
      this.thumb.dataset.held = '';
    } else if (this.look.id < 0) {
      Object.assign(this.look, { id: e.pointerId, x: e.clientX, y: e.clientY });
    } else {
      return;
    }
    this.surface.setPointerCapture(e.pointerId);
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    if (e.pointerId === this.stick.id) {
      let dx = (e.clientX - this.stick.startX) / STICK_REACH;
      let dy = (e.clientY - this.stick.startY) / STICK_REACH;
      const l = Math.hypot(dx, dy);
      if (l > 1) {
        dx /= l;
        dy /= l;
      }
      this.stick.x = dx;
      this.stick.y = dy;
      this.thumb.style.setProperty('--dx', `${dx * STICK_REACH}px`);
      this.thumb.style.setProperty('--dy', `${dy * STICK_REACH}px`);
    } else if (e.pointerId === this.look.id) {
      this.turnBy((this.look.x - e.clientX) * -TOUCH_LOOK, (this.look.y - e.clientY) * -TOUCH_LOOK);
      this.look.x = e.clientX;
      this.look.y = e.clientY;
    }
  };

  private readonly onPointerEnd = (e: PointerEvent) => {
    if (e.pointerId === this.stick.id) this.releaseStick();
    if (e.pointerId === this.look.id) this.look.id = -1;
  };

  private releaseStick(): void {
    Object.assign(this.stick, { id: -1, x: 0, y: 0 });
    delete this.thumb.dataset.held;
    this.thumb.style.setProperty('--dx', '0px');
    this.thumb.style.setProperty('--dy', '0px');
  }
}
