/* Soap Film — a small stable-fluids simulation carrying the film's thickness; the colour is two-beam
   thin-film interference summed over a few wavelengths, so it runs the real Newton sequence (black,
   silver, gold, magenta, blue, green…) as the film thins. Thicker film sinks, which sorts the bands
   top to bottom; the frame's edges keep feeding fresh film in. */
SKETCH("soapfilm", (() => {
  const GW = 256, GH = 144, JACOBI = 16;
  let vel, thick, pres, div, advP, forceP, divP, jacP, gradP, thickP, initP, showP, hdr = null;
  let stir = 4, lead = 0, hats = 0, hole = { x: 0.5, y: 0.5, r: 0, age: 9 }, refill = 0;
  const splats = new Float32Array(16);
  const splatAge = [9, 9, 9, 9];
  let splatI = 0;
  const G = `uniform vec2 uGrid;\n`;
  const ADV_FS = COMMON + G + `uniform sampler2D uVel, uSrc; uniform float uDt, uDiss;
void main() { vec2 uv = gl_FragCoord.xy / uGrid; vec2 v = texture(uVel, uv).xy; fragColor = texture(uSrc, uv - v * uDt / uGrid) * uDiss; }`;
  const FORCE_FS = COMMON + G + `uniform sampler2D uVel, uH; uniform float uDt, uTime, uStir, uGrav; uniform vec4 uSplat[4];
void main() {
  vec2 uv = gl_FragCoord.xy / uGrid; vec2 v = texture(uVel, uv).xy; float h = texture(uH, uv).r;
  vec2 q = uv * vec2(uGrid.x / uGrid.y, 1.0) * 2.6 + vec2(0.0, uTime * 0.04);
  float e = 0.02;
  vec2 curl = vec2(fbm(q + vec2(0.0, e)) - fbm(q - vec2(0.0, e)), -(fbm(q + vec2(e, 0.0)) - fbm(q - vec2(e, 0.0)))) / (2.0 * e);
  v += uDt * curl * uStir;
  v.y -= uDt * uGrav * (h - 0.55);
  for (int i = 0; i < 4; i++) {
    vec2 d = (uv - uSplat[i].xy) * vec2(uGrid.x / uGrid.y, 1.0);
    v += uSplat[i].z * vec2(-d.y, d.x) * exp(-dot(d, d) / (uSplat[i].w * uSplat[i].w)) * uDt * 8000.0;
  }
  v *= exp(-uDt * 0.35);
  vec2 g = gl_FragCoord.xy;
  if (g.x < 1.5 || g.y < 1.5 || g.x > uGrid.x - 1.5 || g.y > uGrid.y - 1.5) v = vec2(0.0);
  fragColor = vec4(v, 0.0, 1.0);
}`;
  const DIV_FS = COMMON + G + `uniform sampler2D uVel;
void main() { ivec2 c = ivec2(gl_FragCoord.xy); ivec2 m = ivec2(uGrid) - 1;
  float l = texelFetch(uVel, clamp(c - ivec2(1, 0), ivec2(0), m), 0).x, r = texelFetch(uVel, clamp(c + ivec2(1, 0), ivec2(0), m), 0).x;
  float b = texelFetch(uVel, clamp(c - ivec2(0, 1), ivec2(0), m), 0).y, t = texelFetch(uVel, clamp(c + ivec2(0, 1), ivec2(0), m), 0).y;
  fragColor = vec4(0.5 * (r - l + t - b), 0.0, 0.0, 1.0); }`;
  const JAC_FS = COMMON + G + `uniform sampler2D uP, uDiv;
void main() { ivec2 c = ivec2(gl_FragCoord.xy); ivec2 m = ivec2(uGrid) - 1;
  float l = texelFetch(uP, clamp(c - ivec2(1, 0), ivec2(0), m), 0).x, r = texelFetch(uP, clamp(c + ivec2(1, 0), ivec2(0), m), 0).x;
  float b = texelFetch(uP, clamp(c - ivec2(0, 1), ivec2(0), m), 0).x, t = texelFetch(uP, clamp(c + ivec2(0, 1), ivec2(0), m), 0).x;
  fragColor = vec4((l + r + b + t - texelFetch(uDiv, c, 0).x) * 0.25, 0.0, 0.0, 1.0); }`;
  const GRAD_FS = COMMON + G + `uniform sampler2D uP, uVel;
void main() { ivec2 c = ivec2(gl_FragCoord.xy); ivec2 m = ivec2(uGrid) - 1;
  float l = texelFetch(uP, clamp(c - ivec2(1, 0), ivec2(0), m), 0).x, r = texelFetch(uP, clamp(c + ivec2(1, 0), ivec2(0), m), 0).x;
  float b = texelFetch(uP, clamp(c - ivec2(0, 1), ivec2(0), m), 0).x, t = texelFetch(uP, clamp(c + ivec2(0, 1), ivec2(0), m), 0).x;
  vec2 v = texelFetch(uVel, c, 0).xy - 0.5 * vec2(r - l, t - b);
  fragColor = vec4(v, 0.0, 1.0); }`;
  const PROFILE = `float profile(vec2 uv) { return 0.04 + 0.86 * pow(1.0 - uv.y, 0.8) + 0.08 * (vnoise(uv * vec2(9.0, 5.0)) - 0.5); }\n`;
  const THICK_FS = COMMON + G + PROFILE + `uniform sampler2D uVel, uH; uniform float uDt, uDrain, uRefill; uniform vec4 uHole;
void main() {
  vec2 uv = gl_FragCoord.xy / uGrid;
  vec2 v = texture(uVel, uv).xy;
  float h = texture(uH, uv - v * uDt / uGrid).r;
  h -= uDt * uDrain * (0.25 + 0.9 * uv.y) * h;
  float edge = max(smoothstep(0.07, 0.0, uv.y), 0.6 * max(smoothstep(0.035, 0.0, uv.x), smoothstep(0.965, 1.0, uv.x)));
  h = mix(h, 0.95, clamp(edge * uDt * 3.0, 0.0, 1.0));
  h = mix(h, profile(uv), clamp(uRefill * uDt, 0.0, 1.0));
  if (uHole.z > 0.0) {
    vec2 d = (uv - uHole.xy) * vec2(uGrid.x / uGrid.y, 1.0); float r = length(d);
    if (r < uHole.z) h = 0.0; else h += uHole.w * exp(-pow((r - uHole.z) / 0.025, 2.0)) * uDt * 9.0;
  }
  fragColor = vec4(clamp(h, 0.0, 1.5), 0.0, 0.0, 1.0);
}`;
  const INIT_FS = COMMON + G + PROFILE + `void main() { fragColor = vec4(profile(gl_FragCoord.xy / uGrid), 0.0, 0.0, 1.0); }`;
  const SHOW_FS = COMMON + `uniform sampler2D uH; uniform vec2 uRes; uniform float uTime, uLead, uHats;
vec3 film(float d) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float lam = 420.0 + float(i) * 45.0;
    float I = sin(PI * 2.0 * 1.33 * d / lam); I *= I;
    c += I * vec3(exp(-pow((lam - 600.0) / 55.0, 2.0)) + 0.3 * exp(-pow((lam - 440.0) / 30.0, 2.0)), exp(-pow((lam - 545.0) / 50.0, 2.0)), exp(-pow((lam - 455.0) / 35.0, 2.0)));
  }
  return c / vec3(1.35, 1.25, 1.05);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float h = texture(uH, uv).r;
  float d = h * (540.0 + 200.0 * uLead);
  d += uHats * 35.0 * (vnoise(uv * vec2(90.0, 50.0) + uTime * 4.0) - 0.5) * smoothstep(0.05, 0.2, h);
  // the first-order silver is the brightest reflection a film has; dimmed so the colours carry the picture
  vec3 c = pow(film(d), vec3(1.45)) * smoothstep(14.0, 70.0, d) * (0.55 + 0.4 * smoothstep(90.0, 240.0, d));
  vec2 q = (uv - vec2(0.27, 0.74)) * vec2(1.0, 1.7);
  float win = smoothstep(0.3, 0.04, length(q));
  c *= 0.62 + 0.7 * win;
  c += vec3(0.02, 0.024, 0.03) * win;
  vec2 v = uv - 0.5; c *= 1.0 - 0.5 * dot(v, v);
  fragColor = vec4(c, 1.0);
}`;
  function step(p, target, setup) { bindTarget(target); p.use(); setup(p); drawFull(); }
  return {
    init() {
      advP = makeProgram(ADV_FS, null, "soap advect"); forceP = makeProgram(FORCE_FS, null, "soap force");
      divP = makeProgram(DIV_FS, null, "soap div"); jacP = makeProgram(JAC_FS, null, "soap jacobi");
      gradP = makeProgram(GRAD_FS, null, "soap grad"); thickP = makeProgram(THICK_FS, null, "soap thick");
      initP = makeProgram(INIT_FS, null, "soap init"); showP = makeProgram(SHOW_FS, null, "soap show");
      vel = makePingPong(GW, GH, {}); thick = makePingPong(GW, GH, {}); pres = makePingPong(GW, GH, {});
      div = makeTarget(GW, GH, {});
      this.reset();
    },
    reset() {
      for (const t of [thick.read, thick.write]) step(initP, t, (p) => p.f2("uGrid", GW, GH));
      for (const t of [vel.read, vel.write, pres.read, pres.write]) { bindTarget(t); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    },
    update(dt) {
      dt = Math.min(dt, 1 / 30);
      stir = approach(stir, 1.5 + 6 * S.bass, dt, 0.25);
      lead = approach(lead, S.lead, dt, 0.5);
      hats = Math.max(hats * Math.exp(-dt / 0.08), S.hit.hats);
      if (S.hit.kick) {
        const i = splatI++ % 4;
        splats.set([0.15 + 0.7 * rand(), 0.15 + 0.7 * rand(), (rand() < 0.5 ? -1 : 1) * (0.6 + 0.6 * S.hit.kick), 0.07 + 0.04 * rand()], i * 4);
        splatAge[i] = 0;
      }
      for (let i = 0; i < 4; i++) { splatAge[i] += dt; if (splatAge[i] > 0.12) splats[i * 4 + 2] = 0; }
      if (S.hit.drop) hole = { x: 0.35 + 0.3 * rand(), y: 0.4 + 0.25 * rand(), r: 0, age: 0 };
      hole.age += dt;
      const hr = hole.age < 0.55 ? 0.42 * Math.pow(hole.age / 0.55, 0.6) : 0;
      refill = hole.age > 0.55 && hole.age < 3 ? 0.9 : 0.03;
      gl.disable(gl.BLEND);
      step(advP, vel.write, (p) => p.f2("uGrid", GW, GH).tex("uVel", vel.read.tex).tex("uSrc", vel.read.tex).f1("uDt", dt).f1("uDiss", 1)); vel.swap();
      step(forceP, vel.write, (p) => p.f2("uGrid", GW, GH).tex("uVel", vel.read.tex).tex("uH", thick.read.tex).f1("uDt", dt).f1("uTime", S.time).f1("uStir", stir).f1("uGrav", 12).v4("uSplat", splats)); vel.swap();
      step(divP, div, (p) => p.f2("uGrid", GW, GH).tex("uVel", vel.read.tex));
      for (let i = 0; i < JACOBI; i++) { step(jacP, pres.write, (p) => p.f2("uGrid", GW, GH).tex("uP", pres.read.tex).tex("uDiv", div.tex)); pres.swap(); }
      step(gradP, vel.write, (p) => p.f2("uGrid", GW, GH).tex("uP", pres.read.tex).tex("uVel", vel.read.tex)); vel.swap();
      step(thickP, thick.write, (p) => p.f2("uGrid", GW, GH).tex("uVel", vel.read.tex).tex("uH", thick.read.tex).f1("uDt", dt).f1("uDrain", 0.09 + 0.06 * S.inten).f1("uRefill", refill)
        .f4("uHole", hole.x, hole.y, hr, hole.age < 0.55 ? 1 : 0)); thick.swap();
    },
    draw(w, h) {
      hdr = ensureTarget(hdr, w, h, { mips: true });
      bindTarget(hdr);
      showP.use().tex("uH", thick.read.tex).f2("uRes", w, h).f1("uTime", S.time).f1("uLead", lead).f1("uHats", hats);
      drawFull();
      bloomTo(hdr, { bloom: 0.35, exposure: 1.05, grain: 0.012, vignette: 0.25, wide: 0.2 });
    },
  };
})());
