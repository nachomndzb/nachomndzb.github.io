// MUDANZA.EXE: an original box-pushing puzzle for the room's CRT.
// Moving day, flat after flat: push every box onto a marked spot. You can
// push one box at a time and never pull. The flats follow the poster on the
// wall. Every level here was checked solvable with a breadth-first solver;
// the shortest solutions take 3 to 18 pushes.
// Drawn into the CRT's 1024x768 canvas; no dependencies.

const W = 1024;
const FG = '#e9e9e4', DIM = '#8d8d86', HOT = '#7dffa0', BOX = '#e0a75e';
// # wall  . spot  $ box  * box on spot  @ you  + you on a spot
const LEVELS = [
  ['OVIEDO', 'the bedroom', ['#######', '#.    #', '# $   #', '#  @$.#', '#     #', '#######']],
  ['MADRID', 'first flat', [' ######', ' #    ##', '## $.  #', '#  #$# #', '# .  @ #', '########']],
  ['MADRID', 'the attic', ['########', '#  .   #', '#  $## #', '# $  $ #', '##.@# .#', ' #  #  #', ' #######']],
  ['GENEVE', 'by the lake', ['#########', '#   #   #', '# $ . $ #', '#  ###  #', '#. @  . #', '## $  ###', ' #    #', ' ######']],
  ['ABU DHABI', 'the new flat', ['  ######', '###    #', '#  $## #', '# #  . #', '# . $# ##', '##$  .  #', ' #  @   #', ' ########']],
  ['ABU DHABI', 'the office', ['  #######', '###  .  #', '#  $#$# #', '# . @ $.#', '## #$## #', ' # .    #', ' ########']],
  ['WHEREVER NEXT', 'all the boxes', ['#########', '#...    #', '#   $ $ #', '## ##$# #', ' #  @   #', ' # $##  #', ' #     .#', ' ########']],
];
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export function makeMudanza({ sound } = {}) {
  let unlocked = 0;
  try { unlocked = Math.min(LEVELS.length - 1, +localStorage.getItem('site.mudanza.level') || 0); } catch (e) {}
  let lv, st;

  function load(i) {
    lv = Math.max(0, Math.min(LEVELS.length - 1, i));
    const rows = LEVELS[lv][2];
    const walls = new Set(), goals = new Set(), boxes = new Set();
    let px = 0, py = 0, w = 0;
    rows.forEach((r, y) => {
      w = Math.max(w, r.length);
      [...r].forEach((c, x) => {
        const k = x + ',' + y;
        if (c === '#') walls.add(k);
        if ('.*+'.includes(c)) goals.add(k);
        if ('$*'.includes(c)) boxes.add(k);
        if ('@+'.includes(c)) { px = x; py = y; }
      });
    });
    st = { walls, goals, boxes, px, py, w, h: rows.length, moves: 0, pushes: 0, undo: [], won: false, t: 0, face: 1 };
  }
  load(unlocked);

  const solved = () => [...st.boxes].every(b => st.goals.has(b));

  function step(dir) {
    if (st.won) return;
    const [dx, dy] = DIRS[dir];
    const nx = st.px + dx, ny = st.py + dy, nk = nx + ',' + ny;
    if (st.walls.has(nk)) { sound && sound.game && sound.game('bump'); return; }
    if (dx) st.face = dx;
    let pushed = false;
    if (st.boxes.has(nk)) {
      const bk = (nx + dx) + ',' + (ny + dy);
      if (st.walls.has(bk) || st.boxes.has(bk)) { sound && sound.game && sound.game('bump'); return; }
      st.undo.push([st.px, st.py, nk, bk, st.moves, st.pushes]);
      st.boxes.delete(nk); st.boxes.add(bk); pushed = true; st.pushes++;
    } else {
      st.undo.push([st.px, st.py, null, null, st.moves, st.pushes]);
    }
    st.px = nx; st.py = ny; st.moves++;
    if (st.undo.length > 2000) st.undo.shift();
    if (pushed && solved()) {
      st.won = true; st.t = 0;
      if (lv + 1 > unlocked && lv + 1 < LEVELS.length) { unlocked = lv + 1; try { localStorage.setItem('site.mudanza.level', String(unlocked)); } catch (e) {} }
      sound && sound.game && sound.game('done');
    } else {
      sound && sound.game && sound.game(pushed ? 'push' : 'step');
    }
  }

  function undo() {
    const u = st.undo.pop(); if (!u) return;
    const [px, py, from, to, moves, pushes] = u;
    if (from) { st.boxes.delete(to); st.boxes.add(from); }
    st.px = px; st.py = py; st.moves = moves; st.pushes = pushes; st.won = false;
    sound && sound.game && sound.game('move');
  }

  function text(g, s, x, y, size, color, align = 'left') {
    g.font = `${size}px VT323, "IBM Plex Mono", monospace`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y);
  }

  function draw(g) {
    g.textBaseline = 'top';
    const [city, room] = LEVELS[lv];
    text(g, 'C:\\GAMES\\MUDANZA.EXE', 52, 46, 36, DIM);
    text(g, `FLAT ${lv + 1}/${LEVELS.length}`, 972, 46, 36, DIM, 'right');
    text(g, `${city}`, 52, 96, 52, FG);
    text(g, room, 52 + city.length * 26 + 20, 112, 34, DIM);
    text(g, `moves ${st.moves}  pushes ${st.pushes}`, 972, 108, 36, FG, 'right');
    // the flat, as large as fits between the header and the help line
    const top = 170, bottom = 660, left = 60, right = W - 60;
    const cell = Math.floor(Math.min((right - left) / st.w, (bottom - top) / st.h, 72));
    const ox = Math.round((left + right - cell * st.w) / 2), oy = Math.round((top + bottom - cell * st.h) / 2);
    const at = (k) => { const [x, y] = k.split(',').map(Number); return [ox + x * cell, oy + y * cell]; };
    for (const k of st.walls) {
      const [x, y] = at(k);
      g.fillStyle = '#3b3b37'; g.fillRect(x, y, cell, cell);
      g.fillStyle = '#26261f'; // brick courses
      g.fillRect(x, y + cell / 2 - 1, cell, 2);
      g.fillRect(x + cell / 2 - 1, y, 2, cell / 2); g.fillRect(x + cell / 4, y + cell / 2, 2, cell / 2); g.fillRect(x + cell * 3 / 4, y + cell / 2, 2, cell / 2);
    }
    for (const k of st.goals) {
      const [x, y] = at(k), m = cell * 0.28;
      g.strokeStyle = HOT; g.lineWidth = 3; g.setLineDash([6, 6]);
      g.strokeRect(x + m, y + m, cell - 2 * m, cell - 2 * m); g.setLineDash([]);
    }
    for (const k of st.boxes) {
      const [x, y] = at(k), m = cell * 0.1, on = st.goals.has(k);
      g.fillStyle = on ? HOT : BOX; g.fillRect(x + m, y + m, cell - 2 * m, cell - 2 * m);
      g.fillStyle = 'rgba(0,0,0,.35)'; // packing tape and a fold
      g.fillRect(x + cell / 2 - cell * 0.07, y + m, cell * 0.14, cell - 2 * m);
      g.fillRect(x + m, y + cell * 0.32, cell - 2 * m, 2);
    }
    // you: a little mover with a cap
    {
      const x = ox + st.px * cell + cell / 2, y = oy + st.py * cell + cell / 2, s = cell / 64;
      const bob = st.won ? Math.abs(Math.sin(st.t * 10)) * 6 * s : 0;
      g.fillStyle = FG;
      g.beginPath(); g.arc(x, y - 14 * s - bob, 10 * s, 0, Math.PI * 2); g.fill();
      g.fillRect(x - 11 * s * st.face - (st.face < 0 ? 18 * s : 0), y - 24 * s - bob, 18 * s, 5 * s);
      g.fillRect(x - 10 * s, y - 3 * s - bob, 20 * s, 20 * s);
      g.fillRect(x - 10 * s, y + 17 * s - bob, 7 * s, 10 * s); g.fillRect(x + 3 * s, y + 17 * s - bob, 7 * s, 10 * s);
    }
    if (st.won) {
      g.fillStyle = 'rgba(5,6,7,.82)'; g.fillRect(150, 300, W - 300, 230);
      g.strokeStyle = HOT; g.lineWidth = 3; g.strokeRect(160, 310, W - 320, 210);
      text(g, 'ALL BOXES IN', W / 2, 330, 80, HOT, 'center');
      const last = lv === LEVELS.length - 1;
      text(g, last ? 'Every flat moved. Welcome home.' : `${st.moves} moves, ${st.pushes} pushes. Next: ${LEVELS[lv + 1][0]}`, W / 2, 412, 36, FG, 'center');
      if (Math.floor(st.t * 2) % 2 === 0) text(g, last ? 'SPACE TO START OVER' : 'SPACE OR TAP FOR THE NEXT FLAT', W / 2, 462, 36, HOT, 'center');
    }
    text(g, 'ARROWS/SWIPE move  U undo  R restart  N/P flat  ESC menu', W / 2, 676, 30, DIM, 'center');
    g.textAlign = 'left';
  }

  return {
    name: 'MUDANZA.EXE',
    tick(dt) { st.t += dt; },
    draw,
    reset() { load(unlocked); },
    key(k) {
      if (k === 'ArrowUp' || k === 'w' || k === 'W') step('up');
      else if (k === 'ArrowDown' || k === 's' || k === 'S') step('down');
      else if (k === 'ArrowLeft' || k === 'a' || k === 'A') step('left');
      else if (k === 'ArrowRight' || k === 'd' || k === 'D') step('right');
      else if (k === 'u' || k === 'U' || k === 'z' || k === 'Z' || k === 'Backspace') undo();
      else if (k === 'r' || k === 'R') load(lv);
      else if (k === 'n' || k === 'N') { if (lv < unlocked) load(lv + 1); }
      else if (k === 'p' || k === 'P') load(lv - 1);
      else if (k === ' ' || k === 'Enter') { if (st.won) load(lv === LEVELS.length - 1 ? 0 : lv + 1); }
      else return false;
      return true;
    },
    swipe(dir) { step(dir); },
    // a tap moves one square towards where you tapped (from the middle of the view)
    tap(xf, yf) {
      if (st.won) return this.key(' ');
      const dx = xf - 0.5, dy = yf - 0.5;
      if (Math.abs(dx) > Math.abs(dy)) step(dx > 0 ? 'right' : 'left'); else step(dy > 0 ? 'down' : 'up');
    },
  };
}
