import '@fontsource/young-serif/latin-400.css';
import '@fontsource/alegreya-sans/latin-400.css';
import '@fontsource/alegreya-sans/latin-700.css';
import './style.css';
import { MathUtils, Timer } from 'three';
import { Garden } from './garden';
import { pickLevel } from './quality';
import { TextureError } from './textures';
import { Visitor } from './visitor';
import { fromPathGrid, PATH_SPACING_Z } from './world/terrain';
import { Title } from './world/title';
import { shared } from './world/uniforms';

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = find<HTMLCanvasElement>('garden');
const gate = find('gate');
const enter = find<HTMLButtonElement>('enter');
const lead = find('lead');
const stop = find<HTMLButtonElement>('stop');

const touch = matchMedia('(pointer: coarse)').matches;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

async function open(): Promise<void> {
  const [garden] = await Promise.all([
    Garden.create(canvas, pickLevel(touch)),
    document.fonts.load('400 480px "Young Serif"', 'Field'),
  ]);
  const visitor = new Visitor(canvas, find('thumb'), calm);
  if (calm) shared.uWind.value = 0.3;

  // Start on a path, looking along it to the first arch.
  const [x, z] = fromPathGrid(0, -PATH_SPACING_Z * 0.5 + 25);
  const [ax, az] = fromPathGrid(0, -PATH_SPACING_Z * 0.5);
  const facing = Math.atan2(x - ax, z - az);
  visitor.placeAt(x, z, facing);
  visitor.aim(garden.camera);

  const title = new Title('Field', 'Young Serif');
  /** How far the opening view looks down, in radians. */
  let nod = 0;
  // The words must not run into the title. Where they would, the title moves to
  // the right if there is room, or else the view dips a little to raise it.
  const placeTitle = () => {
    const { camera } = garden;
    const GAP = 24;
    nod = 0;
    visitor.aim(camera);
    title.place(camera, facing, 0);
    const name = title.frame(camera);
    const words = lead.getBoundingClientRect();
    if (name.bottom + GAP <= words.top || words.right <= name.left) return;
    const beside = words.right + GAP * 2;
    if (beside + name.right - name.left + GAP <= innerWidth) {
      title.place(camera, facing, (beside - name.left) / innerWidth);
    } else {
      const focal = innerHeight / 2 / Math.tan((camera.fov * Math.PI) / 360);
      const angle = (y: number) => Math.atan((y - innerHeight / 2) / focal);
      nod = angle(name.bottom) - angle(words.top - GAP);
    }
  };
  placeTitle();
  garden.scene.add(title.mesh);
  let titleOpacity = 1;
  let visited = false;

  garden.update(visitor.position, 0, Infinity);

  /** Shows the garden, then the greeting. */
  const reveal = () => {
    document.documentElement.dataset.ready = '';
    enter.disabled = false;
    enter.textContent = 'Walk in';
  };
  let drawn = 0;

  const timer = new Timer();
  timer.connect(document);
  garden.renderer.setAnimationLoop((now) => {
    timer.update(now);
    const frame = timer.getDelta();
    const dt = Math.min(frame, 0.05);
    visitor.update(dt, (p) => garden.arches.collide(p));
    visitor.aim(garden.camera);
    garden.camera.rotation.x -= nod * titleOpacity;
    if (!visited && !calm) {
      const t = timer.getElapsed();
      garden.camera.rotation.y += Math.sin(t * 0.21) * 0.018;
      garden.camera.position.y += Math.sin(t * 0.34) * 0.03;
    }
    if (visited && titleOpacity > 0) {
      titleOpacity = MathUtils.clamp(titleOpacity - dt / 1.6, 0, 1);
      title.opacity = titleOpacity;
    }
    garden.update(visitor.position, timer.getElapsed(), 3);
    garden.adapt(frame);
    garden.render();
    // The first frames build the shaders and take longest. Only then is it all there.
    if (drawn < 3 && ++drawn === 3) reveal();
  });

  addEventListener('resize', () => {
    garden.resize();
    if (!visited) placeTitle();
  });

  enter.addEventListener('click', () => {
    visited = true;
    if (calm) nod = 0;
    gate.hidden = true;
    stop.hidden = !touch;
    void visitor.start(touch);
  });
  stop.addEventListener('click', () => visitor.pause());
  visitor.onPause = () => {
    lead.textContent = 'The roses will wait.';
    enter.textContent = 'Keep walking';
    gate.hidden = false;
    stop.hidden = true;
    enter.focus({ preventScroll: true });
  };

  // Phones may drop the graphics context in the background. The painted sky and
  // distant bushes live only on the graphics card, so start again when it returns.
  canvas.addEventListener('webglcontextrestored', () => location.reload());

  if (import.meta.env.DEV) Object.assign(window, { garden, visitor });
}

open().catch((error: unknown) => {
  console.error(error);
  document.documentElement.dataset.failed = '';
  lead.textContent = error instanceof TextureError
    ? 'Some of the garden did not arrive. Check the connection, then reload the page.'
    : 'This garden is drawn with WebGL 2, and this browser could not start it. Turn on hardware acceleration in the browser settings, or open the page in another browser.';
  enter.hidden = true;
  find('controls').hidden = true;
});
