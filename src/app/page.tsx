"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import textImg from "./assets/text.png";

const CONFIG = {
  horizon: 0.38,
  cameraHeight: 0.11,
  exposure: 1.15,
  seed: 12.0,
  maxDpr: 1.75,
  leafTop: 0.12,
  leafBottom: 0.36,
  leafWidth: 0.54,
  leafSeed: 4.0,
};

const VERT = /* glsl */ `#version 300 es
in vec2 aPos;
void main() {
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;

uniform vec2  uRes;
uniform float uTime;
uniform float uMotion;
uniform float uDpr;
uniform float uHorizon;
uniform float uCamH;
uniform float uExposure;
uniform float uLeafTop;
uniform float uLeafBottom;
uniform float uLeafWidth;
uniform float uLeafSeed;

out vec4 outColor;

/* ---------- noise helpers ---------- */
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = ROT * p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}
float ridged(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) {
    float n = 1.0 - abs(noise(p) * 2.0 - 1.0);
    v += a * n * n;
    p = ROT * p * 2.1 + 9.2;
    a *= 0.5;
  }
  return v;
}
float ring(float r, float R, float w) {
  float fw = max(w, fwidth(r) * 1.25);
  float d = (r - R) / fw;
  return exp(-d * d) * (w / fw);
}

/* ---------- palette ---------- */
const vec3 MAGENTA = vec3(0.95, 0.30, 0.80);
const vec3 PINK    = vec3(1.00, 0.40, 0.66);
const vec3 PURPLE  = vec3(0.50, 0.17, 0.74);
const vec3 VIOLET  = vec3(0.45, 0.22, 0.88);
const vec3 INDIGO  = vec3(0.22, 0.25, 0.88);
const vec3 CYAN    = vec3(0.25, 0.80, 1.00);
const vec3 RED     = vec3(0.95, 0.16, 0.24);
const vec3 EMBER   = vec3(1.00, 0.42, 0.26);

vec3 palette(float h) {
  vec3 c = mix(INDIGO, VIOLET, smoothstep(0.00, 0.16, h));
  c = mix(c, PURPLE,  smoothstep(0.14, 0.30, h));
  c = mix(c, MAGENTA, smoothstep(0.30, 0.46, h));
  c = mix(c, PINK,    smoothstep(0.46, 0.60, h));
  c = mix(c, RED,     smoothstep(0.62, 0.78, h));
  c = mix(c, EMBER,   smoothstep(0.93, 1.00, h) * 0.7);
  return c;
}

/* ---------- LEAF / SCATTERED TRANSLUCENT LEAVES ---------- */
vec3 gHalo = vec3(0.0);

vec4 petal(vec2 P, vec2 center, float tilt, float halfSpan, float thick, float arch,
           float sd, vec3 colInner, vec3 colOuter, vec3 colRim, float lightBoost) {
  sd += uLeafSeed;
  float ph = uMotion * 0.65 + sd * 0.7;
  // Gentle in-place floating / breathing without changing leaf position
  float dynTilt = tilt + 0.028 * sin(ph);
  float dynArch = arch + 0.018 * cos(ph * 0.85);

  vec2 dP = P - center;
  float ca = cos(dynTilt), sa = sin(dynTilt);
  float u =  ca * dP.x + sa * dP.y;
  float v = -sa * dP.x + ca * dP.y;

  float xn = u / halfSpan;
  if (abs(xn) > 1.25) return vec4(0.0);

  // Asymmetric organic warp + gentle in-place floating undulation
  float floatWave = sin(xn * 2.4 + ph * 1.15) * thick * 0.14
                  + sin(xn * 4.5 - ph * 0.80) * thick * 0.05;
  float warpY = (fbm(vec2(xn * 1.8, 1.3) + sd + vec2(uMotion * 0.05, 0.0)) - 0.5) * thick * 0.65 + floatWave;
  float x2 = xn * xn;
  float vc = v - dynArch * x2 - warpY;
  float s = vc / thick;
  if (abs(s) > 1.9) return vec4(0.0);

  // Broad, rounded, cupped flower petal silhouette (full upper lobe, tapered cupped base)
  float upperLobe = pow(max(0.0, 1.0 - x2), 0.36) * (0.96 + 0.14 * sin(xn * 2.4 + sd));
  float lowerCup  = pow(max(0.0, 1.0 - x2), 0.68) * 0.74;
  float profile = vc >= 0.0 ? upperLobe : lowerCup;

  // Softly scalloped, organic ruffled petal margin with gentle silk ripple
  float sideSign = vc >= 0.0 ? 1.0 : -1.0;
  vec2 flow = vec2(uMotion * 0.08, uMotion * 0.05);
  float ruffle = (fbm(vec2(xn * 3.2 + sideSign * 1.5, s * 1.2) + sd + flow) - 0.5) * 0.38
               + (fbm(vec2(xn * 7.5 + sideSign * 0.8, s * 2.1) + sd * 1.7 - flow * 0.7) - 0.5) * 0.15;
  ruffle *= smoothstep(1.02, 0.15, abs(xn));

  float d = abs(s) - profile * (1.0 + ruffle);
  float endMask = 1.0 - smoothstep(0.90, 1.05, abs(xn));

  float aa = max(fwidth(d), 0.012);
  float mask = (1.0 - smoothstep(-aa, aa, d)) * endMask;

  gHalo += colRim * exp(-max(d, 0.0) * 8.0) * endMask * 0.014;

  if (mask <= 0.001) return vec4(0.0);

  // Fine radial leaf veins & silk striations
  float veinCoord = atan(u, vc + thick * 2.0);
  float warp = fbm(vec2(xn * 3.2, s * 2.4) + sd + flow * 0.5) * 3.0;
  float veinMain = pow(0.5 + 0.5 * sin(veinCoord * 34.0 + warp), 3.0);
  float veinFine = pow(0.5 + 0.5 * sin(veinCoord * 84.0 + warp * 1.4), 4.0);
  float veins = veinMain * 0.65 + veinFine * 0.35;

  // Soft fabric folds
  float fold = fbm(vec2(xn * 3.0, s * 3.2) + sd * 2.3 + flow * 0.6);
  float foldRidge = smoothstep(0.38, 0.80, fold);

  // Crisp luminous rim + inner edge translucency
  float rim = smoothstep(-0.20, -0.004, d) * endMask;
  float subRim = smoothstep(-0.50, -0.02, d) * endMask;

  // Richer, more color-filled interior while preserving translucent veining
  float distFromCenter = clamp(abs(s) / max(profile, 0.05), 0.0, 1.0);
  float sheer = mix(0.22, 0.48, pow(distFromCenter, 1.15)) + veins * 0.24 + foldRidge * 0.18;

  // Subsurface backlighting from the central vertical beam/core
  float coreDist2 = dot(vec2(P.x * 1.15, P.y * 1.7), vec2(P.x * 1.15, P.y * 1.7));
  float coreGlow = exp(-coreDist2 * 9.0) * lightBoost;
  float midGlow  = exp(-coreDist2 * 3.2) * 0.35 * lightBoost;

  // Multi-color iridescent blend inside each individual leaf (indigo, plum, crimson, magenta, jade)
  float cSwirl1 = smoothstep(0.28, 0.72, fbm(vec2(xn * 2.4, s * 2.0) + sd * 1.3 + flow * 0.4));
  float cSwirl2 = smoothstep(0.32, 0.76, fbm(vec2(xn * 3.1 + 4.2, s * 2.6) + sd * 2.1 - flow * 0.3));
  vec3 cJade    = vec3(0.04, 0.38, 0.48);
  vec3 cCrimson = vec3(0.68, 0.04, 0.30);
  vec3 cIndigo  = vec3(0.08, 0.16, 0.62);

  vec3 baseHue = mix(colInner, colOuter, smoothstep(0.05, 0.90, abs(xn)));
  baseHue = mix(baseHue, mix(cCrimson, cIndigo, cSwirl2), cSwirl1 * 0.65);
  baseHue = mix(baseHue, cJade, smoothstep(0.45, 0.85, fold) * 0.48);
  vec3 rimHue = mix(colRim, mix(cJade * 1.4, cCrimson * 1.3, cSwirl1), 0.38);
  baseHue = mix(baseHue, rimHue, veins * 0.34 + subRim * 0.24);

  vec3 col = baseHue * (sheer * 0.85 + midGlow * 0.45);
  col += mix(baseHue, rimHue, 0.55) * veins * (0.20 + 0.36 * subRim + coreGlow * 0.42);
  col += rimHue * rim * (0.40 + 0.42 * foldRidge + coreGlow * 0.52);

  vec3 heartTint = mix(vec3(0.95, 0.42, 0.70), vec3(0.60, 0.84, 1.0), smoothstep(-0.15, 0.35, P.x));
  col += heartTint * coreGlow * (0.22 + 0.38 * rim + 0.18 * veins);

  float alpha = mask * clamp(0.42 + 0.34 * veins + 0.42 * rim + 0.18 * coreGlow, 0.0, 0.95);
  return vec4(col, alpha);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;
  float aspect = uRes.x / uRes.y;
  float t = uTime;

  float fit = pow(min(1.0, aspect / 1.78), 0.55);
  float ax = aspect / fit;

  float poolY = uHorizon - uCamH;
  vec3 col = vec3(0.0);
  float below = uHorizon - uv.y;

  /* ================= FLOOR ================= */
  if (below > 0.0) {
    float z = uCamH / below;
    vec2 p = vec2((uv.x - 0.5) * ax * z, z - 1.0);
    float r = length(p);
    vec2 q = p + vec2(t * 0.731, t * 0.417);

    vec2 w = vec2(fbm(q * 1.8), fbm(q * 1.8 + vec2(5.2, 1.3)));
    float neb  = fbm(q * 2.6 + w * 1.7);
    float neb2 = fbm(q * 5.5 - w * 1.3 + 3.7);
    float fil  = ridged(q * 3.0 + w * 2.2);

    float h1 = fbm(q * 2.2 + w * 2.0 + 21.0);
    float h2 = fbm(q * 3.4 - w * 1.5 + 57.0);
    float hA = clamp((h1 - 0.28) / 0.44 + 0.10 * p.x, 0.0, 1.0);
    float hB = clamp((h2 - 0.28) / 0.44 - 0.10 * p.x, 0.0, 1.0);
    vec3 colA = palette(hA);
    vec3 colB = palette(1.0 - hB);
    float splashMix = smoothstep(0.40, 0.62, fbm(q * 2.8 + w * 2.5 + 90.0));
    vec3 hue = mix(colA, colB, splashMix);

    float redAmt = smoothstep(0.58, 0.72, fbm(q * 3.0 + w * 1.8 + 310.0));
    hue = mix(hue, RED, redAmt * 0.75);

    float cy = fbm(q * 2.6 + w * 2.2 + 140.0);
    float cyAmt = smoothstep(0.56, 0.72, cy + 0.10 * smoothstep(0.3, 0.7, abs(p.x)));
    hue = mix(hue, CYAN, cyAmt * 0.85);
    hue = mix(hue, mix(MAGENTA, PINK, 0.5), exp(-r * r / 0.03));

    float glow  = exp(-r * 2.6);
    float rb    = (r - 0.58) / 0.2;
    float band  = exp(-rb * rb) + 0.35 * smoothstep(0.12, 0.3, r) * (1.0 - smoothstep(0.4, 0.6, r));
    float ex    = abs(p.x) - 0.62;
    float ey    = p.y / (p.y > 0.0 ? 0.13 : 0.26);
    float edges = exp(-(ex * ex / 0.016 + ey * ey));
    float farDim  = mix(1.2, 0.25, smoothstep(-0.1, 0.4, p.y));
    float sideOut = 1.0 - 0.8 * smoothstep(0.72, 1.05, abs(p.x));
    float disc  = 1.0 - smoothstep(0.65, 1.0, r);
    float mask  = ((glow * 0.75 + disc * 0.22 + band * 0.22) * farDim + edges * 0.4) * sideOut + 0.02;

    float cloud = smoothstep(0.38, 0.85, neb);
    float blot  = smoothstep(0.50, 0.80, fbm(q * 4.0 + w * 3.0 + 200.0));
    float gate2 = smoothstep(0.30, 0.62, neb2);
    float intensity = mask * (0.03 + 1.0 * cloud * cloud + 0.8 * blot * blot) * gate2 * 1.25;

    float filaments = pow(fil, 3.2) * ((band * 0.5 + disc * 0.25 + glow * 0.4) * farDim + edges * 1.1) * sideOut;

    float zap = ridged(q * 7.0 + w * 3.0);
    float cyanWisp = pow(zap, 5.0) * (edges + cyAmt * disc * farDim * 0.7) * sideOut * 2.0;

    float marble = fbm(p * vec2(7.0, 9.0) + 11.0);
    vec3 base = vec3(0.03, 0.009, 0.045) * (0.45 + 1.0 * marble);
    base += vec3(0.05, 0.015, 0.06) * exp(-r * 1.6);

    float rings = ring(r, 0.135, 0.004) * 0.85;
    vec3 ringCol = mix(hue, vec3(1.0, 0.85, 0.95), 0.35);

    float pool  = exp(-pow(r / 0.128, 4.0)) * 0.85
                + exp(-r * r / 0.0035) * 2.2
                + exp(-r * r / 0.035) * 0.35;
    vec3 poolCol = mix(vec3(1.0, 0.45, 0.82), vec3(1.0, 0.96, 1.0), exp(-r * r / 0.006));

    vec3 floorCol = base;
    floorCol += hue * intensity;
    floorCol += mix(hue, vec3(1.0), 0.2) * filaments * 1.1;
    floorCol += CYAN * cyanWisp;
    floorCol += ringCol * rings;
    floorCol += poolCol * pool;

    float horizonFade = smoothstep(0.0, 0.035, below);
    float distFade    = exp(-max(z - 1.05, 0.0) * 1.3);
    float nearFade    = mix(0.5, 1.0, smoothstep(0.3, 0.8, z));
    floorCol *= horizonFade * mix(0.08, 1.0, distFade) * nearFade;

    col += floorCol;
  }

  /* ================= LEAF ================= */
  {
    float widthFrac = mix(0.68, uLeafWidth, smoothstep(0.7, 1.4, aspect));
    float LW = widthFrac * aspect * 0.5;
    float LH = (uLeafBottom - uLeafTop) * 0.5;
    float lcy = 1.0 - (uLeafTop + uLeafBottom) * 0.5;
    // Normalize P relative to crown scale so leaves stay within the EXCEL heading width
    vec2 P = vec2((uv.x - 0.5) * aspect, uv.y - lcy);
    float S = max(LW * 1.12, 0.24);

    if (abs(P.y) < LH * 3.8 && abs(P.x) < LW * 1.8) {
      vec2 Pn = P / S;
      vec3 lc = vec3(0.0);
      vec4 l;

      // Deep jewel-toned palette (dark, saturated, non-pastel)
      vec3 dIndigo  = vec3(0.05, 0.09, 0.45);
      vec3 dCobalt  = vec3(0.10, 0.22, 0.72);
      vec3 dJade    = vec3(0.04, 0.36, 0.44);
      vec3 dPlum    = vec3(0.22, 0.03, 0.38);
      vec3 dCrimson = vec3(0.58, 0.02, 0.18);
      vec3 dMagenta = vec3(0.76, 0.05, 0.38);
      vec3 rRose    = vec3(0.95, 0.32, 0.58);
      vec3 rIceBlue = vec3(0.42, 0.68, 1.00);
      vec3 rJade    = vec3(0.18, 0.72, 0.76);

      // --- BACK LAYER: broad, cupped upper-left, center-back, and upper-right petals ---
      l = petal(Pn, vec2(-0.56,  0.12), -0.44, 0.38, 0.22,  0.10,  3.0, dPlum, dIndigo, dCobalt, 0.35);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2(-0.24,  0.10), -0.24, 0.36, 0.23,  0.09, 11.0, dCrimson, dPlum, rRose * 0.85, 0.70);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.04,  0.08),  0.06, 0.38, 0.22,  0.08, 19.0, dPlum, dIndigo, rIceBlue * 0.75, 0.85);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.36,  0.11),  0.40, 0.42, 0.24,  0.08, 27.0, dPlum, dIndigo, rIceBlue * 0.80, 0.70);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.62,  0.15),  0.50, 0.32, 0.19,  0.07, 35.0, dIndigo, dPlum, dCobalt, 0.35);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      // --- MID LAYER: broad cupped side & central overlapping petals ---
      l = petal(Pn, vec2(-0.54, -0.02), -0.16, 0.36, 0.18,  0.07, 43.0, dIndigo, dJade * 0.85, rJade * 0.70, 0.35);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2(-0.24,  0.02), -0.20, 0.34, 0.22,  0.11, 51.0, dCrimson, dMagenta, rRose, 0.85);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.22,  0.03),  0.32, 0.36, 0.22,  0.09, 59.0, dMagenta * 0.7, dPlum, rIceBlue, 0.90);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.54, -0.04),  0.18, 0.34, 0.18,  0.06, 67.0, dPlum, dCrimson, rRose * 0.70, 0.40);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      // --- FRONT CLUSTER: cupped center-left & center-ruby petals ---
      l = petal(Pn, vec2(-0.10, -0.01), -0.10, 0.28, 0.18,  0.09, 75.0, dMagenta, dCrimson, rRose, 0.95);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.14, -0.03),  0.18, 0.30, 0.19,  0.10, 83.0, dCrimson, dPlum, rIceBlue * 0.95, 1.0);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      // --- LOWER SCATTERED PETALS: rounded petals along the bottom (jade + magenta) ---
      l = petal(Pn, vec2(-0.32, -0.08), -0.08, 0.26, 0.14, -0.03, 91.0, dJade * 0.85, dPlum, rJade * 0.80, 0.55);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.00, -0.10),  0.04, 0.28, 0.15, -0.02, 99.0, dMagenta * 0.75, dJade * 0.8, rRose * 0.80, 0.70);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.34, -0.09),  0.12, 0.26, 0.14, -0.03,107.0, dCrimson * 0.85, dJade * 0.75, rJade * 0.75, 0.55);
      lc = lc * (1.0 - 0.34 * l.a) + l.rgb * l.a;

      // Downward reflection / backlit core spill onto the space below the leaves
      float downY = max(-Pn.y - 0.02, 0.0);
      float downReflect = exp(-(Pn.x * Pn.x * 4.5 + downY * downY * 14.0)) * smoothstep(0.05, -0.15, Pn.y);
      vec3 reflectCol = mix(dMagenta * 0.65, dJade * 0.9, smoothstep(0.1, 0.55, abs(Pn.x)));
      lc += reflectCol * downReflect * 0.42;

      col += lc + gHalo;
    }
  }

  /* ================= HANGING STRANDS (from inside petals to E and L) ================= */
  {
    // Exact width fraction of the EXCEL <Image> (clamp(260px, 48vw, 720px))
    float cssW = uRes.x / max(uDpr, 1.0);
    float imgFrac = clamp(0.48 * cssW, 260.0, 720.0) / max(cssW, 1.0);

    // Start from the bottom edge of the petals (0.72) down to E's start tip and L's end tip
    float strandTop = 0.72;
    float strandBotE = 0.52;
    float strandBotL = 0.41;

    if (uv.y > strandBotL - 0.01 && uv.y < strandTop + 0.01) {
      float sw = sin(uMotion * 0.55) * 0.0012;

      // Single delicate strand to "E" (top-left start tip of E)
      float tE = clamp((strandTop - uv.y) / (strandTop - strandBotE), 0.0, 1.0);
      float fadeE = smoothstep(strandTop + 0.005, strandTop - 0.03, uv.y)
                  * smoothstep(strandBotE - 0.008, strandBotE + 0.012, uv.y);
      float ex = 0.5 - imgFrac * 0.388;
      float s1wobble = 0.0009 * sin(uv.y * 16.0 + uMotion * 1.1 + 1.0)
                     + 0.0005 * sin(uv.y * 34.0 + uMotion * 0.7);
      float s1x = ex + sw * tE + s1wobble * sin(tE * 3.14159);
      float s1d = abs(uv.x - s1x);
      float s1core = smoothstep(0.0011, 0.00015, s1d) * fadeE;
      float s1glow = exp(-s1d * s1d / 0.000005) * 0.32 * fadeE;
      vec3 strandCol1 = mix(vec3(0.78, 0.28, 0.62), vec3(0.98, 0.75, 0.92), tE);

      // Single delicate strand to "L" (rightmost end tip of L)
      float tL = clamp((strandTop - uv.y) / (strandTop - strandBotL), 0.0, 1.0);
      float fadeL = smoothstep(strandTop + 0.005, strandTop - 0.03, uv.y)
                  * smoothstep(strandBotL - 0.008, strandBotL + 0.012, uv.y);
      float lx = 0.5 + imgFrac * 0.385;
      float s2wobble = 0.0009 * sin(uv.y * 19.0 + uMotion * 1.0 + 3.7)
                     + 0.0005 * sin(uv.y * 38.0 - uMotion * 0.6 + 1.1);
      float s2x = lx + sw * tL + s2wobble * sin(tL * 3.14159);
      float s2d = abs(uv.x - s2x);
      float s2core = smoothstep(0.0011, 0.00015, s2d) * fadeL;
      float s2glow = exp(-s2d * s2d / 0.000005) * 0.32 * fadeL;
      vec3 strandCol2 = mix(vec3(0.65, 0.24, 0.80), vec3(0.95, 0.72, 0.96), tL);

      // Short broken strand on "E" (less than half height, snaps/fades before petals)
      float bTopE = 0.62;
      float bBotE = 0.53;
      float tbE = clamp((uv.y - bBotE) / (bTopE - bBotE), 0.0, 1.0);
      float fadeBE = smoothstep(bBotE - 0.008, bBotE + 0.012, uv.y)
                   * smoothstep(bTopE + 0.010, bTopE - 0.045, uv.y);
      float exB = 0.5 - imgFrac * 0.315;
      float sb1x = exB + sw * 0.6 * tbE + 0.0014 * sin(uv.y * 22.0 + uMotion * 1.2 + 2.1) * tbE;
      float sb1d = abs(uv.x - sb1x);
      float sb1core = smoothstep(0.0009, 0.00015, sb1d) * fadeBE;
      float sb1glow = exp(-sb1d * sb1d / 0.000004) * 0.24 * fadeBE;

      // Short broken strand on "L" (less than half height, snaps/fades before petals)
      float bTopL = 0.59;
      float bBotL = 0.48;
      float tbL = clamp((uv.y - bBotL) / (bTopL - bBotL), 0.0, 1.0);
      float fadeBL = smoothstep(bBotL - 0.008, bBotL + 0.012, uv.y)
                   * smoothstep(bTopL + 0.010, bTopL - 0.045, uv.y);
      float lxB = 0.5 + imgFrac * 0.335;
      float sb2x = lxB + sw * 0.6 * tbL + 0.0014 * sin(uv.y * 24.0 - uMotion * 1.1 + 4.3) * tbL;
      float sb2d = abs(uv.x - sb2x);
      float sb2core = smoothstep(0.0009, 0.00015, sb2d) * fadeBL;
      float sb2glow = exp(-sb2d * sb2d / 0.000004) * 0.24 * fadeBL;

      col += strandCol1 * (s1core * 0.95 + s1glow);
      col += strandCol2 * (s2core * 0.95 + s2glow);
      col += strandCol1 * (sb1core * 0.85 + sb1glow);
      col += strandCol2 * (sb2core * 0.85 + sb2glow);
    }
  }

  /* ================= LIGHT SCATTER ================= */
  vec2 bs = vec2((uv.x - 0.5) * ax, uv.y - poolY);
  float bloom = exp(-(bs.x * bs.x / 0.07 + bs.y * bs.y / 0.0035)) * 0.18
              + exp(-(bs.x * bs.x / 0.006 + bs.y * bs.y / 0.0005)) * 0.5;
  col += vec3(0.85, 0.38, 0.8) * bloom;

  float above = uv.y - uHorizon;
  float haze = exp(-max(above, 0.0) / 0.03) * exp(-bs.x * bs.x / 0.5) * smoothstep(-0.03, 0.0, above);
  col += vec3(0.35, 0.12, 0.45) * haze * 0.12;

  col = vec3(1.0) - exp(-col * uExposure);
  col += (hash12(frag) - 0.5) / 255.0;

  outColor = vec4(col, 1.0);
}
`;

/* ------------------------------------------------------------------ */
/*  GL helpers                                                         */
/* ------------------------------------------------------------------ */
function compile(gl: WebGL2RenderingContext, type: number, src: string) {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error(gl.getShaderInfoLog(sh));
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createProgram(gl: WebGL2RenderingContext) {
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, "aPos");
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error(gl.getProgramInfoLog(prog));
    return null;
  }
  return prog;
}

/* ------------------------------------------------------------------ */
/*  PAGE                                                               */
/* ------------------------------------------------------------------ */
export default function Page() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    });
    if (!gl) {
      console.warn("WebGL2 not supported");
      return;
    }

    const prog = createProgram(gl);
    if (!prog) return;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.useProgram(prog);
    const uRes    = gl.getUniformLocation(prog, "uRes");
    const uTime   = gl.getUniformLocation(prog, "uTime");
    const uMotion = gl.getUniformLocation(prog, "uMotion");
    const uDpr    = gl.getUniformLocation(prog, "uDpr");
    gl.uniform1f(gl.getUniformLocation(prog, "uHorizon"),    CONFIG.horizon);
    gl.uniform1f(gl.getUniformLocation(prog, "uCamH"),       CONFIG.cameraHeight);
    gl.uniform1f(gl.getUniformLocation(prog, "uExposure"),   CONFIG.exposure);
    gl.uniform1f(gl.getUniformLocation(prog, "uLeafTop"),    CONFIG.leafTop);
    gl.uniform1f(gl.getUniformLocation(prog, "uLeafBottom"), CONFIG.leafBottom);
    gl.uniform1f(gl.getUniformLocation(prog, "uLeafWidth"),  CONFIG.leafWidth);
    gl.uniform1f(gl.getUniformLocation(prog, "uLeafSeed"),   CONFIG.leafSeed);

    let dpr = 1;
    let rafId = 0;
    const start = performance.now();
    const draw = (now = performance.now()) => {
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, CONFIG.seed);
      gl.uniform1f(uMotion, (now - start) * 0.001);
      gl.uniform1f(uDpr, dpr);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, CONFIG.maxDpr);
      const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, w, h);
      draw();
    };
    resize();
    const loop = (now: number) => {
      draw(now);
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(prog);
    };
  }, []);

  return (
    <main
      style={{
        position: "fixed",
        inset: 0,
        background: "#000",
        overflow: "hidden",
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          display: "block",
        }}
      />
      <Image
        src={textImg}
        alt="EXCEL"
        priority
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          width: "clamp(260px, 48vw, 720px)",
          height: "auto",
          userSelect: "none",
          pointerEvents: "none",
        }}
      />
    </main>
  );
}