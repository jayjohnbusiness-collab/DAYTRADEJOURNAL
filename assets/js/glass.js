/* =====================================================================
   Liquid glass renderer — adapted from iyinchao/liquid-glass-studio (MIT,
   © 2024 Charles Yin): SDF superellipse shapes, smooth-min blob merging,
   Snell-style edge refraction, RGB dispersion, fresnel rim and angular glare.
   Here the glass shapes follow DOM elements tagged [data-glass].
   ===================================================================== */
window.ZGlass = (() => {
  'use strict';
  const canvas = document.getElementById('scene');
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: false }); } catch (e) { gl = null; }
  if (!gl) { document.documentElement.classList.add('no-gl'); return { ok: false, refresh() {}, setSheet() {} }; }

  const VS = `#version 300 es
  in vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }`;

  // Ambient scene the glass refracts: soft light pools, a faint grid and a drifting price line.
  const FS_BG = `#version 300 es
  precision highp float;
  uniform vec2 u_res; uniform float u_dpr; uniform float u_time;
  uniform vec3 u_base, u_c1, u_c2, u_c3, u_line; uniform float u_lineA;
  out vec4 o;
  float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
  float price(float x, float t){
    return 0.86 + 0.035*sin(x*3.1 + t*0.05) + 0.018*sin(x*7.3 - t*0.08) + 0.009*sin(x*17.0 + t*0.11) - 0.06*x;
  }
  void main(){
    vec2 fc = gl_FragCoord.xy / u_dpr;
    vec2 p = vec2(fc.x, u_res.y - fc.y);
    vec2 uv = p / u_res;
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

  const FS_MAIN = `#version 300 es
  precision highp float;
  uniform sampler2D u_bg; uniform sampler2D u_blur;
  uniform vec2 u_res; uniform float u_dpr;
  uniform vec4 u_rect[8]; uniform vec4 u_prm[8]; uniform int u_n; uniform vec4 u_clip;
  uniform vec4 u_ind; uniform float u_indR; uniform float u_indA;
  uniform vec3 u_tint; uniform float u_tintA; uniform float u_rim; uniform float u_shadow;
  out vec4 o;

  float smin(float a, float b, float k){
    float h = clamp(0.5 + 0.5*(b - a)/k, 0.0, 1.0);
    return mix(b, a, h) - k*h*(1.0 - h);
  }
  // Rounded rect with superellipse corners (as in the studio's roundedRectSDF).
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
    float d = 1e5;
    for (int i = 0; i < 8; i++) {
      if (i >= u_n) break;
      float s = sdRR(p, u_rect[i].xy, u_rect[i].zw, u_prm[i].x);
      if (u_prm[i].y > 0.5) s = max(s, clipD(p));
      d = smin(d, s, 18.0);   // liquid merge between nearby shapes
    }
    return d;
  }
  float edgeFactor(float depth, float thick, float ior){
    if (depth >= thick) return 0.0;
    float x = clamp(1.0 - depth/thick, 0.0, 1.0);
    float ti = asin(clamp(x*x, 0.0, 1.0));
    float tt = asin(clamp(sin(ti)/ior, -1.0, 1.0));
    return -tan(tt - ti);
  }
  vec2 toUV(vec2 p){ return vec2(p.x / u_res.x, 1.0 - p.y / u_res.y); }

  void main(){
    vec2 fc = gl_FragCoord.xy / u_dpr;
    vec2 p = vec2(fc.x, u_res.y - fc.y);
    vec2 uv = toUV(p);
    vec3 bg = texture(u_bg, uv).rgb;
    vec3 col = bg;
    float d = field(p);

    if (d > 0.0) {
      // soft contact shadow under the glass
      float sh = exp(-d / 16.0) * u_shadow * smoothstep(0.0, 2.0, d) * 0.55;
      col *= 1.0 - sh;
    }
    if (d < 1.0) {
      float depth = max(-d, 0.0);
      vec2 g = vec2(field(p + vec2(1.0, 0.0)) - field(p - vec2(1.0, 0.0)),
                    field(p + vec2(0.0, 1.0)) - field(p - vec2(0.0, 1.0)));
      vec2 n = length(g) > 1e-4 ? normalize(g) : vec2(0.0);
      float thick = 24.0;
      vec2 off = -n * edgeFactor(depth, thick, 1.5) * 22.0;

      // active-tab lens inside the bar: its own small refraction + rim
      float di = sdRR(p, u_ind.xy, u_ind.zw, u_indR);
      vec2 ni = vec2(0.0);
      if (u_indA > 0.01 && di < 1.0) {
        vec2 gi = vec2(sdRR(p + vec2(1.0,0.0), u_ind.xy, u_ind.zw, u_indR) - sdRR(p - vec2(1.0,0.0), u_ind.xy, u_ind.zw, u_indR),
                       sdRR(p + vec2(0.0,1.0), u_ind.xy, u_ind.zw, u_indR) - sdRR(p - vec2(0.0,1.0), u_ind.xy, u_ind.zw, u_indR));
        ni = length(gi) > 1e-4 ? normalize(gi) : vec2(0.0);
        off += -ni * edgeFactor(max(-di, 0.0), 12.0, 1.4) * 9.0 * u_indA;
      }

      float frost = clamp(depth / thick, 0.0, 1.0);
      vec2 duv = vec2(off.x, -off.y) / u_res;
      // chromatic dispersion: each channel bends slightly differently
      vec3 s;
      s.r = mix(texture(u_bg, uv + duv*0.92).r, texture(u_blur, uv + duv*0.92).r, frost);
      s.g = mix(texture(u_bg, uv + duv).g,      texture(u_blur, uv + duv).g,      frost);
      s.b = mix(texture(u_bg, uv + duv*1.08).b, texture(u_blur, uv + duv*1.08).b, frost);

      s = mix(s, u_tint, u_tintA);
      // fresnel rim
      float fr = pow(clamp(1.0 - depth / 9.0, 0.0, 1.0), 2.2);
      s = mix(s, vec3(1.0), fr * u_rim * 0.55);
      // angular glare, strongest top-left, softer bottom-right
      float ang = atan(n.y, n.x);
      float gA = pow(0.5 + 0.5*cos(2.0*(ang + 2.356)), 5.0) * (n.y < 0.0 ? 1.0 : 0.5);
      float gR = pow(clamp(1.0 - depth / 5.0, 0.0, 1.0), 1.4);
      s = mix(s, vec3(1.0), gA * gR * u_rim);

      if (u_indA > 0.01 && di < 1.0) {
        float din = max(-di, 0.0);
        s = mix(s, vec3(1.0), 0.07 * u_indA);
        float rimI = pow(clamp(1.0 - din / 3.0, 0.0, 1.0), 2.0);
        float angI = atan(ni.y, ni.x);
        float gI = 0.35 + 0.65*pow(0.5 + 0.5*cos(2.0*(angI + 2.356)), 3.0);
        s = mix(s, vec3(1.0), rimI * gI * 0.45 * u_indA * (1.0 - smoothstep(-0.5, 0.7, di)));
      }
      col = mix(s, col, smoothstep(-0.7, 0.7, d));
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
  catch (e) { console.warn('Liquid glass disabled:', e); document.documentElement.classList.add('no-gl'); return { ok: false, refresh() {}, setSheet() {} }; }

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
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    W = window.innerWidth; H = window.innerHeight;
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
      tint: hex(v('--glass-tint')), tintA: parseFloat(v('--glass-tint-a')), rim: parseFloat(v('--glass-rim')), shadow: parseFloat(v('--glass-shadow')),
    };
  }

  // Spring-driven lens that slides between nav items.
  const ind = { x: 0, y: 0, w: 0, h: 0, vx: 0, vy: 0, vw: 0, vh: 0, a: 0, init: false };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  function stepIndicator(dt) {
    const nav = [...document.querySelectorAll('[data-navgroup] [aria-current="page"]')].find((el) => el.offsetParent !== null);
    if (!nav) { ind.a += (0 - ind.a) * 0.2; return; }
    const r = nav.getBoundingClientRect();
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
  const pane = document.getElementById('pane');

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    const dt = Math.min(0.033, (now - last) / 1000); last = now;
    const time = reduce.matches ? 12.0 : (now - start) / 1000;
    stepIndicator(dt);

    // collect glass shapes from the DOM
    let n = 0;
    const pr = pane.getBoundingClientRect();
    for (const el of document.querySelectorAll('[data-glass]')) {
      if (n >= 8 || el.offsetParent === null && !el.hasAttribute('data-sheet')) continue;
      const clip = el.hasAttribute('data-clip');
      if (clip && sheetOpen) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right < -40 || r.left > W + 40 || r.bottom < -40 || r.top > H + 40) continue;
      if (clip && (r.bottom < pr.top || r.top > pr.bottom)) continue;
      const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20;
      rects.set([r.left + r.width / 2, r.top + r.height / 2, r.width / 2, r.height / 2], n * 4);
      prms.set([rad, clip ? 1 : 0, 0, 0], n * 4);
      n++;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    // 1) ambient scene
    gl.useProgram(P.bg.p); gl.bindFramebuffer(gl.FRAMEBUFFER, T.bg.fb); gl.viewport(0, 0, T.bg.w, T.bg.h);
    const u = P.bg.u;
    gl.uniform2f(u.u_res, W, H); gl.uniform1f(u.u_dpr, dpr); gl.uniform1f(u.u_time, time);
    gl.uniform3fv(u.u_base, colors.base); gl.uniform3fv(u.u_c1, colors.c1); gl.uniform3fv(u.u_c2, colors.c2); gl.uniform3fv(u.u_c3, colors.c3);
    gl.uniform3fv(u.u_line, colors.line); gl.uniform1f(u.u_lineA, colors.lineA);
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
    gl.uniform1f(um.u_indR, Math.min(ind.h, 16)); gl.uniform1f(um.u_indA, sheetOpen ? 0 : ind.a);
    gl.uniform3fv(um.u_tint, colors.tint); gl.uniform1f(um.u_tintA, colors.tintA);
    gl.uniform1f(um.u_rim, colors.rim); gl.uniform1f(um.u_shadow, colors.shadow);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  resize(); readTheme();
  window.addEventListener('resize', resize);
  requestAnimationFrame(frame);
  return {
    ok: true,
    refresh() { readTheme(); },
    setSheet(open) { sheetOpen = open; },
  };
})();
