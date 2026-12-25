import { Color, Vector3 } from 'three';
import { PALETTE } from './terrain';

const SUN_ELEVATION = 0.34;
const SUN_AZIMUTH = 0.62; // radians to the right of -z, the way the visitor first looks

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
  uSunColor: { value: new Color(1.0, 0.8, 0.56).multiplyScalar(3.1) },
  uSkyLight: { value: new Color(0.62, 0.74, 0.95).multiplyScalar(0.95) },
  uShadowRadius: { value: 24 },
  uGroundLight: { value: new Color(0.3, 0.27, 0.15).multiplyScalar(0.8) },
};
