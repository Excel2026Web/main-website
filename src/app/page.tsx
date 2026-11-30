"use client";
import { useEffect, useRef } from "react";
import Image from "next/image";
import textImg from "./assets/text.png";
import Navbar from "./navbar";

const CONFIG = {
  horizon: 0.28,
  cameraHeight: 0.085,
  exposure: 1.15,
  seed: 12.0,
  maxDpr: 1.5,
  leafTop: 0.17,
  leafBottom: 0.41,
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
uniform sampler2D uTextTex;
uniform float uHasText;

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
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = ROT * p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}
float fbm3(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 3; i++) {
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
  float warpY = (fbm3(vec2(xn * 1.8, 1.3) + sd + vec2(uMotion * 0.05, 0.0)) - 0.5) * thick * 0.65 + floatWave;
  float x2 = xn * xn;
  float vc = v - dynArch * x2 - warpY;
  float s = vc / thick;
  if (abs(s) > 1.9) return vec4(0.0);

  // True botanical petal silhouette: smooth, sculpted, cupped petal (not a blobby cloud)
  float tc = clamp(xn * 0.5 + 0.5, 0.0, 1.0);
  // Smooth lotus/rose petal profile: graceful taper at both tips, fuller curve in the upper-mid blade
  float blade = sin(tc * 3.14159265);
  float upperCurve = pow(blade, 0.55) * (0.86 + 0.24 * sin(tc * 3.14159265 * 2.0 + sd * 0.4));
  float lowerCup   = pow(blade, 0.90) * 0.58;
  float profile = vc >= 0.0 ? upperCurve : lowerCup;

  // Gentle, flowing silk wave along the petal rim (smooth, NOT bumpy cloud-noise)
  float sideSign = vc >= 0.0 ? 1.0 : -1.0;
  vec2 flow = vec2(uMotion * 0.06, uMotion * 0.04);
  float wave = sin(xn * 4.5 + sd + uMotion * 0.4) * 0.07
             + (fbm3(vec2(xn * 2.0 + sideSign * 0.8, s * 0.9) + sd + flow) - 0.5) * 0.14;
  wave *= smoothstep(1.0, 0.15, abs(xn));

  float d = abs(s) - profile * (1.0 + wave);
  float endMask = 1.0 - smoothstep(0.92, 1.02, abs(xn));

  float aa = max(fwidth(d), 0.012);
  float mask = (1.0 - smoothstep(-aa, aa, d)) * endMask;

  gHalo += colRim * exp(-max(d, 0.0) * 8.0) * endMask * 0.014;

  if (mask <= 0.001) return vec4(0.0);

  // Curved 3D bubble-folds & marbled organic inside-leaf texture (no straight parallel lines)
  vec2 q = vec2(xn * 2.6, s * 2.1) + sd + flow * 0.45;
  vec2 w = vec2(fbm3(q), fbm3(q + vec2(4.7, 1.9)));
  float h0 = fbm3(q + w * 1.9);
  float hx = fbm3(q + vec2(0.06, 0.0) + w * 1.9);
  float hy = fbm3(q + vec2(0.0, 0.06) + w * 1.9);
  vec3 pNorm = normalize(vec3((h0 - hx) * 10.5, (h0 - hy) * 10.5, 1.0));

  // Soft curved bubble pockets & organic curved veins following the domain warp
  float bubbleWave = pow(1.0 - abs(noise(q * 2.8 + w * 2.4) * 2.0 - 1.0), 1.6);
  float veinCoord = atan(u, vc + thick * 2.0) + (w.x - 0.5) * 0.75;
  float curvedVeins = pow(1.0 - abs(sin(veinCoord * 18.0 + w.y * 3.2)), 4.5) * (0.4 + 0.6 * h0);
  float veins = curvedVeins * 0.55 + bubbleWave * 0.45;

  // Normal-lit 3D curved folds (lit upper ridges + deep shadowed pockets)
  vec3 pLight = normalize(vec3(-P.x * 0.9, 0.45, 0.65));
  float foldDiff = max(dot(pNorm, pLight), 0.0);
  float fold = h0;
  float foldRidge = smoothstep(0.32, 0.80, h0 * 0.65 + bubbleWave * 0.40);

  // Crisp luminous rim + inner edge translucency
  float rim = smoothstep(-0.20, -0.004, d) * endMask;
  float subRim = smoothstep(-0.50, -0.02, d) * endMask;

  // Solid velvety petal body sculpted by the 3D curved fold normals
  float distFromCenter = clamp(abs(s) / max(profile, 0.05), 0.0, 1.0);
  float bodyCurve = 0.35 + 0.85 * pow(foldDiff, 1.5) + 0.30 * bubbleWave;
  float sheer = (mix(0.24, 0.56, pow(distFromCenter, 0.95)) + foldRidge * 0.22) * bodyCurve
              + curvedVeins * 0.22;

  // Subsurface backlighting from the central vertical beam/core
  float coreDist2 = dot(vec2(P.x * 1.15, P.y * 1.7), vec2(P.x * 1.15, P.y * 1.7));
  float coreGlow = exp(-coreDist2 * 9.0) * lightBoost;
  float midGlow  = exp(-coreDist2 * 3.2) * 0.30 * lightBoost;

  // Multi-color iridescent blend inside each individual petal (indigo, plum, crimson, magenta, jade)
  float cSwirl1 = smoothstep(0.28, 0.72, h0);
  float cSwirl2 = smoothstep(0.30, 0.75, w.y);
  vec3 cJade    = vec3(0.04, 0.38, 0.48);
  vec3 cCrimson = vec3(0.68, 0.04, 0.30);
  vec3 cIndigo  = vec3(0.08, 0.16, 0.62);

  vec3 baseHue = mix(colInner, colOuter, smoothstep(0.05, 0.90, abs(xn)));
  baseHue = mix(baseHue, mix(cCrimson, cIndigo, cSwirl2), cSwirl1 * 0.65);
  baseHue = mix(baseHue, cJade, smoothstep(0.45, 0.85, fold) * 0.48);
  vec3 rimHue = mix(colRim, mix(cJade * 1.4, cCrimson * 1.3, cSwirl1), 0.38);
  baseHue = mix(baseHue, rimHue, veins * 0.28 + subRim * 0.22);

  vec3 col = baseHue * (sheer * 0.82 + midGlow * 0.38);
  col += mix(baseHue, rimHue, 0.55) * (curvedVeins * 0.28 + bubbleWave * 0.24 * foldDiff) * (0.45 + subRim + coreGlow * 0.45);
  col += rimHue * rim * (0.42 + 0.45 * foldRidge + coreGlow * 0.48);

  vec3 heartTint = mix(vec3(0.95, 0.42, 0.70), vec3(0.60, 0.84, 1.0), smoothstep(-0.15, 0.35, P.x));
  col += heartTint * coreGlow * (0.18 + 0.35 * rim + 0.14 * veins);

  float alpha = mask * clamp(0.86 + 0.14 * rim, 0.0, 0.98);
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
    // Balanced moody palette: purple/pink center, with blue, red, and cyan/teal splashes on both sides
    float hA = clamp((h1 - 0.30) / 0.46 + 0.08 * p.x, 0.0, 0.85);
    float hB = clamp((h2 - 0.30) / 0.46 - 0.08 * p.x, 0.0, 0.85);
    vec3 colA = palette(hA);
    vec3 colB = palette(0.85 - hB);
    float splashMix = smoothstep(0.40, 0.64, fbm(q * 2.8 + w * 2.5 + 90.0));
    vec3 hue = mix(colA, colB, splashMix);

    // Subtle rich red patches scattered across both sides
    float redAmt = smoothstep(0.60, 0.76, fbm(q * 3.0 + w * 1.8 + 310.0));
    hue = mix(hue, RED, redAmt * 0.48);

    // Blue / indigo pockets
    float blueAmt = smoothstep(0.58, 0.74, fbm(q * 2.7 - w * 1.6 + 420.0));
    hue = mix(hue, INDIGO, blueAmt * 0.55);

    // Neon teal / cyan wisps on BOTH left and right sides
    float cy = fbm(q * 2.6 + w * 2.2 + 140.0);
    float cyAmt = smoothstep(0.55, 0.72, cy + 0.12 * smoothstep(0.28, 0.72, abs(p.x)));
    hue = mix(hue, CYAN, cyAmt * 0.65 * smoothstep(0.18, 0.58, abs(p.x)));

    // Center area: mix of light pink + dark purple
    float centerMix = exp(-r * r / 0.065);
    vec3 centerHue = mix(PURPLE * 0.85, mix(MAGENTA, PINK, 0.65), smoothstep(0.35, 0.75, neb));
    hue = mix(hue, centerHue, centerMix * 0.85);

    float glow  = exp(-r * 2.7);
    float rb    = (r - 0.56) / 0.17;
    float band  = exp(-rb * rb) * 0.85 + 0.25 * smoothstep(0.12, 0.30, r) * (1.0 - smoothstep(0.42, 0.62, r));
    float ex    = abs(p.x) - 0.60;
    float ey    = p.y / (p.y > 0.0 ? 0.13 : 0.25);
    float edges = exp(-(ex * ex / 0.016 + ey * ey));
    float farDim  = mix(1.15, 0.22, smoothstep(-0.1, 0.4, p.y));
    float sideOut = 1.0 - 0.82 * smoothstep(0.70, 1.02, abs(p.x));
    float disc  = 1.0 - smoothstep(0.60, 0.95, r);
    float mask  = ((glow * 0.70 + disc * 0.18 + band * 0.24) * farDim + edges * 0.42) * sideOut;

    // Dark black floor between splashes, with visible rich color clouds
    float cloud = smoothstep(0.42, 0.82, neb);
    float blot  = smoothstep(0.52, 0.82, fbm(q * 4.0 + w * 3.0 + 200.0));
    float gate2 = smoothstep(0.37, 0.68, neb2);
    float intensity = mask * (0.04 + 0.95 * cloud * cloud + 0.75 * blot * blot) * gate2 * 1.15;

    float filaments = pow(fil, 3.3) * ((band * 0.50 + disc * 0.22 + glow * 0.38) * farDim + edges * 0.95) * sideOut * gate2;

    float zap = ridged(q * 7.0 + w * 3.0);
    float cyanWisp = pow(zap, 5.0) * (edges + cyAmt * disc * farDim * 0.6) * sideOut * 1.4;

    // Dark black floor base with subtle deep purple near center
    float marble = fbm(p * vec2(7.0, 9.0) + 11.0);
    vec3 base = vec3(0.008, 0.002, 0.014) * (0.4 + 0.9 * marble);
    base += vec3(0.035, 0.008, 0.045) * exp(-r * 2.2);

    // Inner pool ring only (outer big ring removed)
    float rings = ring(r, 0.135, 0.004) * 0.85;
    vec3 ringCol = mix(hue, vec3(1.0, 0.85, 0.95), 0.35);

    float pool  = exp(-pow(r / 0.128, 4.0)) * 0.85
                + exp(-r * r / 0.0035) * 2.2
                + exp(-r * r / 0.035) * 0.35;
    vec3 poolCol = mix(vec3(1.0, 0.45, 0.82), vec3(1.0, 0.96, 1.0), exp(-r * r / 0.006));

    vec3 floorCol = base;
    floorCol += hue * intensity;
    floorCol += mix(hue, vec3(0.9, 0.85, 1.0), 0.15) * filaments * 0.75;
    floorCol += CYAN * cyanWisp;
    floorCol += ringCol * rings;
    floorCol += poolCol * pool;

    // Soft glossy pink-purple light spill from the center beam across the foreground shadow zone
    float spillDist = p.x * p.x * 3.2 + pow(max(-p.y - 0.04, 0.0), 2.0) * 9.5;
    float floorSpill = exp(-spillDist) * smoothstep(0.02, -0.08, p.y);
    floorCol += mix(vec3(0.42, 0.12, 0.38), vec3(0.75, 0.28, 0.58), exp(-r * 3.0)) * floorSpill * 0.55;

    // Perspective-projected EXCEL shadow / reflection on the foreground floor
    if (uHasText > 0.5 && p.y < -0.04 && p.y > -0.48) {
      float ty = (-p.y - 0.05) / 0.34;
      float txScale = mix(0.66, 0.80, smoothstep(0.5, 1.3, aspect));
      float tx = p.x / (txScale + (-p.y) * 0.40) + 0.5;
      if (tx > 0.01 && tx < 0.99 && ty > 0.01 && ty < 0.99) {
        vec2 tuv = vec2(tx, ty);
        float a0 = texture(uTextTex, tuv).a;
        float a1 = texture(uTextTex, tuv + vec2( 0.0025,  0.0035)).a;
        float a2 = texture(uTextTex, tuv + vec2(-0.0025,  0.0035)).a;
        float a3 = texture(uTextTex, tuv + vec2( 0.0025, -0.0035)).a;
        float a4 = texture(uTextTex, tuv + vec2(-0.0025, -0.0035)).a;
        float textAlpha = a0 * 0.52 + (a1 + a2 + a3 + a4) * 0.12;
        float shFade = smoothstep(0.0, 0.08, ty) * (1.0 - smoothstep(0.84, 1.0, ty));
        float shadow = clamp(textAlpha * 1.35, 0.0, 1.0) * shFade;
        floorCol *= (1.0 - 0.90 * shadow);
      }
    }

    float horizonFade = smoothstep(0.0, 0.035, below);
    float distFade    = exp(-max(z - 1.05, 0.0) * 1.3);
    float nearFade    = mix(0.5, 1.0, smoothstep(0.3, 0.8, z));
    floorCol *= horizonFade * mix(0.08, 1.0, distFade) * nearFade;

    col += floorCol;
  }

  /* ================= CENTRAL FALLING LIGHT RAYS ================= */
  {
    float bx = (uv.x - 0.5) * ax;
    if (uv.y > poolY - 0.02 && abs(bx) < 0.25) {
      float vMask = smoothstep(poolY - 0.015, poolY + 0.028, uv.y);

      // Dense, natural multi-frequency falling light rays with gentle vertical shimmer
      float yDrift = uv.y * 1.4 + uMotion * 0.12;
      float r1 = pow(noise(vec2(bx * 75.0,  yDrift * 0.45)), 2.0);
      float r2 = pow(noise(vec2(bx * 185.0 + 17.3, -yDrift * 0.55)), 2.8);
      float r3 = pow(noise(vec2(bx * 380.0 + 43.1,  yDrift * 0.35)), 3.6);
      float r4 = pow(noise(vec2(bx * 680.0 + 89.7, -yDrift * 0.50)), 4.2);
      float r5 = pow(noise(vec2(bx * 1050.0 + 131.2, yDrift * 0.30)), 4.8);
      float rays = r1 * 0.38 + r2 * 0.48 + r3 * 0.58 + r4 * 0.62 + r5 * 0.55;

      // Envelope: bright tight spine + scattered volumetric curtain + soft outer atmospheric haze
      float spine   = exp(-bx * bx / 0.00050);
      float curtain = exp(-bx * bx / 0.0075);
      float atmo    = exp(-bx * bx / 0.018) * 0.14;
      float outerFade = 1.0 - smoothstep(0.09, 0.20, abs(bx));

      // Vertical intensity profile: strong at top, petal heart, and floor impact; gentler behind EXCEL
      float yTop  = smoothstep(0.62, 0.98, uv.y) * 0.55;
      float yPool = exp(-max(uv.y - poolY, 0.0) / 0.12) * 0.52;
      float yBase = 0.34 + yTop + yPool;

      // Static sculpted billowing smoke puffs at the bottom of the beam (around & above the floor hole)
      float dyPool = max(uv.y - poolY, 0.0);
      float smokeEnv = exp(-dyPool / 0.16) * smoothstep(poolY - 0.01, poolY + 0.03, uv.y);
      vec2 smokeCoord = vec2(bx * 15.0, dyPool * 8.5);
      vec2 sw = vec2(fbm3(smokeCoord + 3.1), fbm3(smokeCoord + vec2(6.4, 2.2)));
      float smokeBillow = fbm(smokeCoord + sw * 1.85);
      float smokeDetail = fbm3(smokeCoord * 2.5 - sw * 1.3 + 9.5);
      float puff = smokeBillow * 0.68 + smokeDetail * 0.36;
      float smoke = smoothstep(0.42, 0.70, puff) * smokeEnv * exp(-bx * bx / 0.0048) * 0.65;
      float smokeRim = smoothstep(0.45, 0.58, puff) * (1.0 - smoothstep(0.58, 0.74, puff))
                     * smokeEnv * exp(-bx * bx / 0.0042) * 0.42;

      // Static smoke / dust particles right at the bottom of the beam
      vec2 gp = vec2(bx * 52.0, dyPool * 38.0);
      vec2 gid = floor(gp);
      vec2 gf = fract(gp) - 0.5;
      float h1 = hash12(gid);
      float h2 = hash12(gid + 31.7);
      vec2 pOff = (vec2(h1, h2) - 0.5) * 0.65;
      float pDist = length(gf - pOff);
      float pSize = mix(0.04, 0.11, fract(h1 * 13.7));
      float pBright = step(0.62, h2) * smoothstep(pSize, pSize * 0.15, pDist);
      float pEnv = exp(-dyPool / 0.22) * exp(-bx * bx / 0.009) * smoothstep(poolY, poolY + 0.025, uv.y);
      float particles = pBright * pEnv * 0.65;

      // Theme-matched colors: pale rose-white core -> magenta mid -> deep violet outer rays
      vec3 rayCore  = vec3(1.00, 0.88, 0.96);
      vec3 rayMid   = vec3(0.90, 0.32, 0.68);
      vec3 rayOuter = vec3(0.42, 0.15, 0.72);
      float edgeMix = smoothstep(0.015, 0.13, abs(bx));
      vec3 rayCol = mix(rayMid, rayOuter, edgeMix);
      rayCol = mix(rayCol, rayCore, spine * 0.85);

      vec3 smokeCol = mix(vec3(0.48, 0.15, 0.62), vec3(1.00, 0.76, 0.92), smokeBillow * 0.85 + spine * 0.35);

      float beamStrength = (spine * 0.44 + (curtain * rays * 0.82 + atmo)) * yBase * outerFade;
      col += (rayCol * beamStrength + smokeCol * (smoke + smokeRim) + rayCore * particles) * vMask * 0.82;
    }
  }

  /* ================= LEAF ================= */
  {
    float widthFrac = mix(0.86, uLeafWidth, smoothstep(0.6, 1.4, aspect));
    float LW = widthFrac * aspect * 0.5;
    float LH = (uLeafBottom - uLeafTop) * 0.5;
    float lcy = 1.0 - (uLeafTop + uLeafBottom) * 0.5;
    // Normalize P relative to crown scale so leaves stay within the EXCEL heading width
    vec2 P = vec2((uv.x - 0.5) * aspect, uv.y - lcy);
    float S = max(LW * 1.12, 0.16);

    if (abs(P.y) < LH * 4.4 && abs(P.x) < LW * 1.8) {
      vec2 Pn = P / S;
      // Global V/U bowl curve: center dips downward while outer sides sweep upward
      Pn.y -= 0.24 * Pn.x * Pn.x - 0.08;
      vec3 lc = vec3(0.0);
      float lMask = 0.0;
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

      // --- BACK LAYER: sweeping, sculpted outer petals ---
      l = petal(Pn, vec2(-0.50,  0.10), -0.52, 0.42, 0.18,  0.14,  3.0, dPlum, dIndigo, dCobalt, 0.35);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      l = petal(Pn, vec2(-0.20,  0.09), -0.26, 0.38, 0.19,  0.12, 11.0, dCrimson, dPlum, rRose * 0.85, 0.70);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      l = petal(Pn, vec2( 0.32,  0.10),  0.46, 0.44, 0.19,  0.13, 27.0, dPlum, dIndigo, rIceBlue * 0.80, 0.70);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      // --- MID LAYER: flared side & central cupped petals ---
      l = petal(Pn, vec2(-0.52, -0.02), -0.22, 0.38, 0.15,  0.09, 43.0, dIndigo, dJade * 0.85, rJade * 0.70, 0.35);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      l = petal(Pn, vec2(-0.22,  0.02), -0.18, 0.36, 0.17,  0.12, 51.0, dCrimson, dMagenta, rRose, 0.85);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      l = petal(Pn, vec2( 0.22,  0.03),  0.28, 0.38, 0.17,  0.11, 59.0, dMagenta * 0.7, dPlum, rIceBlue, 0.90);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      l = petal(Pn, vec2( 0.52, -0.03),  0.22, 0.36, 0.15,  0.08, 67.0, dPlum, dCrimson, rRose * 0.70, 0.40);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      // --- FRONT CLUSTER: single crisp cupped foreground petal ---
      l = petal(Pn, vec2( 0.12, -0.03),  0.14, 0.32, 0.15,  0.11, 83.0, dCrimson, dPlum, rIceBlue * 0.95, 1.0);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      // --- LOWER CUPPED PETAL BASE: smooth lower petals (jade + magenta) ---
      l = petal(Pn, vec2( 0.00, -0.08),  0.02, 0.36, 0.12,  0.05, 99.0, dMagenta * 0.75, dJade * 0.8, rRose * 0.80, 0.70);
      lc = lc * (1.0 - 0.88 * l.a) + l.rgb * l.a; lMask = max(lMask, l.a);

      // Downward reflection / backlit core spill onto the space below the leaves
      float downY = max(-Pn.y - 0.02, 0.0);
      float downReflect = exp(-(Pn.x * Pn.x * 4.5 + downY * downY * 14.0)) * smoothstep(0.05, -0.15, Pn.y);
      vec3 reflectCol = mix(dMagenta * 0.65, dJade * 0.9, smoothstep(0.1, 0.55, abs(Pn.x)));
      lc += reflectCol * downReflect * 0.42;

      col = col * (1.0 - lMask * 0.82) + lc + gHalo;
    }
  }

  /* ================= HANGING STRANDS (from inside petals to E and L) ================= */
  {
    // Match responsive width of EXCEL <Image>: 84vw mobile, 68vw sm, 48vw md+ (min 280px, max 720px)
    float cssW = uRes.x / max(uDpr, 1.0);
    float vwRatio = cssW < 640.0 ? 0.84 : (cssW < 768.0 ? 0.68 : 0.48);
    float imgFrac = clamp(vwRatio * cssW, 280.0, 720.0) / max(cssW, 1.0);
    float imgH = imgFrac * aspect * 0.34;

    float widthFrac2 = mix(0.86, uLeafWidth, smoothstep(0.6, 1.4, aspect));
    float S2 = max(widthFrac2 * aspect * 0.5 * 1.12, 0.16);
    float lcy2 = 1.0 - (uLeafTop + uLeafBottom) * 0.5;

    // Responsive top/bottom endpoints scaled to actual petal & EXCEL bounds
    float strandTop = lcy2 - S2 * 0.08;
    float strandBotE = 0.50 + imgH * 0.34;
    float strandBotL = 0.50 - imgH * 0.32;

    if (uv.y > strandBotL - 0.01 && uv.y < strandTop + 0.01) {
      float sw = sin(uMotion * 0.55) * 0.0012;

      // Single delicate strand to "E" (top-left start tip of E)
      float tE = clamp((strandTop - uv.y) / max(strandTop - strandBotE, 0.01), 0.0, 1.0);
      float fadeE = smoothstep(strandTop + 0.005, strandTop - 0.025, uv.y)
                  * smoothstep(strandBotE - 0.006, strandBotE + 0.010, uv.y);
      float ex = 0.5 - imgFrac * 0.388;
      float s1wobble = 0.0009 * sin(uv.y * 16.0 + uMotion * 1.1 + 1.0)
                     + 0.0005 * sin(uv.y * 34.0 + uMotion * 0.7);
      float s1x = ex + sw * tE + s1wobble * sin(tE * 3.14159);
      float s1d = abs(uv.x - s1x);
      float s1core = smoothstep(0.0011, 0.00015, s1d) * fadeE;
      float s1glow = exp(-s1d * s1d / 0.000005) * 0.32 * fadeE;
      vec3 strandCol1 = mix(vec3(0.78, 0.28, 0.62), vec3(0.98, 0.75, 0.92), tE);

      // Single delicate strand to "L" (rightmost end tip of L)
      float tL = clamp((strandTop - uv.y) / max(strandTop - strandBotL, 0.01), 0.0, 1.0);
      float fadeL = smoothstep(strandTop + 0.005, strandTop - 0.025, uv.y)
                  * smoothstep(strandBotL - 0.006, strandBotL + 0.010, uv.y);
      float lx = 0.5 + imgFrac * 0.385;
      float s2wobble = 0.0009 * sin(uv.y * 19.0 + uMotion * 1.0 + 3.7)
                     + 0.0005 * sin(uv.y * 38.0 - uMotion * 0.6 + 1.1);
      float s2x = lx + sw * tL + s2wobble * sin(tL * 3.14159);
      float s2d = abs(uv.x - s2x);
      float s2core = smoothstep(0.0011, 0.00015, s2d) * fadeL;
      float s2glow = exp(-s2d * s2d / 0.000005) * 0.32 * fadeL;
      vec3 strandCol2 = mix(vec3(0.65, 0.24, 0.80), vec3(0.95, 0.72, 0.96), tL);

      // Short broken strand on "E" (less than half height, snaps/fades before petals)
      float bBotE = 0.50 + imgH * 0.25;
      float bTopE = mix(bBotE, strandTop, 0.42);
      float tbE = clamp((uv.y - bBotE) / max(bTopE - bBotE, 0.01), 0.0, 1.0);
      float fadeBE = smoothstep(bBotE - 0.006, bBotE + 0.010, uv.y)
                   * smoothstep(bTopE + 0.008, bTopE - 0.030, uv.y);
      float exB = 0.5 - imgFrac * 0.315;
      float sb1x = exB + sw * 0.6 * tbE + 0.0014 * sin(uv.y * 22.0 + uMotion * 1.2 + 2.1) * tbE;
      float sb1d = abs(uv.x - sb1x);
      float sb1core = smoothstep(0.0009, 0.00015, sb1d) * fadeBE;
      float sb1glow = exp(-sb1d * sb1d / 0.000004) * 0.24 * fadeBE;

      // Short broken strand on "L" (less than half height, snaps/fades before petals)
      float bBotL = 0.50 + imgH * 0.04;
      float bTopL = mix(bBotL, strandTop, 0.42);
      float tbL = clamp((uv.y - bBotL) / max(bTopL - bBotL, 0.01), 0.0, 1.0);
      float fadeBL = smoothstep(bBotL - 0.006, bBotL + 0.010, uv.y)
                   * smoothstep(bTopL + 0.008, bTopL - 0.030, uv.y);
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

    const uHasText = gl.getUniformLocation(prog, "uHasText");
    gl.uniform1i(gl.getUniformLocation(prog, "uTextTex"), 0);
    gl.uniform1f(uHasText, 0.0);

    const textTex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));

    let alive = true;
    const img = new window.Image();
    const uploadTextTex = () => {
      if (!alive) return;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, textTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.uniform1f(uHasText, 1.0);
    };
    img.onload = uploadTextTex;
    img.src = textImg.src;
    if (img.complete && img.naturalWidth > 0) uploadTextTex();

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
      alive = false;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      gl.deleteTexture(textTex);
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
      <Navbar />
      <Image
        src={textImg}
        alt="EXCEL"
        priority
        className="w-[84vw] sm:w-[68vw] md:w-[48vw] max-w-[720px] min-w-[280px]"
        style={{
          position: "absolute",
          top: "50%",
          left: "50%",
          transform: "translate(-50%, -50%)",
          height: "auto",
          userSelect: "none",
          pointerEvents: "none",
        }}
      />
    </main>
  );
}