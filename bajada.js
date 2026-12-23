// BAJADA.EXE: an original downhill longboard race for the room's CRT.
// Dusk on a coast road in Asturias: the sea on your right, the lights of the
// town at the bottom. Race Pelayo down the hill. Tuck for speed, steer through
// the bends, slide to scrub speed (and score) before you run wide off the road.
// A classic pseudo-3D road drawn into the CRT's 1024x768 canvas; no dependencies.

const W = 1024, H = 768;
const SEG = 200, ROAD = 2000, CAM_H = 900, DRAW = 160, DEPTH = 1 / Math.tan((100 / 2) * Math.PI / 180);
const PLAYER_Z = CAM_H * DEPTH;
const MAX = SEG / (1 / 60) * 1.2;          // top speed, world units per second
const FG = '#e9e9e4', DIM = '#8d8d86', HOT = '#7dffa0', WARM = '#ffcf6b', BAD = '#ff6a5a';
function easeIn(a, b, p) { return a + (b - a) * p * p; }
function easeInOut(a, b, p) { return a + (b - a) * (-Math.cos(p * Math.PI) / 2 + 0.5); }

function buildCourse() {
  const segs = [];
  let y = 0;
  const add = (curve, dy) => {
    const n = segs.length, y1 = y; y += dy;
    segs.push({ i: n, curve, p1: { y: y1 }, p2: { y } });
  };
  // a stretch: ease into a curve and a grade, hold it, ease out (grade < 0 is downhill)
  const road = (enter, hold, leave, curve, grade) => {
    for (let i = 0; i < enter; i++) add(easeIn(0, curve, i / enter), grade * SEG * (i / enter));
    for (let i = 0; i < hold; i++) add(curve, grade * SEG);
    for (let i = 0; i < leave; i++) add(easeInOut(curve, 0, i / leave), grade * SEG * (1 - i / leave));
  };
  road(10, 30, 10, 0, -0.02);           // the start, a gentle roll
  road(20, 40, 20, 2, -0.08);
  road(20, 20, 20, -3, -0.1);
  road(30, 50, 30, 0, -0.12);           // the long straight
  road(20, 30, 20, 5, -0.09);           // the hairpin above the beach
  road(10, 20, 10, -2, -0.06);
  road(20, 30, 20, -5, -0.1);
  road(30, 40, 30, 0, -0.14);
  road(30, 80, 30, 0, -0.03);           // the flat by the cove: carry your speed
  road(20, 30, 20, 3, -0.08);
  road(15, 25, 15, -4, -0.11);
  road(10, 15, 10, 4, -0.1);            // the esses
  road(10, 15, 10, -4, -0.1);
  road(10, 15, 10, 4, -0.1);
  road(40, 60, 40, 0, -0.15);           // the drop to the bridge
  road(20, 40, 20, -2, -0.04);
  road(20, 25, 20, 6, -0.12);           // the last hairpin
  road(20, 40, 20, -3, -0.09);
  road(30, 50, 30, 1, -0.11);
  road(20, 30, 20, -5, -0.08);
  road(25, 60, 25, 1, -0.07);           // into town
  const finish = segs.length;
  road(20, 200, 20, 0, 0);              // run-out past the line
  return { segs, finish, length: segs.length * SEG };
}

export function makeBajada({ sound } = {}) {
  let best = 0;
  try { best = +localStorage.getItem('site.bajada.best') || 0; } catch (e) {}
  let course, st;
  const keys = { left: false, right: false, tuck: false, slide: false };

  course = buildCourse();
  function reset() {
    // oncoming cars in the uphill lane
    const cars = [];
    for (let i = 0; i < 9; i++) cars.push({ z: (300 + i * 160 + Math.random() * 80) * SEG, x: -0.5 + (Math.random() - 0.5) * 0.2, v: MAX * (0.25 + Math.random() * 0.15), passed: false });
    st = {
      mode: 'title', t: 0, pos: 0, x: 0, speed: 0, time: 0, points: 0, pop: null, popT: 0,
      rival: { z: SEG * 6, speed: 0, x: 0.35 }, cars, crash: 0, sky: 0, slideAmt: 0, lean: 0, won: null, record: false, mult: 1,
    };
  }
  reset();

  const seg = (z) => course.segs[Math.floor(z / SEG) % course.segs.length];
  function pop(text, sub) { st.pop = [text, sub || '']; st.popT = 0; }

  function update(dt) {
    st.t += dt;
    st.popT += dt;
    if (st.mode !== 'ride') return;
    st.time += dt;
    const ps = seg(st.pos + PLAYER_Z), pct = st.speed / MAX;
    const grade = -(ps.p2.y - ps.p1.y) / SEG;                 // >0 downhill
    if (st.crash > 0) {
      st.crash -= dt; st.speed *= Math.pow(0.05, dt);
      if (st.crash <= 0) { st.x = 0.45; st.grace = 1.5; }   // back on your feet, in your own lane
    } else {
      st.grace = Math.max(0, (st.grace || 0) - dt);
      // gravity down the grade, air drag (less in a tuck), sliding bleeds speed fast
      const drag = keys.tuck ? 1.4e-5 : 2.4e-5;
      let a = grade * 30000 - drag * st.speed * st.speed - 40;
      if (keys.slide) a -= 3800;
      st.speed = Math.max(0, Math.min(MAX, st.speed + a * dt));
      const steer = (keys.left ? -1 : 0) + (keys.right ? 1 : 0);
      st.lean += (steer - st.lean) * Math.min(1, dt * 8);
      st.x += steer * dt * 2.1 * (0.35 + pct * 0.9);
      // the bend pushes you wide; a slide holds the line
      st.x -= dt * pct * pct * ps.curve * (keys.slide ? 0.12 : 0.62);
      // the sea side has a guardrail; inland there's gravel, then the ditch
      if (st.x > 1.12) {
        st.x = 1.12;
        if (pct > 0.62) bail('Into the rail');
        else if (!st.railT || st.t - st.railT > 0.6) { st.railT = st.t; st.speed *= 0.75; st.x = 1.0; sound && sound.game && sound.game('bump'); }
      }
      if (st.x < -1) {
        st.speed *= Math.pow(0.55, dt);
        if (st.x < -1.45 && pct > 0.35) bail('Into the ditch');
      }
      st.x = Math.max(-1.7, st.x);
      st.slideAmt += ((keys.slide && pct > 0.15 ? 1 : 0) - st.slideAmt) * Math.min(1, dt * 10);
      if (keys.slide && pct > 0.3 && Math.abs(ps.curve) >= 2 && Math.abs(st.x) < 1) {
        st.points += dt * 160 * pct * st.mult; st.slideScore = (st.slideScore || 0) + dt;
      } else if (st.slideScore > 0.6) { pop('Slide', `+${Math.round(st.slideScore * 120 * st.mult)}`); sound && sound.game && sound.game('packet'); st.slideScore = 0; }
      else if (!keys.slide) st.slideScore = 0;
    }
    st.pos += st.speed * dt;
    st.sky += dt * ps.curve * pct * 0.02;
    // Pelayo: fast on the straights, careful in the bends
    {
      const r = st.rival, rs = seg(r.z);
      const rg = -(rs.p2.y - rs.p1.y) / SEG;
      const target = MAX * Math.min(0.88, 0.54 + rg * 3.2) * (1 - Math.min(0.35, Math.abs(rs.curve) * 0.06));
      r.speed += (target - r.speed) * Math.min(1, dt * 0.45);
      r.z += r.speed * dt;
      r.x += ((rs.curve > 0 ? -0.3 : rs.curve < 0 ? 0.3 : 0.35) - r.x) * dt;
      const ahead = r.z - (st.pos + PLAYER_Z);
      if (!st.past && ahead < -SEG) { st.past = true; pop('Past Pelayo', '+250'); st.points += 250; sound && sound.game && sound.game('done'); }
      if (st.past && ahead > SEG) { st.past = false; pop('Pelayo is back in front'); }
    }
    // the cars come up the hill
    const me = st.pos + PLAYER_Z;
    for (const c of st.cars) {
      c.z -= c.v * dt;
      const dz = c.z - me;
      if (Math.abs(dz) < SEG * 0.6 && st.crash <= 0 && !st.grace) {
        if (Math.abs(c.x - st.x) < 0.32) bail('Hit a car');
        else if (!c.passed && Math.abs(c.x - st.x) < 0.75 && st.speed > MAX * 0.4) { c.passed = true; st.points += 100; pop('Close pass', '+100'); }
      }
      if (dz < -SEG * 4) { c.z += SEG * (DRAW + 60 + Math.random() * 200); c.passed = false; }
    }
    // the line
    if (me >= course.finish * SEG && st.mode === 'ride') {
      st.mode = 'done'; st.t = 0;
      const beat = st.rival.z < me;
      st.won = beat;
      const score = Math.round(st.points + (beat ? 1000 : 0) + Math.max(0, 150 - st.time) * 20);
      st.final = score;
      if (score > best) { best = score; st.record = true; try { localStorage.setItem('site.bajada.best', String(best)); } catch (e) {} }
      sound && sound.game && sound.game(beat ? 'done' : 'crash');
    }
  }

  function bail(why) {
    st.crash = 1.4; st.slideScore = 0; pop(why, 'back on the board');
    sound && sound.game && sound.game('crash');
  }

  function text(g, s, x, y, size, color, align = 'left') {
    g.font = `${size}px VT323, "IBM Plex Mono", monospace`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'top'; g.fillText(s, x, y);
  }

  function hud(g) {
    const kmh = Math.round(st.speed / 400 * 3.6);   // 400 world units to the metre, as in bajada3d.js
    const left = Math.max(0, course.finish * SEG - st.pos - PLAYER_Z);
    g.fillStyle = 'rgba(5,6,7,.45)'; g.fillRect(0, 0, W, 96);
    text(g, `${kmh}`, 52, 24, 72, FG); text(g, 'km/h', 52 + String(kmh).length * 36 + 10, 54, 32, DIM);
    text(g, `${st.time.toFixed(1)}s`, W / 2, 30, 48, FG, 'center');
    const gap = (st.rival.z - (st.pos + PLAYER_Z)) / SEG;
    const gm = Math.round(Math.min(1999, Math.abs(gap)) * SEG / 400);  // a segment is half a metre
    text(g, gap > 0 ? `Pelayo ${gm} m ahead` : `Pelayo ${gm} m behind`, 972, 24, 34, gap > 0 ? BAD : HOT, 'right');
    text(g, `${Math.round(st.points)} pts   ${Math.round(left / 400)} m to go`, 972, 58, 30, DIM, 'right');
    if (st.pop && st.popT < 1.6) {
      g.globalAlpha = Math.min(1, (1.6 - st.popT) * 3);
      text(g, st.pop[0], W / 2, 170, 64, WARM, 'center'); text(g, st.pop[1], W / 2, 232, 36, FG, 'center');
      g.globalAlpha = 1;
    }
  }

  function card(g, lines) {
    g.fillStyle = 'rgba(5,6,7,.84)'; g.fillRect(110, 220, W - 220, 360);
    g.strokeStyle = FG; g.lineWidth = 3; g.strokeRect(120, 230, W - 240, 340);
    for (const [s, y, size, color] of lines) text(g, s, W / 2, y, size, color, 'center');
  }

  function draw(g) {
    // the world is 3D (bajada3d.js) and drawn under this; here only what sits on the glass
    if (!view || !view.ready) {
      g.fillStyle = '#050607'; g.fillRect(0, 0, W, H);
      text(g, failed ? 'BAJADA.EXE needs a newer graphics card' : 'Loading BAJADA.EXE ...', W / 2, 360, 44, failed ? BAD : FG, 'center');
      return;
    }
    if (st.mode === 'ride') hud(g);
    if (st.mode === 'title') {
      card(g, [
        ['BAJADA.EXE', 250, 92, FG],
        ['Race Pelayo down the coast road to town.', 348, 36, FG],
        ['LEFT/RIGHT steer   UP tuck   SPACE slide', 400, 32, DIM],
        ['slide through bends for points, mind the cars', 438, 30, DIM],
        ['phones: hold left / right to steer, middle to slide', 474, 28, DIM],
        [Math.floor(st.t * 2) % 2 ? '' : 'PRESS SPACE OR TAP TO DROP IN', 520, 38, HOT],
      ]);
    } else if (st.mode === 'done') {
      card(g, [
        [st.won ? 'YOU BEAT PELAYO' : 'PELAYO GOT THERE FIRST', 252, st.won ? 72 : 60, st.won ? HOT : BAD],
        [`${st.time.toFixed(1)} s   ${Math.round(st.points)} pts   score ${st.final}`, 340, 40, FG],
        [st.record ? 'New best!' : `Best ${best}`, 396, 36, st.record ? HOT : DIM],
        [st.t > 1 && Math.floor(st.t * 2) % 2 === 0 ? 'SPACE OR TAP TO RIDE AGAIN  -  ESC MENU' : '', 500, 34, HOT],
      ]);
    }
    g.textAlign = 'left';
  }

  // the 3D view loads on first use, so the room never pays for it unless someone plays
  let view = null, failed = false, loading = false;
  const api = { get course() { return course; }, get state() { return st; }, keys, SEG, MAX, PLAYER_Z };
  function view3d() {
    if (!view && !loading && !failed) {
      loading = true;
      import('./bajada3d.js').then((m) => { view = m.makeView(api); }).catch((e) => { console.error(e); failed = true; });
    }
    return view;
  }

  function start() { reset(); st.mode = 'ride'; st.speed = MAX * 0.12; sound && sound.game && sound.game('dial'); }
  const map = { ArrowLeft: 'left', a: 'left', A: 'left', ArrowRight: 'right', d: 'right', D: 'right', ArrowUp: 'tuck', w: 'tuck', W: 'tuck', ' ': 'slide', ArrowDown: 'slide', s: 'slide', S: 'slide' };

  return {
    name: 'BAJADA.EXE',
    tick: update, draw,
    reset() { reset(); for (const k in keys) keys[k] = false; },
    key(k) {
      if ((k === ' ' || k === 'Enter') && st.mode !== 'ride') { if (st.mode === 'title' || st.t > 1) start(); return true; }
      if (k === 'r' || k === 'R') { start(); return true; }
      if (map[k]) { keys[map[k]] = true; return true; }
      return false;
    },
    keyup(k) { if (map[k]) { keys[map[k]] = false; return true; } return false; },
    // touch: hold the left or right third to steer, the middle to slide; tucked otherwise
    hold(xf, down) {
      if (!down) { keys.left = keys.right = keys.slide = false; keys.tuck = false; return; }
      if (st.mode !== 'ride') { if (st.mode === 'title' || st.t > 1) start(); return; }
      keys.left = xf < 0.36; keys.right = xf > 0.64; keys.slide = !keys.left && !keys.right; keys.tuck = false;
    },
    tap() {},
    get wantsHold() { return true; },
    get state() { return st; },
    get transparent() { return !!(view && view.ready); },
    get view3d() { return view3d(); },
    get curveNow() { return seg(st.pos + PLAYER_Z).curve; },
  };
}
