/* =====================================================================
   Liquid glass renderer.
   - Rendering pipeline (scene -> separable blur -> composite, SDF superellipse
     shapes, smooth-min blob merging) adapted from iyinchao/liquid-glass-studio
     (MIT, © 2024 Charles Yin).
   - iOS 27 optical model and default values (paraxial lens, frost, rim
     hairline, rim-light lobes, indicator lens) from sdegenaar/liquid_glass_widgets
     (MIT, © 2024–2026 Sebastian Degenaar).
   Glass shapes follow DOM elements tagged [data-glass] (up to 8 at once):
   the rail, tab bar, action button and side panel, plus the Today cards
   (Net P&L, Evaluation, Weekly review), which are clipped to the scroll pane.
   ===================================================================== */
window.ZGlass = (() => {
  'use strict';
  const canvas = document.getElementById('scene');
  // HIG: Reduce Transparency and Increase Contrast get opaque surfaces instead of glass.
  const opaqueQuery = matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)');
  const syncOpaque = () => document.documentElement.classList.toggle('opaque-ui', opaqueQuery.matches);
  syncOpaque();
  if (opaqueQuery.addEventListener) opaqueQuery.addEventListener('change', syncOpaque);
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false }); } catch (e) { gl = null; }
  if (!gl) { document.documentElement.classList.add('no-gl'); return { ok: false, refresh() {}, setSheet() {}, setPattern() { return false; } }; }
  // Touch screens: the canvas is redrawn by script, which runs behind the native scroll on phones, so
  // glass drawn under cards that scroll would trail behind them. Those cards (data-clip) use CSS
  // backdrop blur there instead, which moves with the page; fixed chrome (tab bar, + button, sheets)
  // keeps the canvas glass.
  const touchQuery = matchMedia('(hover: none) and (pointer: coarse)');
  let touchGlass = touchQuery.matches;
  const syncTouch = () => { touchGlass = touchQuery.matches; document.documentElement.classList.toggle('touch-glass', touchGlass); };
  syncTouch();
  if (touchQuery.addEventListener) touchQuery.addEventListener('change', () => { syncTouch(); drawDirty = true; });

  const VS = `#version 300 es
  in vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

  // Ambient scene the glass refracts: soft light pools, a faint grid and a drifting price line.
  const FS_BG = `#version 300 es
  precision highp float;
  uniform vec2 u_res; uniform float u_dpr; uniform float u_time;
  uniform vec3 u_base, u_c1, u_c2, u_c3, u_line; uniform float u_lineA;
  uniform sampler2D u_pat; uniform float u_usePat;   // Pattern Craft background (see patterns.js)
  out vec4 o;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
  float price(float x, float t){
    return 0.86 + 0.035*sin(x*3.1 + t*0.05) + 0.018*sin(x*7.3 - t*0.08) + 0.009*sin(x*17.0 + t*0.11) - 0.06*x;
  }
  void main(){
    vec2 fc = gl_FragCoord.xy / u_dpr;
    vec2 p = vec2(fc.x, u_res.y - fc.y);
    vec2 uv = p / u_res;
    if (u_usePat > 0.5) {
      // Image rows run top to bottom, matching DOM y.
      o = vec4(texture(u_pat, uv).rgb + (hash(p) - 0.5) / 255.0, 1.0);
      return;
    }
    float t = u_time;
    vec3 col = u_base;
    float m = max(u_res.x, u_res.y);
    vec2 a = u_res * vec2(0.18 + 0.06*sin(t*0.07), 0.22 + 0.05*cos(t*0.06));
    vec2 b = u_res * vec2(0.86 + 0.05*cos(t*0.05), 0.78 + 0.06*sin(t*0.04));
    vec2 c = u_res * vec2(0.62 + 0.08*sin(t*0.03 + 1.7), 0.12 + 0.05*cos(t*0.05 + 0.4));
    col = mix(col, u_c1, 0.85*exp(-dot(p-a,p-a)/(0.16*m*m)));
    col = mix(col, u_c2, 0.80*exp(-dot(p-b,p-b)/(0.14*m*m)));
    col = mix(col, u_c3, 0.55*exp(-dot(p-c,p-c)/(0.06*m*m)));
    // grid (gives the refraction something visible to bend)
    vec2 g = abs(fract(p/56.0 - 0.5) - 0.5) * 56.0;
    float grid = 1.0 - smoothstep(0.0, 1.0, min(g.x, g.y));
    col = mix(col, u_line, grid * u_lineA);
    // drifting equity line + faint area below it
    float y = price(uv.x, t) * u_res.y;
    float dy = (price(uv.x + 0.001, t) - price(uv.x - 0.001, t)) * u_res.y / (0.002*u_res.x);
    float dist = abs(p.y - y) / sqrt(1.0 + dy*dy);
    col = mix(col, u_line, (1.0 - smoothstep(0.5, 1.4, dist)) * u_lineA * 1.6);
    col = mix(col, u_line, step(y, p.y) * u_lineA * 0.35 * smoothstep(u_res.y, y, p.y));
    col += (hash(p + fract(t)) - 0.5) / 255.0;
    o = vec4(col, 1.0);
  }`;

  const FS_BLUR = `#version 300 es
  precision highp float;
  uniform sampler2D u_src; uniform vec2 u_dir; uniform vec2 u_out;
  out vec4 o;
  void main(){
    vec2 uv = gl_FragCoord.xy / u_out;
    vec3 c = vec3(0.0); float ws = 0.0;
    for (int i = -8; i <= 8; i++) {
      float w = exp(-float(i*i) / 32.0);
      c += texture(u_src, uv + u_dir * float(i)).rgb * w; ws += w;
    }
    o = vec4(c / ws, 1.0);
  }`;

  // Composite pass. Optical model follows the iOS 27 "regular" material as
  // calibrated in sdegenaar/liquid_glass_widgets (MIT, © 2024–2026 Sebastian
  // Degenaar): paraxial lens across the bevel, luminance-adaptive frosted body,
  // half-point rim hairline darkened across the light axis, two rim-light lobes
  // along it, and a clear indicator lens with its own rim.
  const FS_MAIN = `#version 300 es
  precision highp float;
  uniform sampler2D u_bg; uniform sampler2D u_blur;
  uniform vec2 u_res; uniform float u_dpr;
  uniform vec4 u_rect[8]; uniform vec4 u_prm[8]; uniform int u_n; uniform vec4 u_clip;
  uniform vec4 u_ind; uniform float u_indR; uniform float u_indA;
  uniform vec3 u_tint; uniform float u_tintA; uniform float u_sat; uniform float u_frostOp;
  uniform float u_rimShade; uniform float u_rimLight; uniform float u_rimEnds; uniform vec2 u_light;
  uniform float u_bodyShade; uniform float u_shadow;
  out vec4 o;
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

  float smin(float a, float b, float k){
    float h = clamp(0.5 + 0.5*(b - a)/k, 0.0, 1.0);
    return mix(b, a, h) - k*h*(1.0 - h);
  }
  // Rounded rect with superellipse corners (continuous-corner look).
  float sdRR(vec2 p, vec2 c, vec2 h, float r){
    p = abs(p - c);
    r = min(r, min(h.x, h.y));
    vec2 d = p - h + r;
    if (d.x > 0.0 && d.y > 0.0) { float n = 3.2; return pow(pow(d.x, n) + pow(d.y, n), 1.0/n) - r; }
    return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - r;
  }
  float clipD(vec2 p){
    return max(max(u_clip.x - p.x, p.x - u_clip.z), max(u_clip.y - p.y, p.y - u_clip.w));
  }
  float field(vec2 p){
    float chrome = 1e5;   // navigation glass: nearby pieces melt together (tab bar + button)
    float cards = 1e5;    // content cards clipped to the pane: never merge with anything
    for (int i = 0; i < 8; i++) {
      if (i >= u_n) break;
      float s = sdRR(p, u_rect[i].xy, u_rect[i].zw, u_prm[i].x);
      if (u_prm[i].y > 0.5) cards = min(cards, max(s, clipD(p)));
      else chrome = smin(chrome, s, 18.0);
    }
    return min(chrome, cards);
  }
  vec2 fieldN(vec2 p){
    vec2 g = vec2(field(p + vec2(1.0, 0.0)) - field(p - vec2(1.0, 0.0)),
                  field(p + vec2(0.0, 1.0)) - field(p - vec2(0.0, 1.0)));
    return length(g) > 1e-4 ? normalize(g) : vec2(0.0);
  }
  vec2 indN(vec2 p){
    vec2 g = vec2(sdRR(p + vec2(1.0,0.0), u_ind.xy, u_ind.zw, u_indR) - sdRR(p - vec2(1.0,0.0), u_ind.xy, u_ind.zw, u_indR),
                  sdRR(p + vec2(0.0,1.0), u_ind.xy, u_ind.zw, u_indR) - sdRR(p - vec2(0.0,1.0), u_ind.xy, u_ind.zw, u_indR));
    return length(g) > 1e-4 ? normalize(g) : vec2(0.0);
  }
  vec2 toUV(vec2 p){ return vec2(p.x / u_res.x, 1.0 - p.y / u_res.y); }
  vec3 saturate3(vec3 c, float s){ float l = dot(c, LUMA); return clamp(mix(vec3(l), c, s), 0.0, 1.0); }
  // Rim light: two lobes at the ends of the light axis, a sharp core just
  // inside the hairline with a soft tail into the body, eased on bright bodies.
  float rimLightAt(vec2 n, float depth, vec3 c, float litW, float oppW, float tailW){
    float along = dot(n, u_light);
    float lobe = litW * pow(max(along, 0.0), 3.0) + oppW * pow(max(-along, 0.0), 3.0);
    float inset = max(0.0, depth - 0.75);
    float ease = pow(1.0 - clamp(dot(c, LUMA), 0.0, 1.0), 0.3);
    return lobe * ease * (0.175 * exp(-inset / 1.5) + tailW * exp(-inset / 8.0));
  }
  // Hairline darkening: 0.314 across the light axis, rimEnds of that at its ends.
  float rimShadeAt(vec2 n, float ends){
    float along = dot(n, u_light);
    float across = pow(max(1.0 - along * along, 0.0), 1.75);
    return 0.314 * mix(ends, 1.0, across);
  }

  void main(){
    vec2 fc = gl_FragCoord.xy / u_dpr;
    vec2 p = vec2(fc.x, u_res.y - fc.y);
    vec2 uv = toUV(p);
    vec3 col = texture(u_bg, uv).rgb;
    float d = field(p);

    // Soft drop shadow (light material only): 7 px down, ~10 px blur.
    if (u_shadow > 0.0 && d > 0.0) {
      float ds = field(p - vec2(0.0, 7.0));
      col *= 1.0 - u_shadow * (1.0 - smoothstep(-6.0, 12.0, ds));
    }

    if (d < 1.0) {
      float depth = max(-d, 0.0);
      vec2 n = fieldN(p);

      // Paraxial lens: deviation = (n - 1) * slope, slope = sin^2(incidence),
      // sin(incidence) falling linearly across the bevel. Folds near the rim
      // into a compressed mirror of the interior, like the native material.
      float bevel = 14.0;
      float si = clamp(1.0 - depth / bevel, 0.0, 1.0);
      vec2 disp = -n * 0.24 * si * si * 86.0;

      // Active-tab indicator: a clear (unfrosted) lens with its own bevel.
      float di = 1e5, inInd = 0.0;
      vec2 ni = vec2(0.0);
      if (u_indA > 0.01) {
        di = sdRR(p, u_ind.xy, u_ind.zw, u_indR);
        if (di < 1.0) {
          ni = indN(p);
          inInd = (1.0 - smoothstep(-0.6, 0.6, di)) * u_indA;
          float sj = clamp(1.0 - max(-di, 0.0) / 10.0, 0.0, 1.0);
          disp = mix(disp, -ni * 0.17 * sj * sj * 75.0, inInd);
        }
      }

      vec2 duv = vec2(disp.x, -disp.y) / u_res;
      vec3 sharp = texture(u_bg, uv + duv).rgb;
      vec3 cloud = texture(u_blur, uv + duv).rgb;
      vec3 frost = mix(mix(sharp, cloud, 0.55), cloud, u_frostOp);
      vec3 body = mix(frost, sharp, inInd);

      // Content-adaptive strength: richer over dark backdrops, subtler over bright.
      float luma = dot(body, LUMA);
      float adapt = mix(1.2, 0.8, luma);
      body = saturate3(body, mix(u_sat * adapt, 1.0, inInd));
      body = mix(body, u_tint, u_tintA * (1.0 - inInd));
      body *= 1.0 - u_bodyShade * luma * luma * (1.0 - inInd);

      // Hairline: the unfrosted backdrop just outside the edge.
      float hair = 1.0 - smoothstep(0.35, 1.0, depth);
      vec3 c = mix(body, texture(u_bg, toUV(p + n * 1.0)).rgb, hair);
      c += vec3(u_rimLight * rimLightAt(n, depth, c, 1.0, 0.85, 0.035) * (1.0 - hair));
      c -= vec3(u_rimShade * rimShadeAt(n, u_rimEnds) * hair);

      if (inInd > 0.0) {
        float dIn = max(-di, 0.0);
        float hi = (1.0 - smoothstep(0.35, 1.0, dIn)) * inInd;
        float arch = ni.y * ni.y * 0.6;
        // Small pill: keep the lobes in the edge band so they don't meet at the
        // medial axis (which would draw an X across the lens).
        float band = 1.0 - smoothstep(3.0, 8.0, dIn);
        c += vec3(1.32 * u_rimLight * max(rimLightAt(ni, dIn, c, 0.84, 1.02, 0.0), arch * 0.06) * band * (1.0 - hi) * inInd);
        c += vec3(0.105 * (1.0 - clamp(luma, 0.0, 1.0)) * inInd * (1.0 - hi) * clamp(u_rimLight, 0.0, 1.0));
        c -= vec3(u_rimShade * rimShadeAt(ni, 0.56) * hi);
      }
      col = mix(clamp(c, 0.0, 1.0), col, smoothstep(-0.7, 0.7, d));
    }
    o = vec4(col, 1.0);
  }`;

  function shader(type, src) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(fs) {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const name = info.name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, info.name); }
    return { p, u };
  }
  let P;
  try { P = { bg: program(FS_BG), blur: program(FS_BLUR), main: program(FS_MAIN) }; }
  catch (e) { console.warn('Liquid glass disabled:', e); document.documentElement.classList.add('no-gl'); return { ok: false, refresh() {}, setSheet() {}, setPattern() { return false; } }; }

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  function target(w, h) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }
  function free(t) { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } }

  let W = 0, H = 0, dpr = 1, T = {};
  // The canvas's own box is the truth: the installed iPhone app can change its height without a
  // resize event (e.g. after an update reload), which left the glass drawn stretched below the content.
  const boxSize = () => { const r = canvas.getBoundingClientRect(); return [Math.round(r.width) || window.innerWidth, Math.round(r.height) || window.innerHeight]; };
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    [W, H] = boxSize();
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    [T.bg, T.a, T.b].forEach(free);
    T.bg = target(canvas.width, canvas.height);
    const sw = Math.max(1, Math.round(canvas.width / 4)), sh = Math.max(1, Math.round(canvas.height / 4));
    T.a = target(sw, sh); T.b = target(sw, sh);
  }

  let colors = {};
  const hex = (h) => { h = h.trim().replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
  function readTheme() {
    const cs = getComputedStyle(document.documentElement);
    const v = (k) => cs.getPropertyValue(k).trim();
    colors = {
      base: hex(v('--scene-base')), c1: hex(v('--scene-1')), c2: hex(v('--scene-2')), c3: hex(v('--scene-3')),
      line: hex(v('--scene-line')), lineA: parseFloat(v('--scene-line-a')),
      tint: hex(v('--glass-tint')), tintA: parseFloat(v('--glass-tint-a')), sat: parseFloat(v('--glass-sat')), frostOp: parseFloat(v('--glass-frost')),
      rimShade: parseFloat(v('--glass-rim-shade')), rimLight: parseFloat(v('--glass-rim-light')), rimEnds: parseFloat(v('--glass-rim-ends')),
      lightY: parseFloat(v('--glass-light-y')), bodyShade: parseFloat(v('--glass-body-shade')), shadow: parseFloat(v('--glass-shadow')),
    };
  }

  // Spring-driven lens that slides between nav items.
  const ind = { x: 0, y: 0, w: 0, h: 0, vx: 0, vy: 0, vw: 0, vh: 0, a: 0, init: false };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  function stepIndicator(dt) {
    const nav = [...document.querySelectorAll('[data-navgroup="tab"][data-glass] [aria-current="page"]')].find((el) => el.offsetParent !== null);
    if (!nav) { ind.a += (0 - ind.a) * 0.2; return; }
    const r = nav.getBoundingClientRect();
    // the lens takes the tab's own corner radius from CSS, so it nests inside the bar's corners
    ind.r = parseFloat(getComputedStyle(nav).borderTopLeftRadius) || 16;
    const tx = r.left + r.width / 2, ty = r.top + r.height / 2, tw = r.width / 2, th = r.height / 2;
    if (!ind.init || reduce.matches) { Object.assign(ind, { x: tx, y: ty, w: tw, h: th, vx: 0, vy: 0, vw: 0, vh: 0, init: true }); }
    const k = 260, c = 24;
    for (const [p, v, t] of [['x', 'vx', tx], ['y', 'vy', ty], ['w', 'vw', tw], ['h', 'vh', th]]) {
      const f = -k * (ind[p] - t) - c * ind[v];
      ind[v] += f * dt; ind[p] += ind[v] * dt;
    }
    // stretch while moving, like a liquid droplet
    ind.stretch = Math.min(18, Math.abs(ind.vx) * 0.012 + Math.abs(ind.vy) * 0.012);
    ind.a += (1 - ind.a) * 0.15;
  }

  const rects = new Float32Array(32), prms = new Float32Array(32);
  let start = performance.now(), last = start, sheetOpen = false;
  // Render on demand: the scene + blur passes rerun only when the background
  // changes (or every frame for the animated ambient scene); the composite
  // reruns only when a glass shape, the tab lens or the theme changes.
  let sceneDirty = true, drawDirty = true, lastSig = '';
  const markDirty = () => { sceneDirty = true; drawDirty = true; };
  const pane = document.getElementById('pane');

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden || document.documentElement.classList.contains('opaque-ui')) { markDirty(); return; }
    const dt = Math.min(0.033, (now - last) / 1000); last = now;
    const [bw, bh] = boxSize();
    if (Math.abs(bw - W) > 1 || Math.abs(bh - H) > 1) { resize(); markDirty(); }
    const time = reduce.matches ? 12.0 : (now - start) / 1000;
    stepIndicator(dt);

    // collect glass shapes from the DOM
    let n = 0;
    const pr = pane.getBoundingClientRect();
    for (const el of document.querySelectorAll('[data-glass]')) {
      if (n >= 8 || el.offsetParent === null && !el.hasAttribute('data-sheet')) continue;
      const clip = el.hasAttribute('data-clip');
      if (clip && (sheetOpen || touchGlass)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right < -40 || r.left > W + 40 || r.bottom < -40 || r.top > H + 40) continue;
      if (clip && (r.bottom < pr.top || r.top > pr.bottom)) continue;
      const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20;
      rects.set([r.left + r.width / 2, r.top + r.height / 2, r.width / 2, r.height / 2], n * 4);
      prms.set([rad, clip ? 1 : 0, 0, 0], n * 4);
      n++;
    }

    const animated = !patReady && !reduce.matches;
    const q = (v) => Math.round(v * 20);
    const sig = [n, ...Array.from(rects.subarray(0, n * 4), q), ...Array.from(prms.subarray(0, n * 4), q),
      q(pr.left), q(pr.top), q(pr.right), q(pr.bottom), sheetOpen ? 1 : 0,
      q(ind.x), q(ind.y), q(ind.w), q(ind.h), q(ind.stretch || 0), q(ind.r || 0), Math.round((ind.a || 0) * 500)].join(',');
    if (!animated && !sceneDirty && !drawDirty && sig === lastSig) return;
    lastSig = sig; drawDirty = false;
    Glass.draws++;

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    if (animated || sceneDirty) {
    sceneDirty = false;
    // 1) ambient scene
    gl.useProgram(P.bg.p); gl.bindFramebuffer(gl.FRAMEBUFFER, T.bg.fb); gl.viewport(0, 0, T.bg.w, T.bg.h);
    const u = P.bg.u;
    gl.uniform2f(u.u_res, W, H); gl.uniform1f(u.u_dpr, dpr); gl.uniform1f(u.u_time, time);
    gl.uniform3fv(u.u_base, colors.base); gl.uniform3fv(u.u_c1, colors.c1); gl.uniform3fv(u.u_c2, colors.c2); gl.uniform3fv(u.u_c3, colors.c3);
    gl.uniform3fv(u.u_line, colors.line); gl.uniform1f(u.u_lineA, colors.lineA);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, patTex); gl.uniform1i(u.u_pat, 2);
    gl.uniform1f(u.u_usePat, patReady ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2) frosted copy: separable gaussian at quarter resolution, two rounds
    gl.useProgram(P.blur.p);
    const ub = P.blur.u;
    const pass = (src, dst, dx, dy) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, dst.w, dst.h);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.tex); gl.uniform1i(ub.u_src, 0);
      gl.uniform2f(ub.u_dir, dx, dy); gl.uniform2f(ub.u_out, dst.w, dst.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(T.bg, T.a, 1 / T.a.w, 0); pass(T.a, T.b, 0, 1 / T.b.h);
    pass(T.b, T.a, 1 / T.a.w, 0); pass(T.a, T.b, 0, 1 / T.b.h);
    }

    // 3) composite glass
    gl.useProgram(P.main.p); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height);
    const um = P.main.u;
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.bg.tex); gl.uniform1i(um.u_bg, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.b.tex); gl.uniform1i(um.u_blur, 1);
    gl.uniform2f(um.u_res, W, H); gl.uniform1f(um.u_dpr, dpr);
    gl.uniform4fv(um.u_rect, rects); gl.uniform4fv(um.u_prm, prms); gl.uniform1i(um.u_n, n);
    gl.uniform4f(um.u_clip, pr.left, pr.top, pr.right, pr.bottom);
    const s = ind.stretch || 0;
    gl.uniform4f(um.u_ind, ind.x, ind.y, ind.w + s, Math.max(4, ind.h - s * 0.25));
    gl.uniform1f(um.u_indR, Math.min(ind.h, ind.r || 16)); gl.uniform1f(um.u_indA, sheetOpen ? 0 : ind.a);
    gl.uniform3fv(um.u_tint, colors.tint); gl.uniform1f(um.u_tintA, colors.tintA);
    gl.uniform1f(um.u_sat, colors.sat); gl.uniform1f(um.u_frostOp, colors.frostOp);
    gl.uniform1f(um.u_rimShade, colors.rimShade); gl.uniform1f(um.u_rimLight, colors.rimLight); gl.uniform1f(um.u_rimEnds, colors.rimEnds);
    gl.uniform2f(um.u_light, 0, colors.lightY); gl.uniform1f(um.u_bodyShade, colors.bodyShade); gl.uniform1f(um.u_shadow, colors.shadow);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // Pattern texture: an image of the active Pattern Craft background.
  const patTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, patTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let patReady = false;
  /** Use `img` as the scene (null = animated ambient scene). Returns false if the browser refuses the image. */
  function setPattern(img) {
    markDirty();
    if (!img) { patReady = false; return true; }
    gl.bindTexture(gl.TEXTURE_2D, patTex);
    try {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    } catch (e) {
      patReady = false;   // e.g. Safari treats SVG foreignObject images as tainted
      return false;
    }
    patReady = true;
    return true;
  }

  resize(); readTheme();
  window.addEventListener('resize', () => { resize(); markDirty(); });
  window.addEventListener('pageshow', () => { resize(); markDirty(); });
  if (window.visualViewport) visualViewport.addEventListener('resize', () => { resize(); markDirty(); });
  requestAnimationFrame(frame);
  const Glass = {
    ok: true,
    draws: 0,   // frames actually rendered (for testing)
    refresh() { readTheme(); markDirty(); },
    setSheet(open) { sheetOpen = open; drawDirty = true; },
    setPattern,
  };
  return Glass;
})();
