/** GLSL shared by every material: lighting, haze, wind, dithering and the final look. */

export const UNIFORMS_GLSL = /* glsl */ `
uniform float uTime;
uniform float uWind;
uniform vec3 uPlayer;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyLight[9];
uniform vec3 uGroundLight;
uniform float uShadowRadius;
uniform samplerCube uSky;
uniform float uHazeLevel;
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
/** Shadows of the clouds drifting over the field. */
float cloudShade(vec2 p) {
  vec2 q = p * 0.0105 - uTime * vec2(0.014, 0.01) * uWind;
  float n = valueNoise(q) * 0.68 + valueNoise(q * 2.7 + 11.0) * 0.32;
  return mix(0.34, 1.0, smoothstep(0.27, 0.52, n));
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

/** Distance fades into the colour the photographed sky has at that point of the horizon. */
export const HAZE_GLSL = /* glsl */ `
vec3 hazeColor(vec3 dir) {
  return textureLod(uSky, vec3(dir.x, 0.13 * length(dir.xz) + 1e-4, dir.z), uHazeLevel).rgb;
}
vec3 applyHaze(vec3 color, vec3 world) {
  vec3 ray = world - cameraPosition;
  float d = length(ray);
  float low = mix(1.9, 0.75, smoothstep(-7.0, 6.0, world.y));
  float amount = 1.0 - exp(-pow(d * 0.0031 * low, 1.3));
  return mix(color, hazeColor(ray / max(d, 1e-3)), amount);
}
`;

export const LIGHT_GLSL = /* glsl */ `
/** Skylight falling on a surface, plus what the ground throws back. */
vec3 ambientLight(vec3 n) {
  vec3 e = uSkyLight[0] * 0.886227
    + (uSkyLight[1] * n.y + uSkyLight[2] * n.z + uSkyLight[3] * n.x) * 1.023328
    + (uSkyLight[4] * n.x * n.y + uSkyLight[5] * n.y * n.z + uSkyLight[7] * n.x * n.z) * 0.858086
    + uSkyLight[6] * (0.743125 * n.z * n.z - 0.247708)
    + uSkyLight[8] * 0.429043 * (n.x * n.x - n.y * n.y);
  return max(e, 0.0) * 0.5 + uGroundLight * (0.5 - 0.5 * n.y);
}
/** Occlusion that lets light bounce between bright surfaces, so deep petals glow instead of greying. */
vec3 bouncedOcclusion(float ao, vec3 albedo) {
  vec3 a = 2.0404 * albedo - 0.3324;
  vec3 b = -4.7951 * albedo + 0.6417;
  vec3 c = 2.7552 * albedo + 0.6903;
  return max(vec3(ao), ((ao * a + b) * ao + c) * ao);
}
/** Thin plant matter lit by the sun and the sky. Polish fades reflections out where they would only glitter. */
vec3 lightFoliage(vec3 albedo, vec3 n, vec3 v, float ao, float sun, float thin, float rough, float velvet, float polish) {
  // At the edge of a triangle these can overshoot a little, and a negative colour turns into a bright speck.
  albedo = max(albedo, vec3(1e-4));
  ao = clamp(ao, 0.0, 1.0);
  thin = clamp(thin, 0.0, 1.0);
  float ndl = dot(n, uSunDir);
  float ndv = clamp(dot(n, v), 0.02, 1.0);
  float wrap = 0.15 * (1.0 - velvet);
  float front = max((ndl + wrap) / (1.0 + wrap), 0.0);
  // Light that enters the far side and leaves this one, strongest when looking towards the sun.
  float through = max(-ndl, 0.0) * 0.6 + pow(max(dot(-v, uSunDir), 0.0), 6.0) * 0.55;
  vec3 glow = pow(albedo, vec3(0.72)) * mix(vec3(1.25, 1.2, 0.5), vec3(1.15, 0.95, 0.9), velvet) * through * thin;

  vec3 h = normalize(v + uSunDir);
  float ndh = max(dot(n, h), 0.0);
  float a2 = pow(rough, 4.0);
  float lobe = ndh * ndh * (a2 - 1.0) + 1.0;
  float fresnel = 0.04 + 0.96 * pow(1.0 - max(dot(v, h), 0.0), 5.0);
  float spec = min(a2 / (3.1416 * lobe * lobe), 12.0) * fresnel * max(ndl, 0.0) * 0.6 / max(ndv + max(ndl, 0.0), 0.25);
  // Petals are covered in tiny domes that catch light at grazing angles.
  float fuzz = velvet * pow(1.0 - ndv, 3.0) * 0.32;

  vec3 lit = uSunColor * sun * mix(ao, 1.0, 0.45) * (albedo * (front + fuzz * max(ndl + 0.4, 0.0)) + glow + spec);
  vec3 sky = ambientLight(n);
  lit += albedo * sky * bouncedOcclusion(ao, albedo) * (1.0 + fuzz);
  // Some skylight passes straight through a leaf as well.
  #ifdef FINE
    lit += albedo * ambientLight(-n) * thin * 0.3 * ao;
    if (polish > 0.0) {
    vec3 r = reflect(-v, n);
    float edge = (0.03 + 0.4 * pow(1.0 - ndv, 5.0)) * (1.0 - rough * 0.8) * polish;
    lit += textureLod(uSky, vec3(r.x, abs(r.y) + 0.05, r.z), 3.0 + rough * 4.0).rgb * edge * ao * ao * (1.0 - velvet * 0.7);
    }
  #else
    lit += albedo * sky * thin * 0.22 * ao;
  #endif
  return min(lit, vec3(9.0));
}
/** Bends a normal by a tangent-space one, working the tangents out from the texture coordinates. */
vec3 bendNormal(vec3 n, vec3 world, vec2 uv, vec2 slope) {
  vec3 q0 = dFdx(world), q1 = dFdy(world);
  vec2 st0 = dFdx(uv), st1 = dFdy(uv);
  vec3 q1p = cross(q1, n), q0p = cross(n, q0);
  vec3 t = q1p * st0.x + q0p * st1.x;
  vec3 b = q1p * st0.y + q0p * st1.y;
  float scale = max(dot(t, t), dot(b, b));
  if (scale <= 0.0) return n;
  return normalize(n + (t * slope.x + b * slope.y) * inversesqrt(scale));
}
`;

/**
 * Fades a surface through the pixel's coverage samples. A little noise hides the
 * steps between the few samples there are.
 */
export const FADE_GLSL = /* glsl */ `
float fadeCover(float alpha, vec2 fade) {
  float f = min(fade.x, fade.y);
  if (f >= 1.0) return alpha;
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  return alpha * clamp(f * 1.25 + (noise - 0.5) * 0.25 - 0.125, 0.0, 1.0);
}
`;

export const SHADOW_PARS_VERTEX = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>
`;

/** Declares the shared uniforms as well, because the shadow function needs them. */
export const SHADOW_PARS_FRAGMENT = /* glsl */ `
#include <common>
${UNIFORMS_GLSL}
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
/** Shadow map near the visitor, easing to an estimate where the map ends. */
float sunShadow(vec3 world, float estimate) {
  float edge = smoothstep(uShadowRadius * 0.72, uShadowRadius, distance(world.xz, uPlayer.xz));
  return edge >= 1.0 ? estimate : mix(getShadowMask(), estimate, edge);
}
`;

/** Film response: an AgX curve with a little extra contrast and colour, then sRGB. */
export const DEVELOP_GLSL = /* glsl */ `
vec3 develop(vec3 color) {
  const float exposure = 0.86;
  const mat3 inset = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
    0.0784335999999992, 0.878468636469772, 0.0784336,
    0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  const mat3 outset = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
    -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
    -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  vec3 x = inset * max(color * exposure, 0.0);
  x = clamp((log2(max(x, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 x2 = x * x, x4 = x2 * x2;
  x = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  x = pow(max(x, 0.0), vec3(1.3));
  float luma = dot(x, vec3(0.2126, 0.7152, 0.0722));
  x = luma + (x - luma) * 1.24;
  x = pow(max(outset * x, 0.0), vec3(2.2));
  return clamp(x, 0.0, 1.0);
}
`;

/** Ends a material's main(): develops the picture here, or leaves that to the camera. */
export const OUTPUT_GLSL = /* glsl */ `
#ifdef DIRECT
  gl_FragColor.rgb = develop(gl_FragColor.rgb);
  #include <colorspace_fragment>
#endif
`;
