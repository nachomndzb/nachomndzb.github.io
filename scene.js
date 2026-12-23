// The room: an original three.js scene for nachomndzb.github.io.
// A bedroom desk in Asturias around 2001, at night: a beige tower PC and a CRT
// monitor running a DOS-style terminal that introduces the site. The four
// sections are TV channels shown as cards over the scene.
// The room itself is modelled in Blender (blender/room.py) and its light is
// baked with Cycles into three layers: the desk lamp, the window and the CRT.
// The shader below mixes them live, so the lamp can be switched, the screen
// flickers onto the desk and lightning comes through the window. The screen,
// the street outside, the rain and the sound are made here at load.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeArcade } from './arcade.js';

const d = document;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

const CHANNELS = [
  { id: 'about',     ch: '01', title: 'About' },
  { id: 'now',       ch: '02', title: 'Now' },
  { id: 'before',    ch: '03', title: 'Before' },
  { id: 'elsewhere', ch: '04', title: 'Elsewhere' },
];

const PROMPT = 'C:\\NACHO>';
const SCRIPT = [
  ['cmd', 'whoami'],
  ['out', 'Ignacio Méndez-Bonito'],
  ['out', 'Senior Forward Deployed Engineer - DGE, Abu Dhabi'],
  ['cmd', 'type now.txt'],
  ['out', 'Agentic recruitment platform for the Abu Dhabi Government'],
  ['out', '50+ entities - ~10,000 HR users - time-to-hire 45 -> ~20 days'],
  ['cmd', 'dir channels'],
  ['out', ' 01-ABOUT    02-NOW    03-BEFORE    04-ELSEWHERE'],
  ['cmd', 'dir games'],
  ['out', ' DIALUP.EXE   MUDANZA.EXE   BAJADA.EXE'],
  ['out', ' click the screen or press G to play'],
  ['cmd', ''],
];

// ---------- small procedural helpers ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function tex(w, h, draw, { repeat = [1, 1], srgb = true, wrap = true } = {}) {
  const c = d.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  t.anisotropy = 8;
  return t;
}
// ---------- the CRT's terminal, drawn to a canvas texture ----------
function makeScreen(onType) {
  const c = d.createElement('canvas'); c.width = 1024; c.height = 768;
  const g = c.getContext('2d');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const st = { line: 0, chars: 0, done: false, cursor: true, osd: null, osdT: 0, dirty: true, nextAt: 0 };
  let blinkAt = 0, startAt = null, game = null;

  function draw() {
    if (game && game.transparent) g.clearRect(0, 0, 1024, 768);
    else { g.fillStyle = '#050607'; g.fillRect(0, 0, 1024, 768); }
    g.textBaseline = 'top'; g.textAlign = 'left';
    if (game) game.draw(g); else drawTerm();
    drawGlass();
  }
  function drawTerm() {
    g.font = '39px VT323, "IBM Plex Mono", monospace';
    let y = 56;
    for (let i = 0; i <= st.line && i < SCRIPT.length; i++) {
      const [kind, text] = SCRIPT[i];
      const typed = i < st.line ? text : text.slice(0, st.chars);
      if (kind === 'cmd') {
        g.fillStyle = '#e9e9e4'; g.fillText(PROMPT + typed, 48, y);
        if (i === st.line && st.cursor) { const cw = g.measureText(PROMPT + typed).width; g.fillRect(48 + cw + 6, y + 32, 19, 5); }
      } else {
        g.fillStyle = '#b9b9b2'; g.fillText(typed, 48, y);
      }
      y += 46;
    }
  }
  function drawGlass() {
    if (st.osd) {
      const a = Math.min(1, st.osdT * 4) * Math.min(1, Math.max(0, (2.2 - st.osdT) * 2));
      g.globalAlpha = a; g.font = '110px VT323, monospace'; g.fillStyle = '#e9e9e4'; g.textAlign = 'right';
      g.fillText(st.osd, 976, 36); g.textAlign = 'left'; g.globalAlpha = 1;
    }
    g.fillStyle = 'rgba(0,0,0,.28)';
    for (let s = 0; s < 768; s += 3) g.fillRect(0, s, 1024, 1);
    const v = g.createRadialGradient(512, 384, 300, 512, 384, 760);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.6)');
    g.fillStyle = v; g.fillRect(0, 0, 1024, 768);
    t.needsUpdate = true; st.dirty = false;
  }
  function tick(time, dt) {
    if (game) { game.tick(dt); if (st.osd) { st.osdT += dt; if (st.osdT > 2.2) st.osd = null; } draw(); return; }
    if (startAt === null) startAt = time + 1.1;
    if (!st.done && time >= startAt && time >= st.nextAt) {
      const [kind, text] = SCRIPT[st.line];
      if (kind === 'cmd' && st.chars < text.length) {
        st.chars++; st.nextAt = time + (reduced ? 0 : 0.05 + Math.random() * 0.05);
        onType && onType();
      } else if (st.line < SCRIPT.length - 1) {
        st.line++; st.chars = 0;
        const [nk, nt] = SCRIPT[st.line];
        if (nk === 'out') st.chars = nt.length;
        st.nextAt = time + (reduced ? 0 : (nk === 'out' ? 0.2 : 0.55));
      } else {
        st.done = true;
      }
      st.dirty = true;
    }
    if (time >= blinkAt) { st.cursor = !st.cursor; blinkAt = time + 0.5; st.dirty = true; }
    if (st.osd) { st.osdT += dt; st.dirty = true; if (st.osdT > 2.2) st.osd = null; }
    if (st.dirty) draw();
  }
  return {
    tex: t, tick,
    osd(text) { st.osd = text; st.osdT = 0; st.dirty = true; },
    play(gm) { game = gm; st.dirty = true; },
    quit() { game = null; st.dirty = true; },
    get playing() { return !!game; },
  };
}

// ---------- out of the window: an Asturian street on a rainy night, in three layers ----------
function makeStreet() {
  const r = mulberry32(2001);
  const W = 1024, H = 512, horizon = 350;
  const sky = tex(W, H, (g) => {
    const s = g.createLinearGradient(0, 0, 0, H);
    s.addColorStop(0, '#090b12'); s.addColorStop(.55, '#1a1d28'); s.addColorStop(.68, '#3a2e26'); s.addColorStop(.72, '#2a2320'); s.addColorStop(1, '#0a0b0e');
    g.fillStyle = s; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 120; i++) {
      const x = r() * W, y = 40 + r() * 220, rad = 40 + r() * 90, grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, 'rgba(70,72,86,.12)'); grd.addColorStop(1, 'rgba(70,72,86,0)');
      g.fillStyle = grd; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // hills
    g.fillStyle = '#0c0f14'; g.beginPath(); g.moveTo(0, 300);
    for (let x = 0; x <= W; x += 32) g.lineTo(x, 265 + Math.sin(x / 90) * 18 + Math.sin(x / 37) * 9 + r() * 4);
    g.lineTo(W, H); g.lineTo(0, H); g.fill();
    g.fillStyle = '#0a0b0e'; g.fillRect(0, horizon, W, H - horizon);
  }, { wrap: false });
  // apartment blocks with balconies
  const blocks = tex(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    let x = -30;
    while (x < W + 30) {
      const w = 90 + r() * 120, floors = 4 + ((r() * 5) | 0), fh = 26, h = floors * fh + 12;
      const tone = 40 + r() * 30;
      g.fillStyle = `rgb(${tone + 10},${tone + 4},${tone - 4})`; g.fillRect(x, horizon - h, w, h);
      for (let f = 0; f < floors; f++) {
        const fy = horizon - 12 - (f + 1) * fh;
        g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, fy + fh - 4, w, 4);
        g.fillStyle = `rgb(${tone + 24},${tone + 16},${tone + 6})`; g.fillRect(x, fy + fh - 7, w, 3);
        const cols = Math.floor((w - 10) / 24);
        for (let i = 0; i < cols; i++) {
          const lit = r() < .33;
          g.fillStyle = lit ? (r() < .82 ? `rgba(255,${190 + (r() * 40) | 0},120,${.5 + r() * .5})` : 'rgba(150,190,255,.75)') : 'rgba(10,12,18,.9)';
          g.fillRect(x + 8 + i * 24, fy + 5, 11, 14);
        }
      }
      x += w + 6 + r() * 20;
    }
  }, { wrap: false });
  // the street itself: sodium lamps and a wet road
  const lamps = [];
  const street = tex(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#121316'; g.fillRect(0, horizon - 4, W, H - horizon + 4);
    g.fillStyle = '#1c1d20'; g.fillRect(0, horizon - 4, W, 10);
    for (let x = 60; x < W; x += 170) {
      lamps.push(x / W);
      g.fillStyle = '#23262c'; g.fillRect(x - 2, horizon - 95, 4, 95);
      g.fillRect(x - 2, horizon - 95, 16, 4);
      const hx = x + 14, hy = horizon - 92;
      const halo = g.createRadialGradient(hx, hy, 2, hx, hy, 70);
      halo.addColorStop(0, 'rgba(255,170,70,.55)'); halo.addColorStop(.4, 'rgba(255,150,50,.18)'); halo.addColorStop(1, 'rgba(255,150,50,0)');
      g.fillStyle = halo; g.fillRect(hx - 70, hy - 70, 140, 140);
      g.fillStyle = '#ffd9a0'; g.beginPath(); g.arc(hx, hy, 4, 0, Math.PI * 2); g.fill();
      const refl = g.createLinearGradient(0, horizon, 0, horizon + 120);
      refl.addColorStop(0, 'rgba(255,160,70,.5)'); refl.addColorStop(1, 'rgba(255,160,70,0)');
      g.fillStyle = refl; g.fillRect(hx - 6, horizon, 12, 120);
    }
  }, { wrap: false });
  const rain = tex(256, 512, (g) => {
    g.clearRect(0, 0, 256, 512);
    for (let i = 0; i < 260; i++) {
      const x = r() * 256, y = r() * 512, len = 14 + r() * 40;
      g.strokeStyle = `rgba(200,210,230,${.15 + r() * .35})`; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - 2, y + len); g.stroke();
    }
  }, { repeat: [3, 2] });
  const drops = tex(512, 512, (g) => {
    g.clearRect(0, 0, 512, 512);
    for (let i = 0; i < 260; i++) {
      const x = r() * 512, y = r() * 512, rad = 1.5 + r() * r() * 6;
      const grd = g.createRadialGradient(x - rad * .3, y - rad * .3, 0, x, y, rad);
      grd.addColorStop(0, 'rgba(255,255,255,.55)'); grd.addColorStop(.6, 'rgba(255,255,255,.12)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd; g.beginPath(); g.ellipse(x, y, rad, rad * (1 + r() * 1.6), 0, 0, Math.PI * 2); g.fill();
      if (r() < .25) { g.strokeStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 1, y + 10 + r() * 40); g.stroke(); }
    }
  }, { wrap: false });
  return { sky, blocks, street, rain, drops, lamps, horizonV: 1 - horizon / H };
}

function makeDot() {
  const c = d.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(.4, 'rgba(255,255,255,.5)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const GrainShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, amount: { value: 0.045 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; uniform float amount; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float g = hash(vUv * vec2(1920.0, 1080.0) + fract(time) * 100.0) - 0.5;
      c.rgb += g * amount * (0.4 + 0.6 * (1.0 - c.g));
      vec2 q = vUv - 0.5; float v = 1.0 - dot(q, q) * 0.95;
      c.rgb *= clamp(v, 0.0, 1.0);
      gl_FragColor = c;
    }`,
};

// ---------- sound, all synthesized: rain, PC fan, CRT whine, key clicks, channel change ----------
function makeSound() {
  let ctx = null, master = null, clickBuf = null, amb = null, on = false, dripTimer = 0;
  function ensure() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    const n = Math.floor(ctx.sampleRate * 0.12), b = ctx.createBuffer(1, n, ctx.sampleRate), ch = b.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = Math.random() * 2 - 1;
    clickBuf = b;
  }
  function noiseLoop(seconds, brown) {
    const n = ctx.sampleRate * seconds, b = ctx.createBuffer(1, n, ctx.sampleRate), ch = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; ch[i] = last * 3.5; } else ch[i] = w; }
    const src = ctx.createBufferSource(); src.buffer = b; src.loop = true; src.start(); return src;
  }
  function ambient() {
    if (amb) return;
    // rain on the window: bright noise, gently swelling
    const rain = noiseLoop(3, false);
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1400;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 7000;
    const rg = ctx.createGain(); rg.gain.value = 0.045;
    rain.connect(hp).connect(lp).connect(rg).connect(master);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05;
    const lg = ctx.createGain(); lg.gain.value = 0.015; lfo.connect(lg).connect(rg.gain); lfo.start();
    // the PC's fan and the CRT's whine
    const fan = noiseLoop(2, true);
    const flp = ctx.createBiquadFilter(); flp.type = 'lowpass'; flp.frequency.value = 220; flp.Q.value = 0.5;
    const fg = ctx.createGain(); fg.gain.value = 0.11; fan.connect(flp).connect(fg).connect(master);
    const whine = ctx.createOscillator(); whine.frequency.value = 15600; const wg = ctx.createGain(); wg.gain.value = 0.0035; whine.connect(wg).connect(master); whine.start();
    const hum = ctx.createOscillator(); hum.frequency.value = 50; const hg = ctx.createGain(); hg.gain.value = 0.008; hum.connect(hg).connect(master); hum.start();
    amb = { rain, lfo, fan, whine, hum };
    const drip = () => {
      if (!ctx || !on) return;
      const t = ctx.currentTime;
      burst('bandpass', 2500 + Math.random() * 3500, 3, 0.05 + Math.random() * 0.06, 0.05, t);
      dripTimer = setTimeout(drip, 120 + Math.random() * 700);
    };
    dripTimer = setTimeout(drip, 400);
  }
  function burst(filterType, freq, q, gain, decay, t) {
    const src = ctx.createBufferSource(); src.buffer = clickBuf;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
    src.connect(f).connect(g).connect(master); src.start(t); src.stop(t + decay + 0.02);
  }
  function tone(type, f0, f1, gain, attack, decay, t) {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + attack + decay * 0.5);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    o.connect(g).connect(master); o.start(t); o.stop(t + attack + decay + 0.02);
  }
  return {
    get on() { return on; },
    set(v) {
      ensure(); on = v;
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      if (v) { ctx.resume(); ambient(); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(0.7, t + 0.9); tone('sine', 520, 520, 0.05, 0.01, 0.12, t + 0.05); }
      else { master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(0, t + 0.4); }
    },
    key() {
      if (!on || !ctx) return;
      const t = ctx.currentTime;
      burst('bandpass', 1100 + Math.random() * 1400, 0.9, 0.4 + Math.random() * 0.2, 0.055, t);
      tone('sine', 130 + Math.random() * 40, 80, 0.1, 0.003, 0.04, t);
    },
    channel() {
      if (!on || !ctx) return;
      const t = ctx.currentTime;
      burst('highpass', 900, 0.7, 0.3, 0.16, t);
      burst('bandpass', 2400, 0.4, 0.25, 0.09, t + 0.03);
      tone('square', 880, 1320, 0.035, 0.05, 0.18, t + 0.06);
    },
    game(kind) {
      if (!on || !ctx) return;
      const t = ctx.currentTime;
      if (kind === 'move') tone('square', 330, 330, 0.03, 0.004, 0.05, t);
      else if (kind === 'packet') { tone('square', 880, 1320, 0.04, 0.004, 0.08, t); }
      else if (kind === 'done') [523, 659, 784, 1046].forEach((f, i) => tone('square', f, f, 0.04, 0.005, 0.12, t + i * 0.09));
      else if (kind === 'dial') {
        // touch-tone digits, then the handshake
        [[697, 1209], [770, 1336], [852, 1477], [697, 1336]].forEach(([a, b], i) => { tone('sine', a, a, 0.05, 0.005, 0.08, t + i * 0.11); tone('sine', b, b, 0.05, 0.005, 0.08, t + i * 0.11); });
        tone('sine', 2100, 2100, 0.025, 0.02, 0.3, t + 0.5); burst('bandpass', 1800, 0.8, 0.2, 0.35, t + 0.85);
      } else if (kind === 'crash') {
        burst('highpass', 1200, 0.5, 0.45, 0.4, t); tone('sawtooth', 1400, 180, 0.05, 0.01, 0.5, t);
      }
    },
    click() {
      if (!on || !ctx) return;
      const t = ctx.currentTime;
      burst('bandpass', 3200, 1.2, 0.35, 0.03, t); burst('bandpass', 1800, 1.0, 0.2, 0.04, t + 0.045);
    },
    thunder(delay) {
      if (!on || !ctx) return;
      // a low brown-noise roll that swells and dies, the further the storm the later and softer
      const t = ctx.currentTime + delay, len = 3.5 + Math.random() * 2;
      const n = Math.floor(ctx.sampleRate * len), b = ctx.createBuffer(1, n, ctx.sampleRate), ch = b.getChannelData(0);
      let last = 0;
      for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; ch[i] = last * 6; }
      const src = ctx.createBufferSource(); src.buffer = b;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160 + 200 / (1 + delay);
      const g = ctx.createGain(), peak = 0.9 / (1 + delay * 0.5);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.25 + Math.random() * 0.4);
      g.gain.exponentialRampToValueAtTime(peak * 0.4, t + len * 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      src.connect(lp).connect(g).connect(master); src.start(t); src.stop(t + len + 0.05);
    },
    pause() { if (ctx && on) ctx.suspend(); },
    resume() { if (ctx && on) ctx.resume(); },
    dispose() { clearTimeout(dripTimer); if (ctx) { try { ctx.close(); } catch (e) {} } ctx = null; amb = null; on = false; },
  };
}


// ---------- the baked room ----------
const ASSETS = new URL('./assets/', import.meta.url);
const lin = (hex) => new THREE.Color(hex);  // THREE.Color takes sRGB hex and stores linear
const TINT = { lamp: lin(0xffb46b), win: lin(0xd99a6a), crt: lin(0xcfe3ff) };

const BakedShader = {
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D albedo; uniform sampler2D light;
    uniform vec3 lampC; uniform vec3 winC; uniform vec3 crtC; uniform vec3 amb;
    varying vec2 vUv;
    vec3 dec(vec3 c){ vec3 x = c * c; return x / max(vec3(1.0) - x, vec3(1e-3)); }
    void main(){
      vec3 a = texture2D(albedo, vUv).rgb;
      vec3 L = dec(texture2D(light, vUv).rgb);
      gl_FragColor = vec4(a * (lampC * L.r + winC * L.g + crtC * L.b + amb), 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

function pickSize() {
  const small = Math.min(screen.width, screen.height) < 700 || (navigator.deviceMemory && navigator.deviceMemory <= 4);
  return small ? 1024 : 2048;
}

async function loadRoom(renderer) {
  const size = pickSize();
  const tl = new THREE.TextureLoader();
  const texP = (name, srgb) => tl.loadAsync(new URL(name, ASSETS).href).then((t) => {
    t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  });
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [gltf, ...tx] = await Promise.all([
    loader.loadAsync(new URL('room.glb', ASSETS).href),
    texP(`shell_albedo_${size}.webp`, true), texP(`shell_light_${size}.webp`, false),
    texP(`desk_albedo_${size}.webp`, true), texP(`desk_light_${size}.webp`, false),
    tl.loadAsync(new URL('../photo.jpg', ASSETS).href).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; return t; }),
  ]);
  const uniforms = {
    lampC: { value: new THREE.Color() }, winC: { value: new THREE.Color() }, crtC: { value: new THREE.Color() },
    amb: { value: new THREE.Color(0.004, 0.0045, 0.006) },
  };
  const baked = (albedo, light) => new THREE.ShaderMaterial({
    ...BakedShader,
    uniforms: { albedo: { value: albedo }, light: { value: light }, ...uniforms },
  });
  const mats = { shell: baked(tx[0], tx[1]), desk: baked(tx[2], tx[3]) };
  const parts = {};
  gltf.scene.traverse((o) => { if (o.isMesh || o.isObject3D) parts[o.name] = parts[o.name] || o; });
  for (const k of ['shell', 'desk']) {
    parts[k].traverse((o) => { if (o.isMesh) o.material = mats[k]; });
  }
  return { root: gltf.scene, parts, uniforms, photo: tx[4] };
}

// ---------- runtime ----------
let R = null;

export function start(room, hooks = {}) {
  if (R) return;
  const canvas = room.querySelector('#gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1.75;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x06070a);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.25;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 40);
  const sound = makeSound();
  const screen = makeScreen(() => sound.key());
  const game = makeArcade({ sound });
  screen.tex.flipY = false;

  // ---- out of the window: sky, blocks, street, two sheets of rain, cars ----
  const outside = makeStreet();
  const flat = (geo, m, x, y, z) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); scene.add(mesh); return mesh; };
  const skyMat = new THREE.MeshBasicMaterial({ map: outside.sky });
  flat(new THREE.PlaneGeometry(9, 4.5), skyMat, 0.35, 1.5, -6.0);
  flat(new THREE.PlaneGeometry(7, 3.5), new THREE.MeshBasicMaterial({ map: outside.blocks, transparent: true }), 0.35, 1.45, -4.6);
  flat(new THREE.PlaneGeometry(5.2, 2.6), new THREE.MeshBasicMaterial({ map: outside.street, transparent: true }), 0.35, 1.4, -3.4);
  const rainMat = new THREE.MeshBasicMaterial({ map: outside.rain, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false });
  flat(new THREE.PlaneGeometry(3.2, 2.2), rainMat, 0.35, 1.5, -2.5);
  const rainMat2 = new THREE.MeshBasicMaterial({ map: outside.rain.clone(), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
  rainMat2.map.repeat.set(5, 3); rainMat2.map.needsUpdate = true;
  flat(new THREE.PlaneGeometry(4.5, 3), rainMat2, 0.35, 1.5, -3.9);
  // drops on the glass, just inside the sashes
  flat(new THREE.PlaneGeometry(1.46, 1.0), new THREE.MeshBasicMaterial({ map: outside.drops, transparent: true, opacity: 0.35, depthWrite: false }), 0.35, 1.55, -1.715);
  const dot = makeDot();
  const sprite = (color, size, x, y, z) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, color, transparent: true, opacity: .9, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.scale.set(size, size, 1); sp.position.set(x, y, z); scene.add(sp); return sp;
  };
  const roadY = 1.4 - 1.3 + outside.horizonV * 2.6 - 0.012;
  const cars = [];
  for (let i = 0; i < 6; i++) {
    const dir = i % 2 ? 1 : -1, sp = sprite(dir > 0 ? 0xff4a30 : 0xfff0c0, 0.016, -2.2 + Math.random() * 5, roadY + (dir > 0 ? 0 : 0.01), -3.36);
    sp.userData.v = dir * (0.1 + Math.random() * 0.08); cars.push(sp);
  }

  // ---- dust in the lamp light ----
  const N = reduced ? 0 : 160, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) { pos[i * 3] = 0.1 + Math.random() * 0.7; pos[i * 3 + 1] = 0.78 + Math.random() * 0.42; pos[i * 3 + 2] = -0.7 + Math.random() * 0.6; }
  const dustGeo = new THREE.BufferGeometry(); dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dustMat = new THREE.PointsMaterial({ color: 0xffd9a8, map: dot, size: 0.01, transparent: true, opacity: .22, blending: THREE.AdditiveBlending, depthWrite: false });
  scene.add(new THREE.Points(dustGeo, dustMat));

  // ---- live bits of the model: the tube, its glass, the bulb, the LEDs ----
  let baked = null, screenMat = null, bulbMat = null, photoMat = null;
  const leds = {};
  function attach(r) {
    baked = r; scene.add(r.root);
    const p = r.parts;
    screenMat = new THREE.MeshBasicMaterial({ map: screen.tex, color: 0x000000 });
    p.crt_screen.material = screenMat;
    const glass = new THREE.Mesh(p.crt_screen.geometry, new THREE.MeshPhysicalMaterial({
      color: 0x000000, transparent: true, opacity: 0.12, roughness: 0.18, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.3,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    glass.renderOrder = 2; p.crt_screen.add(glass);
    bulbMat = new THREE.MeshBasicMaterial({ color: 0xffd2a0 });
    p.lamp_bulb.material = bulbMat;
    for (const k of ['led_power', 'led_hdd', 'led_mon']) { leds[k] = new THREE.MeshBasicMaterial({ color: 0x000000 }); p[k].material = leds[k]; }
    // the portrait stays sharp: its own photo, lit by the same lamp and screen as the desk around it
    if (p.photo) {
      photoMat = new THREE.MeshBasicMaterial({ map: r.photo });
      p.photo.material = photoMat;
    }
  }

  // ---- post ----
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.35, 0.6, 1.2));
  composer.addPass(new OutputPass());
  const grain = new ShaderPass(GrainShader);
  if (!reduced) composer.addPass(grain);
  // ---- camera: orbit around the desk, with guided flights for the views ----
  const VIEWS = {
    desk: { pos: new THREE.Vector3(0.55, 1.3, 1.35), look: new THREE.Vector3(0, 0.95, -0.5) },
    zoom: { pos: new THREE.Vector3(0.06, 1.02, 0.42), look: new THREE.Vector3(0.03, 1.0, -0.37) },
  };
  camera.position.copy(VIEWS.desk.pos);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.06; controls.enablePan = false;
  controls.minDistance = 0.45; controls.maxDistance = 3.0;
  controls.minPolarAngle = 0.8; controls.maxPolarAngle = 1.62;
  controls.minAzimuthAngle = -0.9; controls.maxAzimuthAngle = 0.9;
  controls.rotateSpeed = 0.6; controls.zoomSpeed = 0.7;
  controls.target.copy(VIEWS.desk.look);
  let fly = null, view = 'desk';
  function flyTo(p, look) {
    fly = { p0: camera.position.clone(), p1: p.clone(), t0: controls.target.clone(), t1: look.clone(), s: 0 };
    controls.enabled = false;
  }
  function goTo(name) {
    if (name === 'game') {
      // close enough that the tube fills the view, far enough that its whole width fits on a phone
      view = 'zoom';
      const fit = 0.37 / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(camera.aspect, 1.4));
      const dist = Math.max(0.42, fit);
      return flyTo(new THREE.Vector3(0.03, 1.005, -0.37 + dist), new THREE.Vector3(0.03, 1.003, -0.37));
    }
    view = name;
    const v = VIEWS[name], wide = window.innerWidth > 720;
    const sx = (!panel.hidden && name === 'zoom' && wide) ? 0.26 : 0, sy = (!panel.hidden && name === 'zoom' && !wide) ? -0.14 : 0;
    flyTo(v.pos.clone().add(new THREE.Vector3(sx, 0, 0)), v.look.clone().add(new THREE.Vector3(sx, sy, 0)));
  }

  // ---- HUD ----
  const panel = room.querySelector('#panel');
  const pBody = room.querySelector('#p-body');
  const pCh = room.querySelector('#p-ch');
  const pTitle = room.querySelector('#p-title');
  const navLinks = [...room.querySelectorAll('.menu a')];
  const zoomBtn = room.querySelector('#zoom');
  const soundBtn = room.querySelector('#sound');
  const fullBtn = room.querySelector('#full');
  function setSound(v) {
    try { sound.set(v); } catch (e) { return; }
    soundBtn.setAttribute('aria-pressed', v ? 'true' : 'false');
    soundBtn.textContent = v ? 'Sound on' : 'Sound off';
    try { localStorage.setItem('site.sound', v ? '1' : '0'); } catch (e) {}
  }
  function toggleFull() {
    if (d.fullscreenElement) { d.exitFullscreen && d.exitFullscreen().catch(() => {}); return; }
    const p = room.requestFullscreen && room.requestFullscreen();
    if (p && p.catch) p.catch(() => {});
  }
  function open(id) {
    if (screen.playing) quit();
    const c = CHANNELS.find(x => x.id === id);
    if (!c) return close();
    const src = d.getElementById(id);
    pBody.replaceChildren();
    if (src) {
      const clone = src.cloneNode(true); clone.removeAttribute('id');
      const h = clone.querySelector('h1,h2'); if (h) h.remove();
      pBody.append(...clone.childNodes);
    }
    pCh.textContent = 'CH ' + c.ch; pTitle.textContent = c.title;
    panel.hidden = false;
    navLinks.forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === '#' + id));
    screen.osd('CH ' + c.ch + '  ' + c.title.toUpperCase());
    sound.channel();
    goTo('zoom'); zoomBtn.textContent = 'Back to the desk';
    panel.focus({ preventScroll: true });
  }
  function close() {
    panel.hidden = true;
    navLinks.forEach(a => a.removeAttribute('aria-current'));
    if (screen.playing) return;
    goTo('desk'); zoomBtn.textContent = 'Zoom';
  }
  // ---- the game on the CRT ----
  const playBtn = room.querySelector('#play');
  function play() {
    if (screen.playing) return;
    if (location.hash && location.hash !== '#') { history.replaceState(null, '', location.pathname + location.search); close(); }
    game.reset(); screen.play(game);
    sound.channel();
    goTo('game'); zoomBtn.textContent = 'Back to the desk';
    if (playBtn) playBtn.textContent = 'Quit game';
    controls.enableRotate = false; controls.enableZoom = false;
    room.classList.add('gaming');
  }
  function quit() {
    if (!screen.playing) return;
    screen.quit();
    if (playBtn) playBtn.textContent = 'Play';
    controls.enableRotate = true; controls.enableZoom = true;
    room.classList.remove('gaming');
    goTo('desk'); zoomBtn.textContent = 'Zoom';
  }
  function route() {
    const h = location.hash.replace('#', '');
    if (CHANNELS.some(c => c.id === h)) open(h); else close();
  }
  function leave() { if (location.hash && location.hash !== '#') location.hash = ''; else close(); }
  function toggleZoom() {
    if (screen.playing) return quit();
    if (!panel.hidden) return leave();
    goTo(view === 'zoom' ? 'desk' : 'zoom');
    zoomBtn.textContent = view === 'zoom' ? 'Back to the desk' : 'Zoom';
  }

  const L = [];
  const on = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); L.push(() => el.removeEventListener(ev, fn, o)); };
  on(window, 'hashchange', route);
  on(room.querySelector('#p-close'), 'click', leave);
  on(room.querySelector('#home-link'), 'click', (e) => { e.preventDefault(); leave(); });
  on(zoomBtn, 'click', toggleZoom);
  on(soundBtn, 'click', () => setSound(!sound.on));
  on(fullBtn, 'click', toggleFull);
  const lampBtn = room.querySelector('#lamp');
  if (lampBtn) on(lampBtn, 'click', toggleLamp);
  on(room.querySelector('#lofi'), 'click', () => { stop(); hooks.onLofi && hooks.onLofi(); });
  let down = null;
  on(canvas, 'pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function onScreen(e) {
    if (!baked) return false;
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObject(baked.parts.crt_screen, false).length > 0;
  }
  on(canvas, 'click', (e) => {
    const tap = down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6; down = null;
    if (!tap) return;
    if (screen.playing) { if (!game.wantsHold) { const r = canvas.getBoundingClientRect(); game.tap((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height); } return; }
    if (onScreen(e)) play(); else toggleZoom();
  });
  if (playBtn) on(playBtn, 'click', () => (screen.playing ? quit() : play()));
  // in a game: hold (BAJADA steering), swipes (MUDANZA, DIALUP); the camera stays put
  const frac = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  let holding = false;
  on(canvas, 'pointerdown', (e) => { if (screen.playing && game.wantsHold) { holding = true; const [x, y] = frac(e); game.hold(x, y, true); } });
  on(canvas, 'pointermove', (e) => { if (holding && screen.playing) { const [x, y] = frac(e); game.hold(x, y, true); } });
  on(window, 'pointerup', (e) => {
    if (holding) { holding = false; game.hold(0, 0, false); return; }
    if (!screen.playing || !down || e.target !== canvas) return;
    const dx = e.clientX - down[0], dy = e.clientY - down[1];
    if (Math.hypot(dx, dy) > 36) game.swipe(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
  });
  on(window, 'keyup', (e) => { if (screen.playing && game.keyup(e.key)) e.preventDefault(); });
  let wantSound = false; try { wantSound = localStorage.getItem('site.sound') === '1'; } catch (e) {}
  if (wantSound) { const arm = () => { if (!sound.on) setSound(true); }; on(window, 'pointerdown', arm, { once: true }); on(window, 'keydown', arm, { once: true }); }
  on(window, 'keydown', (e) => {
    if (e.target && e.target.closest && e.target.closest('input,textarea,select')) return;
    if (screen.playing) {
      const k = e.key;
      if ((k === ' ' || k === 'Enter') && e.target && e.target.closest && e.target.closest('button')) return;
      if (k === 'Escape') { if (!game.back()) quit(); }
      else if (e.repeat && game.wantsHold) { /* held keys stay held */ }
      else if (game.key(k)) { /* handled by the game */ }
      else if (k === 'g' || k === 'G') quit();
      else if (k === 'm' || k === 'M') setSound(!sound.on);
      else return;
      e.preventDefault(); return;
    }
    if (e.key === 'g' || e.key === 'G') play();
    else if (e.key === 'Escape') leave();
    else if (e.key >= '1' && e.key <= '4') location.hash = '#' + CHANNELS[+e.key - 1].id;
    else if (e.key === 'z' || e.key === 'Z') toggleZoom();
    else if (e.key === 'm' || e.key === 'M') setSound(!sound.on);
    else if (e.key === 'f' || e.key === 'F') toggleFull();
    else if (e.key === 'l' || e.key === 'L') toggleLamp();
  });

  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
    const narrow = camera.aspect < 0.85;
    VIEWS.desk.pos.set(narrow ? 0.25 : 0.55, narrow ? 1.4 : 1.3, narrow ? 2.3 : 1.35);
  }
  on(window, 'resize', resize);
  resize();

  // ---- the lamp switch and the storm ----
  let lampWant = 1, lampAmt = 1;
  try { if (localStorage.getItem('site.lamp') === '0') lampWant = lampAmt = 0; } catch (e) {}
  function toggleLamp() {
    lampWant = lampWant ? 0 : 1;
    if (lampBtn) { lampBtn.setAttribute('aria-pressed', lampWant ? 'true' : 'false'); lampBtn.textContent = lampWant ? 'Lamp on' : 'Lamp off'; }
    try { localStorage.setItem('site.lamp', lampWant ? '1' : '0'); } catch (e) {}
    sound.click && sound.click();
  }
  if (lampBtn) { lampBtn.setAttribute('aria-pressed', lampWant ? 'true' : 'false'); lampBtn.textContent = lampWant ? 'Lamp on' : 'Lamp off'; }
  const calm = reduced || new URLSearchParams(location.search).get('storm') === '0';
  let nextStrike = 14 + Math.random() * 20, strike = null;
  function lightning(t) {
    if (calm) return 0;
    if (!strike && t > nextStrike) {
      // two or three quick flashes, then thunder a moment later
      const n = 2 + (Math.random() < 0.5 ? 1 : 0), f = [];
      let at = t;
      for (let i = 0; i < n; i++) { f.push([at, 0.05 + Math.random() * 0.09, 0.5 + Math.random() * 0.5]); at += 0.08 + Math.random() * 0.18; }
      strike = { f, end: at + 0.3 };
      sound.thunder && sound.thunder(0.6 + Math.random() * 1.6);
    }
    if (!strike) return 0;
    let v = 0;
    for (const [s0, len, k] of strike.f) if (t >= s0 && t < s0 + len) v = Math.max(v, k * (1 - (t - s0) / len));
    if (t > strike.end) { strike = null; nextStrike = t + 18 + Math.random() * 40; }
    return v;
  }

  // ---- loop ----
  const clock = new THREE.Clock();
  let raf = 0, announced = false, hidden = false, hddUntil = 0;
  const sky0 = new THREE.Color(1, 1, 1);
  function frame() {
    raf = requestAnimationFrame(frame);
    if (hidden || !baked) return;
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    const onAmt = Math.min(1, Math.max(0, (t - 0.5) / 1.4));
    const e = onAmt * onAmt * (3 - 2 * onAmt);
    const flick = reduced ? 1 : 0.96 + 0.04 * Math.random();
    lampAmt += (lampWant - lampAmt) * Math.min(1, dt * (lampWant ? 9 : 14));
    const bolt = lightning(t);
    const u = baked.uniforms;
    u.lampC.value.copy(TINT.lamp).multiplyScalar(lampAmt);
    u.winC.value.copy(TINT.win).lerp(new THREE.Color(0.7, 0.82, 1.0), bolt).multiplyScalar(1 + bolt * 3.5);
    // the CRT's light follows the picture: a little brighter while text scrolls
    u.crtC.value.copy(TINT.crt).multiplyScalar(e * flick);
    skyMat.color.copy(sky0).multiplyScalar(1 + bolt * 4);
    screenMat.color.setScalar(1.15 * e * flick);
    bulbMat.color.setRGB(1, 0.82, 0.62).multiplyScalar(0.05 + 9 * lampAmt);
    if (photoMat) photoMat.color.setRGB(1, 0.72, 0.5).multiplyScalar(0.06 + 0.3 * lampAmt).add(TINT.crt.clone().multiplyScalar(0.05 * e)).addScalar(0.01 * bolt);
    dustMat.opacity = 0.22 * lampAmt;
    leds.led_mon.color.setRGB(0.24, 1, 0.42).multiplyScalar(2.5 * e);
    leds.led_power.color.setRGB(0.24, 1, 0.42).multiplyScalar(2.5);
    if (!reduced && Math.random() < 0.02) hddUntil = t + 0.05 + Math.random() * 0.12;
    leds.led_hdd.color.setRGB(1, 0.55, 0.1).multiplyScalar(t < hddUntil ? 3 : 0);
    screen.tick(t, dt);
    // a 3D game draws its world into its own texture, with the screen canvas laid over it
    const v3 = screen.playing ? game.view3d : null;
    if (v3 && v3.ready) { v3.render(renderer, screen.tex, dt, t); if (screenMat.map !== v3.texture) screenMat.map = v3.texture; }
    else if (screenMat.map !== screen.tex) screenMat.map = screen.tex;
    grain.uniforms.time.value = t;

    if (fly) {
      fly.s = Math.min(1, fly.s + dt / (reduced ? 0.01 : 1.3));
      const k = fly.s * fly.s * (3 - 2 * fly.s);
      camera.position.lerpVectors(fly.p0, fly.p1, k);
      controls.target.lerpVectors(fly.t0, fly.t1, k);
      if (fly.s >= 1) { fly = null; controls.enabled = true; }
    }
    controls.update();

    if (!reduced) {
      rainMat.map.offset.y -= dt * 0.9; rainMat2.map.offset.y -= dt * 0.55;
      for (const c of cars) { c.position.x += c.userData.v * dt; if (c.position.x > 2.95) c.position.x = -2.25; if (c.position.x < -2.25) c.position.x = 2.95; }
      const a = dustGeo.attributes.position, arr = a.array;
      for (let i = 0; i < N; i++) {
        arr[i * 3 + 1] -= dt * 0.01;
        arr[i * 3] += Math.sin(t * 0.5 + i) * dt * 0.004;
        if (arr[i * 3 + 1] < 0.78) arr[i * 3 + 1] = 1.2;
      }
      a.needsUpdate = true;
    }
    composer.render();
    if (!announced) { announced = true; hooks.onReady && hooks.onReady(); }
  }
  on(d, 'visibilitychange', () => { hidden = d.hidden; if (hidden) sound.pause(); else { sound.resume(); clock.getDelta(); } });

  function stop() {
    if (!R) return;
    cancelAnimationFrame(raf);
    sound.dispose();
    controls.dispose();
    L.forEach(f => f());
    const seen = new Set();
    scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
      for (const m of mats) {
        if (seen.has(m)) continue; seen.add(m);
        for (const k of ['map', 'emissiveMap']) if (m[k]) m[k].dispose();
        if (m.uniforms) for (const k of ['albedo', 'light']) if (m.uniforms[k] && m.uniforms[k].value) m.uniforms[k].value.dispose();
        m.dispose();
      }
    });
    composer.dispose(); target.dispose();
    if (scene.environment) scene.environment.dispose();
    renderer.dispose();
    R = null;
  }
  R = { stop };

  const fontsReady = Promise.all([d.fonts.load('39px VT323')]).catch(() => {});
  const roomReady = loadRoom(renderer);
  roomReady.catch((err) => { console.error('room failed to load', err); if (R) { stop(); hooks.onError && hooks.onError(err); } });
  Promise.all([roomReady, Promise.race([fontsReady, new Promise(r => setTimeout(r, 2500))])]).then(([r]) => {
    if (!R) return;
    attach(r);
    route();
    clock.start();
    frame();
  }, () => {});
}

export function stop() { if (R) R.stop(); }
