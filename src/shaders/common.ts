/** GLSL shared by every material: lighting, haze, wind and dithering. */

export const UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform float uWind;
uniform vec3 uPlayer;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyLight;
uniform vec3 uGroundLight;
uniform float uShadowRadius;
`;

export const NOISE_GLSL = /* glsl */ `
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float valueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) { s += a * valueNoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
`;

/** Travelling gusts. Returns a horizontal lean in metres for a point at full flex. */
export const WIND_GLSL = /* glsl */ `
vec2 windLean(vec2 p, float phase) {
  const vec2 dir = vec2(0.82, 0.57);
  float along = dot(p, dir);
  float gust = 0.5 + 0.5 * sin(along * 0.16 - uTime * 0.9 + sin(p.x * 0.07 - p.y * 0.05) * 1.6);
  float sway = sin(uTime * 1.7 + phase * 6.283 + along * 0.4);
  return uWind * (dir * (0.02 + 0.085 * gust * gust) + vec2(-dir.y, dir.x) * sway * 0.018 + dir * sway * 0.014);
}
`;

/** Horizon colour in a direction, warm towards the sun and cool away from it. */
export const HAZE_GLSL = /* glsl */ `
vec3 hazeColor(vec3 dir) {
  vec2 flat_ = normalize(dir.xz + 1e-5);
  float toSun = max(dot(flat_, normalize(uSunDir.xz)) * 0.5 + 0.5, 0.0);
  vec3 cool = vec3(0.56, 0.66, 0.79);
  vec3 warm = vec3(1.22, 0.9, 0.62);
  return mix(cool, warm, pow(toSun, 2.6));
}
vec3 applyHaze(vec3 color, vec3 world) {
  vec3 ray = world - cameraPosition;
  float d = length(ray);
  float low = mix(1.7, 0.75, smoothstep(-7.0, 6.0, world.y));
  float amount = 1.0 - exp(-pow(d * 0.0031 * low, 1.3));
  return mix(color, hazeColor(ray / max(d, 1e-3)), amount);
}
`;

/** Thin, translucent plant matter lit by one sun and a sky. */
export const FOLIAGE_LIGHT_GLSL = /* glsl */ `
vec3 lightFoliage(vec3 albedo, vec3 n, vec3 v, float ao, float shadow, float thin, float gloss) {
  float ndl = dot(n, uSunDir);
  float front = max((ndl + 0.2) / 1.2, 0.0);
  float through = max(-ndl, 0.0) * 0.55 + pow(max(dot(-v, uSunDir), 0.0), 5.0) * 0.7;
  vec3 glow = pow(albedo, vec3(0.82)) * through * thin;
  vec3 h = normalize(v + uSunDir);
  float spec = pow(max(dot(n, h), 0.0), 38.0) * gloss;
  float occluded = mix(ao, 1.0, 0.35);
  vec3 sun = uSunColor * shadow * occluded;
  vec3 ambient = mix(uGroundLight, uSkyLight, n.y * 0.5 + 0.5) * ao;
  return sun * (albedo * front + glow + spec) + albedo * ambient;
}
`;

/** Screen-door noise used to cross-fade between levels of detail. */
export const DITHER_GLSL = /* glsl */ `
float ditherNoise() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
}
`;

export const SHADOW_PARS_VERTEX = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
`;

export const SHADOW_PARS_FRAGMENT = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
/** Shadow map near the visitor, easing to an average value where the map ends. */
float sunShadow(vec3 world) {
  float edge = smoothstep(uShadowRadius * 0.72, uShadowRadius, distance(world.xz, uPlayer.xz));
  return edge >= 1.0 ? 0.8 : mix(getShadowMask(), 0.8, edge);
}
`;

export const OUTPUT_GLSL = /* glsl */ `
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;
