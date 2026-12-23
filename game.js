// DIALUP.EXE: a small original game for the room's CRT.
// It's 2001 and the 56k modem is pulling a file down three phone lines.
// Hop between lines to dodge whatever is blocking them (a busy signal,
// no carrier, your mum picking up the phone) and grab stray packets to speed
// the download up. Finish one file and the next, bigger one starts.
// Drawn into the CRT's 1024x768 canvas; no dependencies.

const W = 1024, H = 768;
const LANES = [330, 455, 580];
const PX = 170;                      // the signal's x
const FILES = [['song.mp3', 3.4], ['trailer.avi', 8], ['demo_setup.exe', 20], ['distro.iso', 650]];
const BLOCKS = ['BUSY', 'NO CARRIER', 'MUM ON PHONE', 'LINE NOISE', '+++ATH0'];
const FG = '#e9e9e4', DIM = '#8d8d86', HOT = '#7dffa0', BAD = '#ff6a5a';

export function makeGame({ sound } = {}) {
  let st;
  let best = 0;
  try { best = +localStorage.getItem('site.dialup.best') || 0; } catch (e) {}

  function reset() {
    st = {
      mode: 'title', t: 0, lane: 1, y: LANES[1], speed: 340, dist: 0,
      file: 0, mb: 0, total: 0, rate: 0.045, obs: [], nextGap: 500, flash: 0, wave: [],
      banner: null, bannerT: 0, shake: 0,
    };
  }
  reset();

  function spawn() {
    // a column: one or two of the three lines blocked, maybe a packet on a free one
    const blocked = new Set();
    const n = Math.random() < Math.min(0.55, 0.15 + st.total * 0.01) ? 2 : 1;
    while (blocked.size < n) blocked.add((Math.random() * 3) | 0);
    for (const l of blocked) {
      const label = l === 1 && Math.random() < 0.18 ? 'MUM ON PHONE' : BLOCKS[(Math.random() * BLOCKS.length) | 0];
      const w = 40 + label.length * 19;
      st.obs.push({ kind: 'block', lane: l, x: W + 40, w, label });
    }
    const free = [0, 1, 2].filter(l => !blocked.has(l));
    if (Math.random() < 0.6) {
      const l = free[(Math.random() * free.length) | 0];
      st.obs.push({ kind: 'packet', lane: l, x: W + 60 + Math.random() * 120, w: 26 });
    }
    // columns come closer together as the line speeds up, never too close to react
    st.nextGap = Math.max(300, 620 - st.total * 6) + Math.random() * 260;
  }

  function move(d) {
    if (st.mode !== 'play') return;
    const l = Math.max(0, Math.min(2, st.lane + d));
    if (l !== st.lane) { st.lane = l; sound && sound.game && sound.game('move'); }
  }

  function start() { reset(); st.mode = 'play'; sound && sound.game && sound.game('dial'); }

  function lose(o) {
    st.mode = 'over'; st.t = 0; st.shake = 0.4; st.lost = o.label;
    const score = Math.round(st.total * 10) / 10;
    if (score > best) { best = score; st.record = true; try { localStorage.setItem('site.dialup.best', String(best)); } catch (e) {} }
    sound && sound.game && sound.game('crash');
  }

  function tick(dt) {
    st.t += dt;
    if (st.banner) { st.bannerT += dt; if (st.bannerT > 2.4) st.banner = null; }
    if (st.shake > 0) st.shake = Math.max(0, st.shake - dt);
    st.y += (LANES[st.lane] - st.y) * Math.min(1, dt * 18);
    if (st.mode !== 'play') return;
    st.speed = Math.min(820, 340 + st.total * 9 + st.t * 2);
    const dx = st.speed * dt;
    st.dist += dx;
    st.nextGap -= dx;
    if (st.nextGap <= 0) spawn();
    // the download: a trickle all the time, more for every packet
    const got = st.rate * dt * (st.speed / 340);
    addMb(got);
    for (const o of st.obs) o.x -= dx;
    st.obs = st.obs.filter(o => o.x + o.w > -20);
    for (const o of st.obs) {
      if (o.lane !== st.lane || o.hit) continue;
      if (o.kind === 'block' && o.x < PX + 14 && o.x + o.w > PX - 14) return lose(o);
      if (o.kind === 'packet' && Math.abs(o.x + o.w / 2 - PX) < 28) {
        o.hit = true; o.x = -999; addMb(0.18 + st.file * 0.12); st.flash = 0.25;
        sound && sound.game && sound.game('packet');
      }
    }
    st.flash = Math.max(0, st.flash - dt);
    st.wave.push(st.y); if (st.wave.length > 64) st.wave.shift();
  }

  function addMb(v) {
    const [, size] = FILES[Math.min(st.file, FILES.length - 1)];
    st.mb += v; st.total += v;
    if (st.mb >= size && st.file < FILES.length - 1) {
      st.banner = `${FILES[st.file][0]} complete`; st.bannerT = 0;
      st.file++; st.mb = 0; st.rate *= 1.6;
      sound && sound.game && sound.game('done');
    }
  }

  function text(g, s, x, y, size, color, align = 'left') {
    g.font = `${size}px VT323, "IBM Plex Mono", monospace`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y);
  }

  function draw(g) {
    g.save();
    if (st.shake > 0) g.translate((Math.random() - 0.5) * 24 * st.shake, (Math.random() - 0.5) * 24 * st.shake);
    g.textBaseline = 'top';
    const [name, size] = FILES[Math.min(st.file, FILES.length - 1)];
    // header: the file, a progress bar made of characters, the line speed
    text(g, 'C:\\GAMES\\DIALUP.EXE', 52, 46, 36, DIM);
    text(g, `BEST ${best.toFixed(1)} MB`, 972, 46, 36, DIM, 'right');
    const pct = Math.min(1, st.mb / size), cells = 30, full = Math.round(pct * cells);
    text(g, `${name}`, 52, 100, 48, FG);
    text(g, '[' + '#'.repeat(full) + '.'.repeat(cells - full) + ']', 52, 152, 40, st.flash > 0 ? HOT : FG);
    text(g, `${st.mb.toFixed(2)}/${size} MB`, 972, 152, 40, FG, 'right');
    const kbps = st.mode === 'play' ? (st.speed / 340 * 4.2 + (st.flash > 0 ? 3 : 0)).toFixed(1) : '0.0';
    text(g, `${kbps} KB/s   total ${st.total.toFixed(1)} MB`, 52, 200, 32, DIM);
    // the three phone lines
    g.strokeStyle = 'rgba(233,233,228,.18)'; g.lineWidth = 2; g.setLineDash([10, 14]);
    g.lineDashOffset = st.dist % 24;
    for (const y of LANES) { g.beginPath(); g.moveTo(40, y); g.lineTo(W - 40, y); g.stroke(); }
    g.setLineDash([]);
    LANES.forEach((y, i) => text(g, `L${i + 1}`, 52, y - 46, 26, DIM));
    // what's on the lines
    for (const o of st.obs) {
      const y = LANES[o.lane];
      if (o.kind === 'block') {
        g.fillStyle = 'rgba(255,106,90,.12)'; g.fillRect(o.x, y - 34, o.w, 68);
        g.strokeStyle = BAD; g.lineWidth = 3; g.strokeRect(o.x, y - 34, o.w, 68);
        g.textBaseline = 'middle'; text(g, o.label, o.x + o.w / 2, y + 2, 34, BAD, 'center'); g.textBaseline = 'top';
      } else {
        g.fillStyle = HOT; g.fillRect(o.x, y - 13, 26, 26);
        g.fillStyle = '#050607'; g.fillRect(o.x + 7, y - 6, 12, 12);
      }
    }
    // the signal: a carrier wave trailing behind it
    g.strokeStyle = st.mode === 'over' ? BAD : HOT; g.lineWidth = 3; g.beginPath();
    const n = st.wave.length;
    for (let i = 0; i < n; i++) {
      const x = PX - (n - i) * 6, y = st.wave[i] + Math.sin((st.dist / 18) + i * 0.9) * 7 * (i / n);
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.lineTo(PX, st.y); g.stroke();
    g.fillStyle = st.mode === 'over' ? BAD : HOT;
    g.beginPath(); g.arc(PX, st.y, 13, 0, Math.PI * 2); g.fill();
    if (st.banner) {
      const a = Math.min(1, st.bannerT * 5) * Math.min(1, (2.4 - st.bannerT) * 3);
      g.globalAlpha = a; text(g, st.banner.toUpperCase(), W / 2, 650, 52, HOT, 'center'); g.globalAlpha = 1;
    }
    // title and game-over cards
    if (st.mode !== 'play') {
      g.fillStyle = 'rgba(5,6,7,.82)'; g.fillRect(90, 262, W - 180, 380);
      g.strokeStyle = FG; g.lineWidth = 3; g.strokeRect(100, 272, W - 200, 360);
      if (st.mode === 'title') {
        text(g, 'DIALUP.EXE', W / 2, 300, 96, FG, 'center');
        text(g, 'Download the file before the line drops.', W / 2, 400, 36, FG, 'center');
        text(g, 'UP / DOWN (or tap top / bottom) to switch line', W / 2, 452, 32, DIM, 'center');
        text(g, 'grab the green packets for speed', W / 2, 492, 32, DIM, 'center');
        if (Math.floor(st.t * 2) % 2 === 0) text(g, 'PRESS SPACE OR TAP TO DIAL', W / 2, 556, 40, HOT, 'center');
      } else {
        text(g, 'NO CARRIER', W / 2, 300, 96, BAD, 'center');
        text(g, `Cut off by ${st.lost.toLowerCase()} after ${st.total.toFixed(1)} MB`, W / 2, 404, 36, FG, 'center');
        text(g, st.record ? 'New best!' : `Best ${best.toFixed(1)} MB`, W / 2, 452, 36, st.record ? HOT : DIM, 'center');
        if (st.t > 0.8 && Math.floor(st.t * 2) % 2 === 0) text(g, 'SPACE OR TAP TO REDIAL  -  ESC TO QUIT', W / 2, 556, 36, HOT, 'center');
      }
    }
    g.restore();
    g.textAlign = 'left';
  }

  return {
    name: 'DIALUP.EXE',
    tick, draw, reset,
    key(k) {
      if (k === 'ArrowUp' || k === 'w' || k === 'W') move(-1);
      else if (k === 'ArrowDown' || k === 's' || k === 'S') move(1);
      else if (k === ' ' || k === 'Enter') this.action();
      else return false;
      return true;
    },
    swipe(dir) { if (dir === 'up') move(-1); else if (dir === 'down') move(1); },
    get mode() { return st.mode; },
    up() { move(-1); },
    down() { move(1); },
    // space / tap: dial from the title or redial after a drop
    action() { if (st.mode === 'title' || (st.mode === 'over' && st.t > 0.8)) start(); },
    tap(xFrac, yFrac) {
      if (st.mode !== 'play') return this.action();
      yFrac < 0.5 ? move(-1) : move(1);
    },
  };
}
