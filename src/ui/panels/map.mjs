// The map: a small live picture of the project. Hover to enlarge it; move a piece and the window follows.
import * as L from '../layout.mjs';
import { ICON, icon } from '../look.mjs';
import { paintTile } from '../mini.mjs';

const GAP = 2;

export function createMap(el, { stage, describe, focus, close, commit, ready }) {
  const pieces = new Map(); // id -> element
  let tree = null;
  let shown = null; // the tree being drawn, which differs from `tree` while dragging
  let held = null;
  let open = false;
  let dragged = false; // true through the click that follows a drag
  let painting = null;

  const size = () => {
    const ratio = stage.clientWidth / Math.max(1, stage.clientHeight);
    const height = open ? Math.min(230, innerHeight * 0.4) : 20;
    return { x: 0, y: 0, w: Math.round(height * ratio), h: Math.round(height) };
  };

  function draw() {
    if (!tree) { shrink(); el.replaceChildren(); pieces.clear(); return; }
    const box = size();
    el.style.width = `${box.w}px`;
    el.style.height = `${box.h}px`;
    const { tiles } = L.measure(shown, box, open ? 6 : GAP);
    for (const [id, p] of pieces) if (!L.ids(tree).includes(id)) { p.remove(); pieces.delete(id); }
    for (const id of L.ids(tree)) {
      const p = pieces.get(id) ?? add(id);
      const d = describe(id);
      p.className = ['piece', d.on && 'on', d.state, held?.id === id && held.moved && 'held', held?.id === id && held.out && 'leaving'].filter(Boolean).join(' ');
      p.style.setProperty('--h', d.hue);
      p.firstChild.ariaLabel = d.name;
      const r = tiles.get(id);
      if (r && !(held?.moved && held.id === id)) Object.assign(p.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, transform: '' });
    }
    el.dispatchEvent(new Event('resized'));
  }

  function add(id) {
    const p = document.createElement('div');
    const face = Object.assign(document.createElement('button'), { onclick: () => { if (!dragged) focus(id); } });
    Object.assign(face.style, { position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'inherit' });
    const x = Object.assign(document.createElement('button'), { className: 'x', ariaLabel: 'Close', onclick: () => close(id) });
    x.append(icon(ICON.close, 11));
    p.append(face, document.createElement('canvas'), x);
    p.children[1].style.pointerEvents = 'none';
    face.onpointerdown = (e) => grab(e, id, p, face);
    p.onmousedown = (e) => e.preventDefault(); // the keyboard stays with the tile it is in
    pieces.set(id, p);
    el.append(p);
    return p;
  }

  function paint() {
    if (!open || !tree) return;
    const box = size();
    const k = box.h / stage.clientHeight;
    for (const [id, r] of L.measure(shown, box, 6).tiles) {
      const c = pieces.get(id)?.children[1];
      if (c) paintTile(c, describe(id).tile, r.w, r.h, k);
    }
  }

  async function enlarge() {
    if (open || !tree) return;
    open = true;
    await ready(() => (open ? el.getBoundingClientRect() : null)); // at most a blink, and only when an app is on show
    if (!open) return;
    el.classList.add('open');
    draw();
    paint();
    clearInterval(painting);
    painting = setInterval(paint, 200); // it is a live picture, so it keeps up while it is open
  }

  function shrink() {
    if (held || !open) return;
    open = false;
    clearInterval(painting);
    el.classList.remove('open');
    draw();
  }

  function grab(e, id, p, face) {
    if (e.button !== 0 || !open) return;
    const start = { x: e.clientX, y: e.clientY };
    const from = { x: p.offsetLeft, y: p.offsetTop };
    held = { id, moved: false, out: false, last: '' };
    face.setPointerCapture(e.pointerId);
    const move = (m) => {
      const dx = m.clientX - start.x;
      const dy = m.clientY - start.y;
      if (!held.moved && Math.hypot(dx, dy) < 5) return;
      held.moved = true;
      p.style.left = `${from.x + dx}px`;
      p.style.top = `${from.y + dy}px`;
      const b = el.getBoundingClientRect();
      const at = { x: m.clientX - b.x, y: m.clientY - b.y };
      held.out = at.x < -30 || at.y < -30 || at.x > b.width + 30 || at.y > b.height + 30;
      // Judge the drop against the resting layout, so the preview cannot chase itself.
      const hit = held.out ? null : [...L.measure(tree, size(), 6).tiles].find(([k, r]) => k !== id && at.x >= r.x && at.x <= r.x + r.w && at.y >= r.y && at.y <= r.y + r.h);
      let side = null;
      if (hit) {
        const [, r] = hit;
        const u = (at.x - r.x) / r.w;
        const v = (at.y - r.y) / r.h;
        side = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) < 0.2 ? 'swap'
          : Math.abs(u - 0.5) > Math.abs(v - 0.5) ? (u < 0.5 ? 'left' : 'right') : (v < 0.5 ? 'top' : 'bottom');
      }
      const key = `${held.out}${hit?.[0]}${side}`;
      if (key === held.last) return;
      held.last = key;
      shown = held.out ? L.remove(tree, id) : !hit ? tree : side === 'swap' ? L.swap(tree, id, hit[0]) : L.move(tree, id, hit[0], side);
      draw();
      paint();
    };
    const drop = (cancelled) => {
      face.onpointermove = null;
      face.onpointerup = null;
      face.onpointercancel = null;
      const h = held;
      const next = shown;
      // The drag is over before anything is committed, so the new arrangement is what gets drawn.
      held = null;
      shown = tree;
      dragged = h.moved;
      setTimeout(() => { dragged = false; if (!el.matches(':hover')) shrink(); });
      if (h.moved && !cancelled && h.out) close(id);
      else if (h.moved && !cancelled && next !== tree) commit(next);
      else draw();
      paint();
    };
    face.onpointermove = move;
    face.onpointerup = () => drop(false);
    face.onpointercancel = () => drop(true);
  }

  el.addEventListener('pointerenter', enlarge);
  // It can be told the pointer left when it only moved on to a piece, which would close it at the start of a drag.
  el.addEventListener('pointerleave', (e) => { if (!el.contains(e.relatedTarget)) shrink(); });
  el.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) enlarge(); });
  el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget) && !el.matches(':hover')) shrink(); });

  return {
    update(next) {
      tree = shown = next;
      if (held) held.last = ''; // a tile came or went mid-drag: judge the next move afresh
      draw();
      paint();
    },
    redraw: draw,
    repaint: paint,
    shrink() { held = null; shrink(); },
  };
}
