// The CRT's games menu: C:\GAMES with three original games to pick from.
import { makeGame } from './game.js';
import { makeMudanza } from './mudanza.js';
import { makeBajada } from './bajada.js';

const W = 1024;
const FG = '#e9e9e4', DIM = '#8d8d86', HOT = '#7dffa0';
const LIST = [
  ['DIALUP.EXE', '56k download race', makeGame],
  ['MUDANZA.EXE', 'moving day, a box-pushing puzzle', makeMudanza],
  ['BAJADA.EXE', 'longboard race down the coast road', makeBajada],
];

export function makeArcade({ sound } = {}) {
  const games = LIST.map(([, , make]) => make({ sound }));
  let sel = 0, cur = null, t = 0;
  try { sel = Math.min(LIST.length - 1, +localStorage.getItem('site.games.last') || 0); } catch (e) {}

  function run(i) {
    sel = i; cur = games[i]; cur.reset();
    try { localStorage.setItem('site.games.last', String(i)); } catch (e) {}
    sound && sound.game && sound.game('move');
  }
  function text(g, s, x, y, size, color, align = 'left') {
    g.font = `${size}px VT323, "IBM Plex Mono", monospace`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'top'; g.fillText(s, x, y);
  }
  function menu(g) {
    text(g, 'C:\\GAMES>dir', 52, 56, 44, FG);
    text(g, ' Volume in drive C is NACHO_2001', 52, 112, 34, DIM);
    LIST.forEach(([name, what], i) => {
      const y = 200 + i * 120, on = i === sel;
      if (on) { g.fillStyle = 'rgba(125,255,160,.12)'; g.fillRect(40, y - 14, W - 80, 104); g.strokeStyle = HOT; g.lineWidth = 2; g.strokeRect(40, y - 14, W - 80, 104); }
      text(g, `${i + 1}  ${name}`, 70, y, 56, on ? HOT : FG);
      text(g, what, 120, y + 52, 32, DIM);
    });
    text(g, 'UP/DOWN + ENTER, a number, or tap one.  ESC back to the desk', W / 2, 600, 30, DIM, 'center');
    if (Math.floor(t * 2) % 2 === 0) { g.fillStyle = FG; g.fillRect(52 + 12 * 22 + 6, 56 + 36, 19, 5); }
  }
  return {
    get playing() { return !!cur; },
    reset() { cur = null; t = 0; },
    tick(dt) { t += dt; if (cur) cur.tick(dt); },
    draw(g) { if (cur) cur.draw(g); else menu(g); },
    key(k) {
      if (cur) return cur.key(k);
      if (k === 'ArrowUp' || k === 'w' || k === 'W') sel = (sel + LIST.length - 1) % LIST.length;
      else if (k === 'ArrowDown' || k === 's' || k === 'S') sel = (sel + 1) % LIST.length;
      else if (k === ' ' || k === 'Enter') run(sel);
      else if (k >= '1' && k <= String(LIST.length)) run(+k - 1);
      else return false;
      sound && sound.game && sound.game('move');
      return true;
    },
    keyup(k) { return cur && cur.keyup ? cur.keyup(k) : false; },
    // Esc: from a game back to this menu; from the menu, let the room close the computer
    back() { if (cur) { if (cur.keyup) for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', ' ']) cur.keyup(k); cur = null; return true; } return false; },
    get wantsHold() { return !!(cur && cur.wantsHold); },
    // a game with a 3D world (BAJADA) renders it under the canvas; the canvas becomes its glass
    get view3d() { return cur && 'view3d' in cur ? cur.view3d : null; },
    get transparent() { return !!(cur && cur.transparent); },
    hold(xf, yf, down) { if (cur && cur.hold) cur.hold(xf, down); },
    swipe(dir) { if (cur && cur.swipe) cur.swipe(dir); },
    tap(xf, yf) {
      if (cur) return cur.tap(xf, yf);
      // the menu rows sit at roughly these heights of the zoomed view
      const i = Math.max(0, Math.min(LIST.length - 1, Math.floor((yf - 0.28) / 0.17)));
      if (i === sel) run(i); else { sel = i; sound && sound.game && sound.game('move'); }
    },
  };
}
