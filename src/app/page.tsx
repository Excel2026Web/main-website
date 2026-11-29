"use client";

import { useEffect, useRef } from "react";

/* ------------------------------------------------------------------ */
/*  CONFIG — tweak these without touching the shader                   */
/* ------------------------------------------------------------------ */
const CONFIG = {
  /** Where the floor meets the black sky (0 = bottom of screen, 1 = top). */
  horizon: 0.38,
  /** Camera height above the floor. Lower = flatter ellipses. */
  cameraHeight: 0.11,
  /** Overall brightness of the floor. */
  exposure: 1.15,
  /** Seed for the colour splash pattern — change it for a different (still static) layout. */
  seed: 12.0,
  /** Max device pixel ratio (perf cap). */
  maxDpr: 1.75,
};

/* ------------------------------------------------------------------ */
/*  SHADERS                                                            */
/* ------------------------------------------------------------------ */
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

out vec4 outColor;

/* ---------- noise helpers ---------- */
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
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
// ridged noise -> thin wispy filaments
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
// anti-aliased thin ring on the floor
float ring(float r, float R, float w) {
  float fw = max(w, fwidth(r) * 1.25);
  float d = (r - R) / fw;
  return exp(-d * d) * (w / fw);
}

/* ---------- palette ---------- */
const vec3 MAGENTA = vec3(0.95, 0.30, 0.80);
const vec3 PINK    = vec3(1.00, 0.40, 0.66);
const vec3 ROSE    = vec3(0.95, 0.28, 0.42);
const vec3 PURPLE  = vec3(0.50, 0.17, 0.74);
const vec3 VIOLET  = vec3(0.45, 0.22, 0.88);
const vec3 INDIGO  = vec3(0.22, 0.25, 0.88);
const vec3 CYAN    = vec3(0.25, 0.80, 1.00);
const vec3 RED     = vec3(0.95, 0.16, 0.24);
const vec3 EMBER   = vec3(1.00, 0.42, 0.26);

// splash palette: indigo -> violet -> purple -> magenta -> pink -> red -> ember
vec3 palette(float h) {
  vec3 c = mix(INDIGO, VIOLET, smoothstep(0.00, 0.16, h));
  c = mix(c, PURPLE,  smoothstep(0.14, 0.30, h));
  c = mix(c, MAGENTA, smoothstep(0.30, 0.46, h));
  c = mix(c, PINK,    smoothstep(0.46, 0.60, h));
  c = mix(c, RED,     smoothstep(0.62, 0.78, h));
  c = mix(c, EMBER,   smoothstep(0.93, 1.00, h) * 0.7);
  return c;
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes;
  float aspect = uRes.x / uRes.y;
  float t = uTime;

  // On narrow screens zoom the floor out a bit so the edges still show.
  float fit = pow(min(1.0, aspect / 1.78), 0.55);
  float ax = aspect / fit;

  float poolY = uHorizon - uCamH;          // screen y of the centre (depth 1)
  vec3 col = vec3(0.0);

  // shared lateral colour (left purple/indigo, right pink/rose, cyan edges)
  float below = uHorizon - uv.y;

  /* ================= FLOOR ================= */
  if (below > 0.0) {
    float z = uCamH / below;                       // perspective depth
    vec2 p = vec2((uv.x - 0.5) * ax * z, z - 1.0); // floor coords, centre at (0,0)
    float r = length(p);

    // static seed offset (pattern never moves)
    vec2 q = p + vec2(t * 0.731, t * 0.417);

    // domain-warped nebula
    vec2 w = vec2(fbm(q * 1.8), fbm(q * 1.8 + vec2(5.2, 1.3)));
    float neb  = fbm(q * 2.6 + w * 1.7);
    float neb2 = fbm(q * 5.5 - w * 1.3 + 3.7);
    float fil  = ridged(q * 3.0 + w * 2.2);

    /* ---- colour SPLASHES: patches of every hue scattered over the whole floor ---- */
    float h1 = fbm(q * 2.2 + w * 2.0 + 21.0);
    float h2 = fbm(q * 3.4 - w * 1.5 + 57.0);
    float hA = clamp((h1 - 0.28) / 0.44 + 0.10 * p.x, 0.0, 1.0); // tiny warm-right bias only
    float hB = clamp((h2 - 0.28) / 0.44 - 0.10 * p.x, 0.0, 1.0);
    vec3 colA = palette(hA);
    vec3 colB = palette(1.0 - hB);                       // second layer, opposite end of palette
    float splashMix = smoothstep(0.40, 0.62, fbm(q * 2.8 + w * 2.5 + 90.0));
    vec3 hue = mix(colA, colB, splashMix);

    // red blotches sprinkled anywhere
    float redAmt = smoothstep(0.58, 0.72, fbm(q * 3.0 + w * 1.8 + 310.0));
    hue = mix(hue, RED, redAmt * 0.75);

    // cyan / blue splashes scattered around (a bit more toward the ellipse ends)
    float cy = fbm(q * 2.6 + w * 2.2 + 140.0);
    float cyAmt = smoothstep(0.56, 0.72, cy + 0.10 * smoothstep(0.3, 0.7, abs(p.x)));
    hue = mix(hue, CYAN, cyAmt * 0.85);

    // the pool warms its immediate surroundings to pink/magenta
    hue = mix(hue, mix(MAGENTA, PINK, 0.5), exp(-r * r / 0.03));

    // where the energy lives
    float glow  = exp(-r * 2.6);
    // colour band that hugs the big ellipse all the way round (incl. front arc)
    float rb = (r - 0.58) / 0.2;
    float band  = exp(-rb * rb) + 0.35 * smoothstep(0.12, 0.3, r) * (1.0 - smoothstep(0.4, 0.6, r));
    // cyan energy pockets at the left/right ends of the big ellipse
    float ex = abs(p.x) - 0.62;
    float ey = p.y / (p.y > 0.0 ? 0.13 : 0.26);
    float edges = exp(-(ex * ex / 0.016 + ey * ey));
    // perspective squashes the far half into a few pixels -> dim it so it
    // doesn't read as a bright horizon line; give the near half more energy
    float farDim = mix(1.2, 0.25, smoothstep(-0.1, 0.4, p.y));
    float sideOut = 1.0 - 0.8 * smoothstep(0.72, 1.05, abs(p.x)); // dim past the ellipse ends
    float disc  = 1.0 - smoothstep(0.65, 1.0, r);   // the whole ellipse interior gets colour
    float mask  = ((glow * 0.75 + disc * 0.22 + band * 0.22) * farDim + edges * 0.4) * sideOut + 0.02;

    float cloud = smoothstep(0.38, 0.85, neb);
    float blot  = smoothstep(0.50, 0.80, fbm(q * 4.0 + w * 3.0 + 200.0)); // sparse splash blotches
    float gate  = smoothstep(0.30, 0.62, neb2);                           // dark floor between splashes
    float intensity = mask * (0.03 + 1.0 * cloud * cloud + 0.8 * blot * blot) * gate * 1.25;

    float filaments = pow(fil, 3.2) * ((band * 0.5 + disc * 0.25 + glow * 0.4) * farDim + edges * 1.1) * sideOut;

    // electric cyan wisps at the far left / right
    float zap = ridged(q * 7.0 + w * 3.0);
    float cyanWisp = pow(zap, 5.0) * (edges + cyAmt * disc * farDim * 0.7) * sideOut * 2.0;

    // dark polished floor with faint marble veining
    float marble = fbm(p * vec2(7.0, 9.0) + 11.0);
    vec3 base = vec3(0.03, 0.009, 0.045) * (0.45 + 1.0 * marble);
    base += vec3(0.05, 0.015, 0.06) * exp(-r * 1.6);

    // faint, broken guide rings (NOT portals: thin, tinted, partially missing)
    float a = atan(p.y, p.x);
    float brk1 = smoothstep(0.25, 0.75, noise(vec2(a * 2.5, 1.0) + t));
    float brk2 = smoothstep(0.2, 0.8, noise(vec2(a * 3.5, 7.0) - t));
    float rings = 0.0;
    rings += ring(r, 0.135, 0.004) * 0.85;
    rings += ring(r, 0.60,  0.004) * 0.22 * brk2;
    rings += ring(r, 0.93,  0.005) * 0.14 * brk1;
    vec3 ringCol = mix(hue, vec3(1.0, 0.85, 0.95), 0.35);

    // the bright pool of light at the centre
    float pulse = 1.0;
    float pool  = exp(-pow(r / 0.128, 4.0)) * 0.85   // filled disc up to the inner ring
                + exp(-r * r / 0.0035) * 2.2          // hot core
                + exp(-r * r / 0.035) * 0.35;         // soft spill
    vec3 poolCol = mix(vec3(1.0, 0.45, 0.82), vec3(1.0, 0.96, 1.0), exp(-r * r / 0.006));

    vec3 floorCol = base;
    floorCol += hue * intensity;
    floorCol += mix(hue, vec3(1.0), 0.2) * filaments * 1.1;
    floorCol += CYAN * cyanWisp;
    floorCol += ringCol * rings;
    floorCol += poolCol * pool * pulse;

    // fade into the distance + dissolve at the horizon
    float horizonFade = smoothstep(0.0, 0.035, below);
    float distFade = exp(-max(z - 1.05, 0.0) * 1.3);   // far floor goes dark
    float nearFade = mix(0.5, 1.0, smoothstep(0.3, 0.8, z)); // near floor slightly darker
    floorCol *= horizonFade * mix(0.08, 1.0, distFade) * nearFade;

    col += floorCol;

    /* glossy vertical reflection of the light below the pool */
    float sx = (uv.x - 0.5) * ax;
    float downK = clamp((poolY - uv.y) / max(poolY, 1e-3), 0.0, 1.0);
    float streakX = exp(-pow(sx / 0.025, 2.0)) * 0.45 + exp(-pow(sx / 0.11, 2.0)) * 0.12;
    float streakN = 0.55 + 0.45 * noise(vec2(sx * 110.0, 0.5));
    float streak = streakX * streakN * smoothstep(0.0, 0.015, poolY - uv.y) * (1.0 - 0.75 * downK);
    col += vec3(0.95, 0.55, 0.9) * streak;


  }

  /* ================= LIGHT SCATTER (above + below horizon) ================= */
  vec2 bs = vec2((uv.x - 0.5) * ax, uv.y - poolY);
  float bloom = exp(-(bs.x * bs.x / 0.07 + bs.y * bs.y / 0.0035)) * 0.18
              + exp(-(bs.x * bs.x / 0.006 + bs.y * bs.y / 0.0005)) * 0.5;
  col += vec3(0.85, 0.38, 0.8) * bloom;

  // faint haze hugging the horizon so the floor doesn't end in a hard line
  float above = uv.y - uHorizon;
  float haze = exp(-max(above, 0.0) / 0.03) * exp(-bs.x * bs.x / 0.5) * smoothstep(-0.03, 0.0, above);
  col += vec3(0.35, 0.12, 0.45) * haze * 0.12;

  /* tone map + dither (kills banding on dark gradients) */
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

    // one full-screen triangle
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.useProgram(prog);
    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uDpr = gl.getUniformLocation(prog, "uDpr");
    gl.uniform1f(gl.getUniformLocation(prog, "uHorizon"), CONFIG.horizon);
    gl.uniform1f(gl.getUniformLocation(prog, "uCamH"), CONFIG.cameraHeight);
    gl.uniform1f(gl.getUniformLocation(prog, "uExposure"), CONFIG.exposure);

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
      draw(); // static: only redraw when the size changes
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
    </main>
  );
}