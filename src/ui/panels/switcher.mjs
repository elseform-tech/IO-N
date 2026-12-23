// Moving between projects. The board condenses into a card among the others; the room takes the colour
// of whichever is in front; landing on one opens it back out to fill the window.
import * as L from '../layout.mjs';
import { arm } from '../arm.mjs';
import { ICON, icon } from '../look.mjs';
import { paintTile } from '../mini.mjs';

const EDGE = 8; // the window's own margin around a board

export function createSwitcher({ stage, boards, numbered, keyOf, now, describe, show, add, remove, ready, dye, onArm }) {
  const el = Object.assign(document.createElement('div'), { id: 'switcher', tabIndex: -1 });
  el.setAttribute('role', 'listbox');
  el.setAttribute('aria-label', 'Projects');
  let phase = 'shut'; // shut, opening, open, landing
  let wanted = 'open'; // what was asked for while still opening
  let cards = []; // { board, el, pieces }, then the card that adds a project
  let at = 0;
  let scale = 0.46;
  let painting;
  let ending;

  // Every project by name and number, however many cards are out of view.
  const names = Object.assign(document.createElement('nav'), { id: 'names', ariaLabel: 'Project shortcuts' });
  function list() {
    names.replaceChildren(...numbered().map((board) => {
      const b = Object.assign(document.createElement('button'), { board, tabIndex: -1 });
      const key = keyOf(board);
      b.append(...(key ? [Object.assign(document.createElement('kbd'), { textContent: key })] : []), icon(ICON.folder, 15), board.name);
      b.style.setProperty('--h', board.hue);
      b.onclick = (e) => { e.stopPropagation(); go(board); };
      return b;
    }));
  }

  const last = () => cards.length - 1;

  function put(card, offset, { full = false, gone = false } = {}) {
    const d = Math.abs(offset);
    const w = card.el.offsetWidth;
    const s = stage.getBoundingClientRect();
    const o = el.getBoundingClientRect();
    const x = offset ? Math.sign(offset) * w * (0.68 + (d - 1) * 0.2) : 0;
    card.el.style.transform = full
      ? `translate(${s.x + s.width / 2 - o.width / 2}px, ${s.y + s.height / 2 - o.height / 2}px) scale(${1 / scale})`
      : `translate(${x * (gone ? 1.5 : 1)}px, ${d * d * 3}px) rotateY(${Math.sign(offset) * -32}deg) scale(${offset ? Math.max(0.4, 0.68 - (d - 1) * 0.09) : 1})`;
    card.el.style.opacity = gone || d > 3 ? 0 : 1;
    card.el.style.setProperty('--lit', full ? 1 : 1 - Math.min(3, d) * 0.22);
    card.el.classList.toggle('after', offset > 0);
    card.el.style.zIndex = 50 - d;
    card.el.classList.toggle('whole', full);
    card.el.classList.toggle('front', offset === 0 && !full);
    card.el.setAttribute('aria-selected', offset === 0);
  }

  function arrange() {
    cards.forEach((c, i) => put(c, i - at));
    for (const b of names.children) b.classList.toggle('on', b.board === cards[at].board);
    if (cards[at].board) dye(cards[at].board);
  }

  function build() {
    const s = stage.getBoundingClientRect();
    scale = Math.min(0.46, (innerHeight * 0.56) / s.height);
    const w = (s.width + EDGE * 2) * scale;
    const h = (s.height + EDGE * 2) * scale;
    const frame = (hue, label) => {
      const c = document.createElement('div');
      c.className = 'card';
      c.setAttribute('role', 'option');
      c.setAttribute('aria-label', label);
      c.style.cssText = `width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px`;
      if (hue !== null) c.style.setProperty('--h', hue);
      el.append(c);
      return c;
    };
    cards = boards().map((board) => {
      const c = frame(board.hue, board.name);
      const card = { board, el: c, pieces: [] };
      const box = { x: EDGE * scale, y: EDGE * scale, w: s.width * scale, h: s.height * scale };
      const rects = board.zoom ? new Map([[board.zoom, box]]) : L.measure(board.tree, box, 8 * scale).tiles;
      for (const [id, r] of rects) {
        const p = document.createElement('div');
        const canvas = document.createElement('canvas');
        p.style.cssText = `left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;border-radius:${9 * scale}px`;
        p.append(canvas);
        c.append(p);
        card.pieces.push({ id, el: p, canvas, r });
      }
      const x = Object.assign(document.createElement('button'), { className: 'x', ariaLabel: `Close ${board.name}`, tabIndex: -1 });
      x.append(icon(ICON.close, 12));
      const name = Object.assign(document.createElement('span'), { textContent: board.name });
      const title = document.createElement('strong');
      title.append(icon(ICON.folder, 26), name);
      const place = Object.assign(document.createElement('span'), { textContent: board.place });
      const label = document.createElement('div');
      label.className = 'label';
      const key = Object.assign(document.createElement('kbd'), { textContent: keyOf(board) });
      label.append(title, ...(key.textContent ? [key] : []), place);
      arm(x, c, () => drop(card), (armed) => { name.textContent = armed ? 'Close project?' : board.name; onArm(armed); });
      c.append(x, label);
      c.onclick = (e) => { e.stopPropagation(); at = cards.indexOf(card); land(); };
      return card;
    });
    const plus = frame(null, 'New project');
    plus.classList.add('plus');
    plus.append(icon(ICON.plus, 34));
    plus.onclick = (e) => { e.stopPropagation(); at = last(); land(); };
    cards.push({ board: null, el: plus, pieces: [] });
    el.style.setProperty('--half', `${h / 2}px`);
    list();
    el.append(names);
  }

  function paint() {
    for (const c of cards) {
      for (const p of c.pieces) {
        const d = describe(p.id, c.board);
        p.el.className = `piece ${d.state ?? ''}`;
        p.el.style.setProperty('--h', d.hue);
        paintTile(p.canvas, d.tile, p.r.w, p.r.h, scale);
      }
    }
  }

  async function open(step = 0) {
    if (phase === 'landing') finish();
    if (phase !== 'shut') { move(step); return; }
    phase = 'opening';
    wanted = 'open';
    at = 0;
    await ready(() => null);
    document.body.append(el);
    build();
    paint();
    // Begin exactly where the board is, then let go.
    el.classList.add('still');
    cards.forEach((c, i) => put(c, i, { full: i === 0, gone: i > 0 }));
    el.getBoundingClientRect();
    el.classList.remove('still');
    document.body.classList.add('switching');
    phase = 'open';
    at = Math.min(Math.max(0, step < 0 ? last() - 1 : step), Math.max(0, last() - 1));
    arrange();
    el.focus();
    painting = setInterval(paint, 250); // agents keep working in the previews
    if (wanted === 'land') land(); else if (wanted === 'cancel') cancel();
  }

  function move(step, { wrap = true, all = false } = {}) {
    if (phase !== 'open' || !step) return;
    const n = all ? cards.length : cards.length - 1;
    at = wrap ? (at + step + n) % n : Math.min(n - 1, Math.max(0, at + step));
    arrange();
  }

  function land() {
    if (phase === 'opening') { wanted = 'land'; return; }
    if (phase !== 'open') return;
    const { board } = cards[at];
    if (!board) { add().then((made) => { if (made) finish(); }); return; }
    phase = 'landing';
    el.classList.add('leaving');
    clearInterval(painting);
    paint();
    cards.forEach((c, i) => put(c, i - at, { full: i === at, gone: i !== at }));
    show(board); // the real board takes its place underneath, and the keyboard with it
    ending = setTimeout(() => {
      document.body.classList.remove('switching');
      el.classList.add('fading');
      ending = setTimeout(finish, 140);
    }, 330);
  }

  /** Straight to one project, with the same movement. */
  async function go(board) {
    if (phase === 'landing') finish();
    if (phase === 'opening') return;
    if (phase === 'shut') { if (board === now()) return; await open(); }
    if (phase !== 'open') return;
    at = cards.findIndex((c) => c.board === board);
    arrange();
    clearTimeout(ending);
    ending = setTimeout(land, 190); // long enough to see where you are going
  }

  function cancel() {
    if (phase === 'opening') { wanted = 'cancel'; return; }
    if (phase !== 'open') return;
    at = Math.max(0, cards.findIndex((c) => c.board && c.board === now()));
    land();
  }

  function finish() {
    clearTimeout(ending);
    clearInterval(painting);
    phase = 'shut';
    document.body.classList.remove('switching');
    el.classList.remove('fading', 'leaving');
    el.replaceChildren();
    el.remove();
    cards = [];
  }

  function drop(card) {
    const i = cards.indexOf(card);
    remove(card.board);
    cards.splice(i, 1);
    card.el.style.opacity = 0;
    card.el.style.transform += ' scale(.7)';
    card.el.style.pointerEvents = 'none';
    setTimeout(() => card.el.remove(), 320);
    if (cards.length === 1) { finish(); return; }
    at = Math.min(at > i ? at - 1 : at, cards.length - 2);
    list();
    arrange();
    el.focus();
  }

  el.addEventListener('click', cancel);
  el.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key] ?? (e.key === 'Tab' && !e.ctrlKey ? (e.shiftKey ? -1 : 1) : 0);
    if (step) move(step, { wrap: e.key === 'Tab', all: true });
    else if (/^[1-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey) { const b = numbered()[e.key - 1]; if (b) go(b); }
    else if (e.key === 'Enter') land();
    else if (e.key === 'Escape') cancel();
    else if (e.key === 'Delete' || e.key === 'Backspace') cards[at]?.el.querySelector('.x')?.click();
    else return;
    e.preventDefault();
  });
  let wheeled = 0;
  el.addEventListener('wheel', (e) => { // a swipe turns the row, one card at a time
    if (performance.now() - wheeled < 170) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    if (Math.abs(d) < 8) return;
    wheeled = performance.now();
    move(Math.sign(d), { wrap: false, all: true });
  }, { passive: true });
  addEventListener('blur', () => { if (phase === 'opening' || phase === 'open') cancel(); });

  return { open, go, land, cancel, get busy() { return phase !== 'shut'; } };
}
