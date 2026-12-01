// @ts-check
// AUDIT 68 S17-fog-glsl-dup (2026-09-24): THE FOG LAW, ONE HOME. Every world
// pass fogs by the same factor - renderer.js's seven programs, the water
// surface and the lighting lane's five - and it was pasted into nine of
// them; DS1's exp2 mode had to be added to every copy. A leaf with no
// imports, as cloudShadow.js is, so the classic page's static graph grows by
// this file alone (BANTHA1: and the jungle's haze law, render/hazeGlsl.js -
// its one import, itself a leaf). Each shader declares its own uniforms (uFogMode,
// uFogDensity, uFogRange, uCamPos); renderer.js's setFog/_uploadFog is
// their one producer.
//
// DW-C (2026-09-25): AND THE SEA'S. Iliac Puddle No More 1.2.2 (jet082)
// closes the view under its carved sea with a post effect of its own -
// UnderwaterDistanceFog.shader, over the camera's image and depth: the
// light absorbed per channel and scattered back in over the distance the
// ray travels IN THE WATER (a ray that climbs out through the surface stops
// counting there), the whole darkened with the camera's depth, and closed
// to the fog colour over a near band and a far one. The port's classic
// frame has no depth to read, so the same arithmetic runs per fragment,
// after the world fog, in every program that takes this block: the
// affine map a pixel's colour goes through is the one its own distance
// sets, and an alpha blend of two fogged fragments is the fog of the blend
// wherever they share a distance - the surface and everything seen
// through it do, the ray being capped at the surface for both. The sky,
// which no program here draws, takes the same map in its own pass
// (deepWatersRender.js drawSkyFog). Its one uniform is declared here with
// its only reader: five vec4s from world/deepWater/deepWaterLook.js
// distanceFogUniforms, [0].x 0 when the effect is off (renderer.js
// setWaterFog - a frame's, cleared by beginFrame).

/**
 * TV1 (2026-09-27, bible/06-Systems/Travel-View.md): THE FOCUS - where the world is EXPERIENCED from, which is the
 * camera until the travel view lifts the camera hundreds of metres over the traveller. Mac: "Every detail like weather
 * patterns, should be 1:1 in this mode." The fog is the traveller's: a rain the traveller sees 300 m through is drawn
 * as the rain it is where they stand - a clear round of ground about them closing to the weather's colour - and not as
 * a camera 450 m up in the same air. (The sun's cascades stand about the same point by their own word: the shadow
 * pass is rendered about it and hands the receivers `uSunOrigin` - render/shadowPass.js SHADOW_GLSL.) Everything else
 * a shader reads off the eye - the specular, the facing flip, the water's fresnel - stays the camera's.
 *
 * `uFocus` is a vec4 whose w says whether it is set: a program the renderer never uploads it to, or a frame with no
 * travel view, reads (0,0,0,0) and falls back to uCamPos - so the default is today's law exactly, and a pass left
 * out of the upload fogs from the camera rather than from the world's origin. FOG_GLSL is its one home: every
 * program takes the fog block once, and no other block declares it (the shader evaluator, test/glsl.mjs, takes no
 * preprocessor, and a second declaration is a compile error).
 */
import { HAZE_LAW_GLSL } from './hazeGlsl.js'; // BANTHA1: the jungle's haze - its one import, itself a leaf

export const FOCUS_GLSL = `uniform vec4 uFocus;
vec3 focusOrigin() { return uFocus.w > 0.5 ? uFocus.xyz : uCamPos; }`;

/** STAGE1: Procedural underwater/bed caustics (0-loop interference pattern). */
export const CAUSTICS_GLSL = `
float waterCausticAt(vec2 p, float t, vec2 wind) {
  vec2 drift = wind * (t * 0.35);
  vec2 a = p * 1.15 + drift;
  vec2 b = mat2(0.8, -0.6, 0.6, 0.8) * (p * 1.65 - drift * 0.7);
  float w1 = sin(a.x + sin(a.y * 1.3 + t * 1.7)) * cos(a.y + cos(a.x * 1.1 - t * 1.4));
  float w2 = sin(b.x + cos(b.y * 1.4 - t * 2.1)) * cos(b.y + sin(b.x * 1.2 + t * 1.8));
  float r = clamp(1.0 - abs(w1 + w2) * 0.5, 0.0, 1.0);
  float r2 = r * r;
  return r2 * r2 * r2;
}`;

/** fogFactorAt(worldPos): 1 unfogged, 0 all fog. uFogMode 0 off, 1 linear
 *  over uFogRange (start, end), 2 exp, 3 exp2 (DS1: FogMode.ExponentialSquared).
 *  BANTHA1: and the jungle's haze over it (render/hazeGlsl.js hazeAt - a
 *  transmittance, so the two multiply); weatherFogAt(worldPos) the weather's
 *  half alone, for a pass that holds that half to a law of its own (the
 *  water's sea haze, render/waterSurface.js).
 *  dwWaterFog(colour, worldPos): the Deep Waters distance fog over a
 *  finished colour (the colour back unchanged while it is off);
 *  dwWaterFogAdd(colour, worldPos): an ADDED colour's share of it. */
export const FOG_GLSL = `${FOCUS_GLSL}
${HAZE_LAW_GLSL}
uniform vec4 uHeightFog;     // STAGE1: x baseY, y falloff, z density (0 = off), w maxOpacity
uniform vec4 uSunFogDir;     // STAGE1: xyz unit dir toward sun, w glow strength (0 = off)
uniform vec3 uSunFogColor;   // STAGE1: display-space warm sun scatter colour
uniform float uCausticTime;  // STAGE1: underwater caustics clock (0 = off)
float weatherFogAt(vec3 worldPos) {
  if (uFogMode == 0) return 1.0;
  float d = length(worldPos - focusOrigin());   // TV1: the traveller's eye under the travel view, the camera otherwise
  if (uFogMode == 1) {
    return clamp((uFogRange.y - d) / max(uFogRange.y - uFogRange.x, 1e-4), 0.0, 1.0);
  }
  if (uFogMode == 3) { float f = uFogDensity * d; return exp(-f * f); }   // DS1: FogMode.ExponentialSquared
  return exp(-uFogDensity * d);
}
float heightFogFactorAt(vec3 worldPos) {
  if (uHeightFog.z <= 0.0 || uFogMode == 0) return 1.0;
  vec3 o = focusOrigin();
  float dist = length(worldPos - o);
  if (dist <= 1.0) return 1.0;
  float k = uHeightFog.y;
  float y0 = clamp(o.y - uHeightFog.x, -10.0, 200.0);
  float y1 = clamp(worldPos.y - uHeightFog.x, -10.0, 200.0);
  float dy = y1 - y0;
  float avg = abs(dy) < 1e-3 ? exp(-k * y0) : (exp(-k * y0) - exp(-k * y1)) / (k * dy);
  float f = exp(-uHeightFog.z * dist * max(avg, 0.0));
  return mix(1.0 - uHeightFog.w, 1.0, f);
}
vec3 atmoFogDelta(vec3 worldPos, vec3 fogColor) {
  if (uSunFogDir.w <= 0.0) return vec3(0.0);
  vec3 r = worldPos - focusOrigin();
  float rl = length(r);
  if (rl < 1e-4) return vec3(0.0);
  float s = max(dot(r / rl, uSunFogDir.xyz), 0.0);
  float s2 = s * s; float s4 = s2 * s2;
  return (uSunFogColor - fogColor) * (s4 * s4 * uSunFogDir.w);
}
float fogFactorAt(vec3 worldPos) {
  vec3 o = focusOrigin();
  float d = length(worldPos - o);
  float wf = 1.0;
  if (uFogMode == 1) wf = clamp((uFogRange.y - d) / max(uFogRange.y - uFogRange.x, 1e-4), 0.0, 1.0);
  else if (uFogMode == 3) { float f = uFogDensity * d; wf = exp(-f * f); }
  else if (uFogMode != 0) wf = exp(-uFogDensity * d);
  float hf = 1.0;
  if (uHeightFog.z > 0.0 && uFogMode != 0 && d > 1.0) {
    float k = uHeightFog.y;
    float y0 = clamp(o.y - uHeightFog.x, -10.0, 200.0);
    float y1 = clamp(worldPos.y - uHeightFog.x, -10.0, 200.0);
    float dy = y1 - y0;
    float avg = abs(dy) < 1e-3 ? exp(-k * y0) : (exp(-k * y0) - exp(-k * y1)) / (k * dy);
    hf = mix(1.0 - uHeightFog.w, 1.0, exp(-uHeightFog.z * d * max(avg, 0.0)));
  }
  return wf * hazeAt(worldPos, o) * hf;
}   // BANTHA1 + STAGE1
uniform vec4 uDwFog[5];   // DW-C: on, sea Y, vision, strength | absorb rgb, scatter per m | in-scatter rgb, darkening | fog rgb, far factor | far start, far end, sky distance, -
float dwWaterDistance(vec3 worldPos) {   // the ray's length in the water: capped where it climbs through the surface
  vec3 r = worldPos - uCamPos;
  float dist = length(r);
  float toSurface = uDwFog[0].y - uCamPos.y;
  float dy = r.y / max(dist, 1e-6);
  return (dy > 1e-4 && toSurface > 0.0) ? min(toSurface / dy, dist) : dist;
}
float dwWaterClose(float d) {   // the two bands' closing to the fog colour
  float v = uDwFog[0].z;
  return max(smoothstep(0.5 * v, 1.45 * v, d), uDwFog[3].w * smoothstep(uDwFog[4].x, uDwFog[4].y, d));
}
vec3 dwWaterFogAt(vec3 col, float d) {
  vec3 c = (col * exp(-d * uDwFog[1].xyz) + (1.0 - exp(-d * uDwFog[1].w)) * uDwFog[2].xyz) * uDwFog[2].w;
  return mix(c, uDwFog[3].xyz, dwWaterClose(d));
}
vec3 dwWaterFog(vec3 col, vec3 worldPos) {
  if (uDwFog[0].x < 0.5) return col;
  return dwWaterFogAt(col, dwWaterDistance(worldPos));
}
vec3 dwWaterFogAdd(vec3 add, vec3 worldPos) {
  if (uDwFog[0].x < 0.5) return add;
  float d = dwWaterDistance(worldPos);
  return add * exp(-d * uDwFog[1].xyz) * uDwFog[2].w * (1.0 - dwWaterClose(d));
}`;
