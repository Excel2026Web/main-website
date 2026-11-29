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
  leafWidth: 0.58,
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

/* ---------- LEAF / TRANSLUCENT PETALS ---------- */
vec3 gHalo = vec3(0.0);

vec4 petal(vec2 P, vec2 origin, float angle, float len, float wid, float curve,
           float sd, vec3 colInner, vec3 colOuter, vec3 colRim, float lightBoost) {
  sd += uLeafSeed;
  vec2 dP = P - origin;
  float ca = cos(angle), sa = sin(angle);
  // Rotate into petal-local coords: u along petal axis, v across
  float u =  ca * dP.x + sa * dP.y;
  float v = -sa * dP.x + ca * dP.y;

  float t = u / len;
  if (t < -0.05 || t > 1.06) return vec4(0.0);

  // Gentle organic midrib bend
  v -= curve * t * t * len;
  float s = v / wid;
  if (abs(s) > 1.45) return vec4(0.0);

  // Proper botanical petal/leaf silhouette: narrow base, broad cupped body, tapered tip
  float tc = clamp(t, 0.0, 1.0);
  float profile = pow(sin(tc * 3.14159265), 0.72) * (0.42 + 0.58 * smoothstep(0.0, 0.42, tc));

  // Smooth flowing ruffled margin (no harsh sawtooth)
  float ruffle = (fbm(vec2(tc * 4.5, s * 2.2) + sd) - 0.5) * 0.24
               + (fbm(vec2(tc * 10.0, s * 4.0) + sd * 1.7) - 0.5) * 0.09;
  ruffle *= smoothstep(0.05, 0.35, tc);

  float d = abs(s) - profile * (1.0 + ruffle);
  float endMask = smoothstep(-0.02, 0.07, t) * (1.0 - smoothstep(0.93, 1.03, t));

  float aa = max(fwidth(d), 0.008);
  float mask = (1.0 - smoothstep(-aa, aa, d)) * endMask;

  // Soft outer aura around petal rim
  gHalo += colRim * exp(-max(d, 0.0) * 7.5) * endMask * 0.028;

  if (mask <= 0.001) return vec4(0.0);

  // Radial leaf veins & gossamer silk striations
  float veinCoord = atan(v, u + 0.10 * len);
  float warp = fbm(vec2(tc * 3.8, s * 3.0) + sd) * 3.2;
  float veinMain = pow(0.5 + 0.5 * sin(veinCoord * 36.0 + warp), 3.0);
  float veinFine = pow(0.5 + 0.5 * sin(veinCoord * 88.0 + warp * 1.4), 4.0);
  float veins = veinMain * 0.65 + veinFine * 0.35;

  // Soft fabric folds / cupping
  float fold = fbm(vec2(tc * 3.2, s * 4.5) + sd * 2.3);
  float foldRidge = smoothstep(0.35, 0.78, fold);

  // Crisp luminous rim + inner edge translucency
  float rim = smoothstep(-0.16, -0.004, d) * endMask;
  float subRim = smoothstep(-0.42, -0.02, d) * endMask;

  // Dark sheer interior: keep center of petal very dark & transparent
  float distFromCenter = clamp(abs(s) / max(profile, 0.05), 0.0, 1.0);
  float sheer = mix(0.06, 0.36, pow(distFromCenter, 1.4)) + veins * 0.24 + foldRidge * 0.16;

  // Subsurface backlighting from the central heart
  float coreDist2 = dot(P, P);
  float coreGlow = exp(-coreDist2 * 9.0) * lightBoost;
  float midGlow  = exp(-coreDist2 * 3.2) * 0.45 * lightBoost;

  // Deep jewel-toned color gradient along petal + veins
  vec3 baseHue = mix(colInner, colOuter, smoothstep(0.15, 0.90, tc));
  baseHue = mix(baseHue, colRim, veins * 0.35 + subRim * 0.25);

  vec3 col = baseHue * (sheer * 0.55 + midGlow * 0.45);
  // Glowing veins
  col += mix(baseHue, colRim, 0.55) * veins * (0.18 + 0.38 * subRim + coreGlow * 0.5);
  // Crisp luminous ruffled edge
  col += colRim * rim * (0.42 + 0.45 * foldRidge + coreGlow * 0.6);
  // Central backlit transmission (ice-pink / blue-white at the very heart only)
  vec3 heartTint = mix(vec3(0.95, 0.45, 0.72), vec3(0.65, 0.85, 1.0), smoothstep(0.0, 0.5, P.x + 0.1));
  col += heartTint * coreGlow * (0.28 + 0.45 * rim + 0.22 * veins);

  // Alpha controls transparency: sheer in body, slightly denser at veins/rim
  float alpha = mask * clamp(0.18 + 0.38 * veins + 0.55 * rim + 0.25 * coreGlow, 0.0, 0.88);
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
    float widthFrac = mix(0.94, uLeafWidth, smoothstep(0.7, 1.6, aspect));
    float LW = widthFrac * aspect * 0.5;
    float LH = (uLeafBottom - uLeafTop) * 0.5;
    float lcy = 1.0 - (uLeafTop + uLeafBottom) * 0.5;
    // Normalize P relative to crown scale so petals keep proper botanical proportions
    vec2 P = vec2((uv.x - 0.5) * aspect, uv.y - lcy);
    float S = max(LW * 1.15, 0.25);

    if (abs(P.y) < LH * 2.6 && abs(P.x) < LW * 1.6) {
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

      // 1. Back outer-left sweeping indigo/jade leaf
      l = petal(Pn, vec2(-0.04, -0.02), 2.74, 0.92, 0.26, -0.14,  3.0, dPlum, dIndigo, dCobalt, 0.55);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // 2. Back outer-right sweeping plum/indigo/jade leaf
      l = petal(Pn, vec2( 0.04, -0.02), 0.40, 0.90, 0.27,  0.14, 11.0, dPlum, dIndigo, rIceBlue * 0.75, 0.70);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // 3. Lower-left flared indigo/jade leaf
      l = petal(Pn, vec2(-0.08, -0.08), 3.16, 0.80, 0.19, -0.08, 19.0, dIndigo, dJade * 0.8, rJade * 0.65, 0.35);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // 4. Lower-right flared wine/crimson leaf
      l = petal(Pn, vec2( 0.08, -0.08), -0.14, 0.74, 0.18,  0.08, 27.0, dPlum, dCrimson, rRose * 0.65, 0.35);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // 5. Mid-left broad crimson/magenta leaf
      l = petal(Pn, vec2(-0.03, -0.04), 2.46, 0.76, 0.25, -0.10, 35.0, dCrimson, dPlum, rRose, 0.85);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // 6. Mid-right broad violet/ice-blue leaf
      l = petal(Pn, vec2( 0.03, -0.04), 0.66, 0.74, 0.24,  0.10, 43.0, dMagenta * 0.7, dPlum, rIceBlue, 0.95);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // 7. Center-front left cupped petal
      l = petal(Pn, vec2(-0.02, -0.06), 2.08, 0.46, 0.18, -0.06, 51.0, dMagenta, dCrimson, rRose, 1.0);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // 8. Center-front right cupped ruby petal
      l = petal(Pn, vec2( 0.02, -0.06), 0.96, 0.44, 0.18,  0.06, 59.0, dCrimson, dPlum, rIceBlue * 0.85, 1.0);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // 9. Bottom downward-reflecting petals (jade + magenta combination)
      l = petal(Pn, vec2(-0.05, -0.07), -2.62, 0.48, 0.16,  0.10, 67.0, dJade * 0.75, dPlum, rRose * 0.8, 0.65);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      l = petal(Pn, vec2( 0.05, -0.07), -0.52, 0.48, 0.16, -0.10, 75.0, dCrimson * 0.8, dJade * 0.85, rJade * 0.8, 0.65);
      lc = lc * (1.0 - 0.14 * l.a) + l.rgb * l.a;

      // Downward reflection / backlit core spill onto the space below the leaves
      float downY = max(-Pn.y - 0.02, 0.0);
      float downReflect = exp(-(Pn.x * Pn.x * 4.5 + downY * downY * 14.0)) * smoothstep(0.05, -0.15, Pn.y);
      vec3 reflectCol = mix(dMagenta * 0.65, dJade * 0.9, smoothstep(0.1, 0.55, abs(Pn.x)));
      lc += reflectCol * downReflect * 0.42;

      col += lc + gHalo;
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
    const uRes  = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uDpr  = gl.getUniformLocation(prog, "uDpr");
    gl.uniform1f(gl.getUniformLocation(prog, "uHorizon"),    CONFIG.horizon);
    gl.uniform1f(gl.getUniformLocation(prog, "uCamH"),       CONFIG.cameraHeight);
    gl.uniform1f(gl.getUniformLocation(prog, "uExposure"),   CONFIG.exposure);
    gl.uniform1f(gl.getUniformLocation(prog, "uLeafTop"),    CONFIG.leafTop);
    gl.uniform1f(gl.getUniformLocation(prog, "uLeafBottom"), CONFIG.leafBottom);
    gl.uniform1f(gl.getUniformLocation(prog, "uLeafWidth"),  CONFIG.leafWidth);
    gl.uniform1f(gl.getUniformLocation(prog, "uLeafSeed"),   CONFIG.leafSeed);

    let dpr = 1;
    const draw = () => {
      gl.uniform2f(uRes, canvas.width, canvas.height);
      gl.uniform1f(uTime, CONFIG.seed);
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
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    return () => {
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