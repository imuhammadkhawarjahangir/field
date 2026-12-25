import { Color, Vector3, type Texture } from 'three';
import skyLight from './sky-light.json';
import { PALETTE } from './terrain';

const SUN_ELEVATION = 0.21;
export const SUN_AZIMUTH = 0.62; // radians to the right of -z, the way the visitor first looks

const texture = () => ({ value: null as Texture | null });

/** Uniform objects shared by reference between every material in the garden. */
export const shared = {
  uTime: { value: 0 },
  uPlayer: { value: new Vector3() },
  uWind: { value: 1 },
  uPalette: { value: PALETTE },
  uSunDir: {
    value: new Vector3(
      Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
      Math.sin(SUN_ELEVATION),
      -Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
    ),
  },
  uSunColor: { value: new Color(1.0, 0.76, 0.47).multiplyScalar(5.4) },
  /** Light bounced back up from the ground and the flowers. */
  uGroundLight: { value: new Color(0.3, 0.24, 0.14).multiplyScalar(0.7) },
  /** Light from the photographed sky, as spherical harmonics. */
  uSkyLight: { value: skyLight.map(([r, g, b]) => new Vector3(r, g, b)) },
  uShadowRadius: { value: 24 },
  uSky: texture(),
  /** Mip level of the sky that is blurred enough to stand in for haze. */
  uHazeLevel: { value: 5 },
  uLeaf: texture(),
  uLeafNormal: texture(),
  uPetal: texture(),
  uBark: texture(),
  uBarkNormal: texture(),
};

/**
 * Switches read by the shaders, set once before any material is made:
 * FINE adds surface normals and reflections, DIRECT develops the picture in the
 * material itself because there is no camera pass to do it afterwards.
 */
export const shaderSwitches: Record<string, string> = {};
