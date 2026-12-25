// A small Ion window to arrange. The tiling is Ion's own; as in Ion, the pieces of the picture at the top are what you drag.
import * as L from './ion/layout.mjs';
import { icon } from './ion/look.mjs';
import { h } from './ion/parts.mjs';
import { Likeness } from './ion/welcome/likeness.mjs';
import { serveApp } from './pretend.mjs';

const GAP = 8;
const PROMPT = 'M4 6l6 6-6 6M13 18h7';
const NAMES = { term: 'Claude Code', load: 'Computer load', quota: 'Claude quota', invaders: 'Echo Invaders' };
const leaf = (id) => ({ id });
const split = (dir, ratio, a, b) => ({ dir, ratio, a, b });
const WIDE = split('x', 0.36, leaf('term'), split('y', 0.52, leaf('load'), split('x', 0.5, leaf('quota'), leaf('invaders'))));
const NARROW = split('y', 0.36, leaf('term'), split('y', 0.55, leaf('load'), leaf('quota')));
const KEYS = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
const place = (el, r) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
const inside = (r, at) => at.x >= r.x && at.x <= r.x + r.w && at.y >= r.y && at.y <= r.y + r.h;

function terminal(short) {
  const one = new Likeness('claude', '', '~/ion/projects/default');
  const asks = [['/ion what is my computer busy with', NAMES.load], ['/ion how much Claude do I have left', NAMES.quota]];
  for (const [asked, name] of short ? asks.slice(1) : asks) {
    one.enter(asked);
    one.reply(`${name} is open beside this terminal.`);
  }
  return one.el;
}

/** What a drop here would do: trade places in the middle of a tile, or go to the side that is nearest. */
function dropped(tree, id, at, rects) {
  const hit = [...rects].find(([other, r]) => other !== id && inside(r, at));
  if (!hit) return tree;
  const [other, r] = hit;
  const u = (at.x - r.x) / r.w - 0.5;
  const v = (at.y - r.y) / r.h - 0.5;
  if (Math.max(Math.abs(u), Math.abs(v)) < 0.2) return L.swap(tree, id, other);
  const side = Math.abs(u) > Math.abs(v) ? (u < 0 ? 'left' : 'right') : (v < 0 ? 'top' : 'bottom');
  return L.move(tree, id, other, side);
}

export function board() {
  const map = document.querySelector('#pieces');
  const stage = document.querySelector('#stage');
  let tree = innerWidth > 860 ? WIDE : NARROW;
  let listening = 'term';
  const all = new Map(L.ids(tree).map((id) => {
    const el = h('div', { className: 'tile' });
    const piece = h('button', { className: 'piece' }, icon(id === 'term' ? PROMPT : document.querySelector(`#app-${id}`).dataset.glyph, 24));
    piece.setAttribute('aria-label', `${NAMES[id]}. Drag it, or move it with the arrow keys.`);
    if (id === 'term') el.append(terminal(tree === NARROW));
    stage.append(el);
    map.append(piece);
    return [id, { el, piece, stop: null }];
  }));
  const room = (el) => ({ x: 0, y: 0, w: el.clientWidth, h: el.clientHeight });

  function listen(id) {
    listening = id;
    for (const [other, t] of all) for (const el of [t.el, t.piece]) el.classList.toggle('on', other === id);
  }

  function draw(shown = tree, held = null) {
    for (const [id, r] of L.measure(shown, room(stage), GAP).tiles) place(all.get(id).el, r);
    for (const [id, r] of L.measure(shown, room(map), 6).tiles) if (id !== held) place(all.get(id).piece, r);
    stage.querySelectorAll('.seam').forEach((s) => s.remove());
    if (!held) for (const s of L.measure(tree, room(stage), GAP).seams) stage.append(seam(s));
  }

  /** The space between two tiles, which can be dragged to share the room differently. */
  function seam(s) {
    const el = h('div', { className: `seam ${s.dir}` });
    place(el, s);
    el.onpointerdown = (e) => {
      el.setPointerCapture(e.pointerId);
      stage.parentElement.classList.add('sizing');
      const from = s.dir === 'x' ? e.clientX - s.x : e.clientY - s.y;
      el.onpointermove = (m) => {
        tree = L.resize(tree, s.path, ((s.dir === 'x' ? m.clientX - s.box.x : m.clientY - s.box.y) - from) / s.room);
        const next = L.measure(tree, room(stage), GAP);
        for (const [id, r] of next.tiles) place(all.get(id).el, r);
        for (const [id, r] of L.measure(tree, room(map), 6).tiles) place(all.get(id).piece, r);
        place(el, next.seams.find((n) => n.path === s.path));
      };
      el.onpointerup = el.onpointercancel = () => { stage.parentElement.classList.remove('sizing'); draw(); };
    };
    return el;
  }

  function grab(e, id, piece) {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY, left: piece.offsetLeft, top: piece.offsetTop };
    let next = tree;
    let moved = false;
    piece.setPointerCapture(e.pointerId);
    listen(id);
    piece.onpointermove = (m) => {
      const dx = m.clientX - start.x;
      const dy = m.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true;
      piece.classList.add('held');
      piece.style.left = `${start.left + dx}px`;
      piece.style.top = `${start.top + dy}px`;
      const box = map.getBoundingClientRect();
      // Judged against the arrangement at rest, so that what is shown cannot chase itself.
      next = dropped(tree, id, { x: m.clientX - box.x, y: m.clientY - box.y }, L.measure(tree, room(map), 6).tiles);
      draw(next, id);
    };
    const drop = (keep) => {
      piece.onpointermove = piece.onpointerup = piece.onpointercancel = null;
      piece.classList.remove('held');
      if (keep) tree = next;
      draw();
    };
    piece.onpointerup = () => drop(true);
    piece.onpointercancel = () => drop(false);
  }

  for (const [id, { piece }] of all) {
    piece.addEventListener('pointerdown', (e) => grab(e, id, piece));
    piece.addEventListener('focus', () => listen(id));
    piece.addEventListener('keydown', (e) => {
      if (!KEYS[e.key]) return;
      e.preventDefault();
      const other = L.neighbour(L.measure(tree, room(map), 6).tiles, id, KEYS[e.key]);
      if (other) { tree = L.swap(tree, id, other); draw(); }
    });
  }

  function wake(id, t) {
    if (t.stop || id === 'term') return;
    const frame = h('iframe', { title: NAMES[id], src: `apps/board-${id}.html` });
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.onload = () => frame.classList.add('here');
    const stop = serveApp(frame, id, () => listen(id));
    t.stop = () => { stop(); frame.remove(); t.stop = null; };
    t.el.append(frame);
  }
  new IntersectionObserver(([e]) => {
    for (const [id, t] of all) if (e.isIntersecting) wake(id, t); else t.stop?.();
  }, { rootMargin: '20% 0px' }).observe(stage);
  new ResizeObserver(() => draw()).observe(stage);
  listen(listening);
}
