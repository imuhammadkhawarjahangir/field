import type { FieldQuality } from './plants/beds';

export interface Quality extends FieldQuality {
  shadowRadius: number;
  /** Side of the shadow map in pixels, per cascade where there are two. */
  shadowMap: number;
  /** Two shadow maps, a sharp one close by and a wide one, instead of one. */
  cascades: boolean;
  sky: number;
  /** Tufts of grass, and the side of the square around the visitor that they fill. */
  grass: number;
  grassTile: number;
  petals: number;
  /** Daisies and other small flowers in the grass, over the same square. */
  daisies: number;
  maxPixelRatio: number;
  /** Below this the flowers turn soft, which is worse than a few lost frames. */
  minPixelRatio: number;
  /** Surface normals and reflections. */
  fine: boolean;
  /** Draw through a camera: crevice shading, glow, focus and film grain. */
  camera: boolean;
}

/** The fastest graphics cards. */
const ultra: Quality = {
  farRadius: 230,
  bands: [
    { detail: 0, until: 2.8 },
    { detail: 1, until: 9 },
    { detail: 2, until: 27 },
    { detail: 3, until: 62 },
  ],
  casters: [
    { detail: 2, until: 12 },
    { detail: 3, until: 46 },
  ],
  variants: { garden: 4, emperor: 5, tipped: 2, tulip: 3, lavender: 3 },
  shadowRadius: 46,
  shadowMap: 4096,
  cascades: true,
  sky: 1024,
  grass: 130000,
  grassTile: 38,
  petals: 9000,
  daisies: 26000,
  maxPixelRatio: 2,
  minPixelRatio: 0.8,
  fine: true,
  camera: true,
};

/** Computers with their own graphics card. */
const high: Quality = {
  ...ultra,
  farRadius: 180,
  bands: [
    { detail: 0, until: 1.8 },
    { detail: 1, until: 5 },
    { detail: 2, until: 16 },
    { detail: 3, until: 38 },
  ],
  casters: [
    { detail: 2, until: 7 },
    { detail: 3, until: 32 },
  ],
  variants: { garden: 3, emperor: 4, tipped: 2, tulip: 2, lavender: 2 },
  shadowRadius: 32,
  shadowMap: 2048,
  grass: 55000,
  grassTile: 27,
  petals: 4500,
  daisies: 13000,
  maxPixelRatio: 1.5,
};

/** Laptops and desktops that share memory with the processor. */
const medium: Quality = {
  farRadius: 125,
  bands: [
    { detail: 1, until: 2.2 },
    { detail: 2, until: 5.5 },
    { detail: 3, until: 12.5 },
  ],
  casters: [{ detail: 3, until: 13 }],
  variants: { garden: 3, emperor: 3, tipped: 1, tulip: 2, lavender: 2 },
  shadowRadius: 13,
  shadowMap: 1024,
  cascades: false,
  sky: 768,
  grass: 15000,
  grassTile: 16,
  petals: 1500,
  daisies: 4200,
  maxPixelRatio: 1,
  minPixelRatio: 0.72,
  fine: false,
  camera: false,
};

/** Recent iPhones, tuned for the 15 Pro Max: a small picture, so more can go into each part of it. */
const handheld: Quality = {
  ...ultra,
  farRadius: 135,
  bands: [
    { detail: 0, until: 1.2 },
    { detail: 1, until: 3 },
    { detail: 2, until: 8 },
    { detail: 3, until: 18 },
  ],
  casters: [{ detail: 3, until: 16 }],
  variants: { garden: 3, emperor: 3, tipped: 1, tulip: 2, lavender: 2 },
  shadowRadius: 16,
  shadowMap: 1536,
  cascades: false,
  sky: 768,
  grass: 22000,
  grassTile: 18,
  petals: 1800,
  daisies: 5500,
  minPixelRatio: 1.2,
};

/** Other phones and tablets. */
const light: Quality = {
  ...medium,
  farRadius: 100,
  bands: [
    { detail: 1, until: 1.8 },
    { detail: 2, until: 5 },
    { detail: 3, until: 12 },
  ],
  casters: [{ detail: 3, until: 11 }],
  shadowRadius: 11,
  sky: 512,
  grass: 11000,
  grassTile: 14,
  petals: 1000,
  daisies: 2400,
  maxPixelRatio: 1.5,
};

export const LEVELS = { ultra, high, medium, handheld, light };
export type Level = keyof typeof LEVELS;

const FASTEST =
  /RTX (3080|3090|40[789]0|50[789]0|A[4-6]000)|RX (6[89]\d\d|7[89]\d\d|90\d\d)|Apple M\d+ (Max|Ultra)/i;
const SHARED = /intel|uhd graphics|iris|radeon\(tm\) graphics|vega \d+ graphics|swiftshader|llvmpipe|basic render/i;

/**
 * Safari hides which chip an iPhone has, but the screen gives it away: these
 * heights in points only came with the A16 and later.
 */
function isRecentIphone(): boolean {
  const tall = Math.max(screen.width, screen.height);
  return /iPhone/.test(navigator.userAgent) && devicePixelRatio === 3 && [852, 874, 912, 932, 956].includes(tall);
}

/** Reads the name of the graphics card. Null when the browser has no WebGL 2. */
function graphicsCard(): string | null {
  const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
  if (!gl) return null;
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return name;
}

/** Suits the detail to the machine. Adding ?detail=ultra (or another level) to the address overrides it. */
export function pickLevel(touch: boolean): Level {
  const asked = new URLSearchParams(location.search).get('detail');
  if (asked && asked in LEVELS) return asked as Level;
  if (touch) return isRecentIphone() ? 'handheld' : 'light';
  const card = graphicsCard() ?? '';
  if (FASTEST.test(card)) return 'ultra';
  return SHARED.test(card) && !/arc/i.test(card) ? 'medium' : 'high';
}
