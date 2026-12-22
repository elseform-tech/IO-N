import * as L from './layout.mjs';
import { ICON, glyphOf, hueOf, icon } from './look.mjs';
import { AppTile } from './app-tile.mjs';
import { Forming } from './forming.mjs';
import { TermTile, scaleText } from './terminal.mjs';
import { createMap } from './map.mjs';

const { host } = window;
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const ion = $('ion');
const GAP = 8;

const tiles = new Map(); // id -> { id, kind: 'term' | 'app' | 'forming', el, edge, body, dir, hue, state }
const apps = new Map(); // every app, open or put away
let tree = null;
let focus = null;
let zoom = null;
let home = '';

// ---------- drawing ----------
const box = () => ({ x: 0, y: 0, w: stage.clientWidth, h: stage.clientHeight });
const place = (el, r) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
const isApp = (id) => tiles.get(id)?.kind !== 'term';

function draw({ still = false } = {}) {
  stage.classList.toggle('still', still);
  const { tiles: rects, seams } = L.measure(tree, box(), GAP);
  for (const [id, r] of rects) {
    const t = tiles.get(id);
    t.el.classList.toggle('zoomed', zoom === id);
    place(t.el, zoom === id ? box() : r);
  }
  stage.querySelectorAll('.seam').forEach((s) => s.remove());
  if (!zoom) for (const s of seams) stage.append(seam(s));
  shine();
  map.update(tree);
  if (still) requestAnimationFrame(() => stage.classList.remove('still'));
}

function seam(s) {
  const el = document.createElement('div');
  el.className = `seam ${s.dir}`;
  place(el, s);
  el.onpointerdown = (e) => {
    el.setPointerCapture(e.pointerId);
    stage.classList.add('sizing');
    const origin = stage.getBoundingClientRect();
    const grip = s.dir === 'x' ? e.clientX - origin.x - s.x : e.clientY - origin.y - s.y;
    el.onpointermove = (m) => {
      const at = (s.dir === 'x' ? m.clientX - origin.x - s.box.x : m.clientY - origin.y - s.box.y) - grip;
      tree = L.resize(tree, s.path, at / s.room);
      const next = L.measure(tree, box(), GAP);
      for (const [id, r] of next.tiles) place(tiles.get(id).el, r);
      place(el, next.seams.find((n) => n.path === s.path));
      shine();
    };
    el.onpointerup = el.onpointercancel = () => { stage.classList.remove('sizing'); draw(); keep(); };
  };
  el.ondblclick = () => { tree = L.resize(tree, s.path, 0.5); draw(); keep(); };
  return el;
}

// ---------- the ion ----------
let spot = null;
function shine() {
  const r = focus && (zoom === focus ? box() : L.measure(tree, box(), GAP).tiles.get(focus));
  ion.classList.toggle('lit', !!r);
  if (!r) { spot = null; return; }
  const to = { x: r.x + 14, y: r.y - 5 };
  const from = spot;
  spot = to;
  ion.style.left = `${to.x}px`;
  ion.style.top = `${to.y}px`;
  if (!from || (from.x === to.x && from.y === to.y) || stage.classList.contains('sizing') || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const dx = from.x - to.x;
  const dy = from.y - to.y;
  const far = Math.hypot(dx, dy);
  const turn = `${Math.atan2(dy, dx)}rad`;
  // It leaves as a line, crosses as a spark, and lands as a line again.
  ion.animate([
    { transform: `translate(${dx}px, ${dy}px)` },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5}px) rotate(${turn}) scaleX(${1 + far / 260})`, offset: 0.4 },
    { transform: 'none' },
  ], { duration: 260 + Math.min(200, far / 5), easing: 'cubic-bezier(.3,.9,.25,1)' });
}

function setFocus(id, { grab = true } = {}) {
  if (!tiles.has(id)) return;
  const t = tiles.get(id);
  if (zoom && zoom !== id) { zoom = null; focus = id; draw(); }
  focus = id;
  document.documentElement.style.setProperty('--h', t.hue);
  if (t.state === 'done') setState(t, 'idle');
  if (grab) t.body?.focus?.();
  shine();
  map.redraw();
  keep();
}

function setState(t, state) {
  t.state = state;
  t.edge.className = `edge ${state ?? ''}`;
}

// ---------- tiles ----------
function makeTile(id, kind, dir) {
  const el = document.createElement('section');
  const edge = document.createElement('div');
  const fill = document.createElement('div');
  el.className = 'tile born';
  edge.className = 'edge';
  fill.className = kind === 'term' ? 'fill term' : 'fill';
  el.append(edge, fill);
  const t = { id, kind, el, edge, fill, dir, hue: hueOf(dir), state: null, body: null };
  el.style.setProperty('--h', t.hue);
  el.addEventListener('pointerdown', () => setFocus(id, { grab: false }));
  el.addEventListener('focusin', () => { if (focus !== id) setFocus(id, { grab: false }); });
  tiles.set(id, t);
  stage.append(el);
  return t;
}

function fillTerm(t, { claude, session }) {
  t.claude = claude;
  t.body = new TermTile({
    id: t.id, el: t.fill, dir: t.dir, claude, session, hue: t.hue,
    onDir(dir) { // cd changes the colour of the room
      if (dir === t.dir) return;
      t.dir = dir;
      t.hue = hueOf(dir);
      t.el.style.setProperty('--h', t.hue);
      t.body.tint(t.hue);
      if (focus === t.id) document.documentElement.style.setProperty('--h', t.hue);
      map.redraw();
      host.call('term:dir', { id: t.id, dir });
    },
  });
}

function fillApp(t, app) {
  t.body = new AppTile({ el: t.fill, app, hue: t.hue, home, onClose: () => closeTile(t.id) });
}

function join(id, target, side) {
  zoom = null;
  tree = tree && target ? L.insert(tree, target, id, side) : { id };
  const r = L.measure(tree, box(), GAP).tiles.get(id);
  place(tiles.get(id).el, r); // it appears in place while the others make room
}

function openTerm({ claude, dir }) {
  const id = `t-${crypto.randomUUID().slice(0, 8)}`;
  const from = tiles.get(focus);
  const t = makeTile(id, 'term', dir ?? from?.dir ?? home);
  const r = from && L.measure(tree, box(), GAP).tiles.get(focus);
  join(id, focus, r && L.sideFor(r));
  fillTerm(t, { claude });
  draw();
  setFocus(id);
}

function openForming(origin) {
  const id = `f-${origin}`;
  if (tiles.has(id) || !tiles.has(origin)) return;
  const { tiles: rects } = L.measure(tree, box(), GAP);
  const at = L.hostFor(rects, isApp, origin);
  const tile = makeTile(id, 'forming', tiles.get(origin).dir);
  join(id, at, L.sideFor(rects.get(at)));
  tile.body = new Forming(tile.fill);
  draw();
}

function endForming(origin) {
  const t = tiles.get(`f-${origin}`);
  if (!t || t.landing) return;
  t.body.end();
  dropTile(t.id);
}

function showApp({ app, origin }) {
  apps.set(app.id, app);
  const there = tiles.get(app.id);
  const seed = tiles.get(`f-${origin}`);
  if (there) {
    there.body.show(app);
    if (seed) endForming(origin);
  } else if (seed && !seed.landing) {
    // The waiting tile becomes the app: particles draw its icon, then it appears.
    seed.landing = true;
    tiles.delete(seed.id);
    tree = L.replace(tree, seed.id, { id: app.id });
    const particles = seed.body;
    const el = seed.el;
    el.remove();
    const t = makeTile(app.id, 'app', app.dir);
    t.el.classList.remove('born');
    t.el.style.cssText += el.style.cssText;
    t.el.style.setProperty('--h', t.hue);
    fillApp(t, app);
    t.fill.style.opacity = 0;
    t.el.append(particles.canvas);
    particles.el = t.el;
    particles.gather(glyphOf(app)).then(() => {
      t.fill.style.transition = 'opacity .45s';
      t.fill.style.opacity = 1;
    });
    if (focus === seed.id) focus = app.id;
    draw();
  } else {
    const { tiles: rects } = L.measure(tree, box(), GAP);
    const at = L.hostFor(rects, isApp, origin ?? focus);
    const t = makeTile(app.id, 'app', app.dir);
    join(app.id, at, at && L.sideFor(rects.get(at)));
    fillApp(t, app);
    draw();
    if (!origin) setFocus(app.id);
  }
  drawShelf();
  keep();
}

function dropTile(id) {
  const t = tiles.get(id);
  if (!t) return;
  const rects = L.measure(tree, box(), GAP).tiles;
  const next = ['left', 'up', 'right', 'down'].map((d) => L.neighbour(rects, id, d)).find(Boolean);
  tiles.delete(id);
  t.el.remove();
  tree = L.remove(tree, id);
  if (zoom === id) zoom = null;
  if (!tree) { host.call('layout', { tree: null, focus: null }).then(() => host.call('quit')); return; }
  const hadFocus = focus === id;
  draw();
  if (hadFocus) setFocus(next ?? L.ids(tree)[0]);
  keep();
}

function closeTile(id) {
  const t = tiles.get(id);
  if (!t) return;
  if (t.kind === 'forming') { endForming(id.slice(2)); return; }
  t.body.dispose();
  if (t.kind === 'app') {
    host.call('app:close', { id });
    if (apps.has(id)) apps.get(id).open = false;
  }
  dropTile(id);
  drawShelf();
}

// ---------- top edge ----------
function drawShelf() {
  const away = [...apps.values()].filter((a) => !tiles.has(a.id));
  $('shelf').replaceChildren(...away.map((a) => {
    const b = Object.assign(document.createElement('button'), { ariaLabel: a.title });
    b.append(icon(glyphOf(a), 16));
    b.onclick = () => host.call('app:open', { id: a.id });
    b.oncontextmenu = () => host.call('app:menu', { id: a.id });
    return b;
  }));
}

const map = createMap($('map'), {
  stage,
  describe(id) {
    const t = tiles.get(id);
    return { on: focus === id, state: t?.state, hue: t?.hue ?? 0, name: apps.get(id)?.title ?? `${t?.claude ? 'Claude' : 'Terminal'} ${t?.dir ?? ''}` };
  },
  focus(id) { setFocus(id); map.shrink(); },
  close: closeTile,
  commit(next) { zoom = null; tree = next; draw(); keep(); },
  picture: () => host.call('picture'),
});
$('map').addEventListener('resized', () => { $('shelf').style.left = `${parseFloat($('map').style.width) / 2 + 14}px`; });

for (const [id, d, act] of [['new-claude', ICON.claude, () => openTerm({ claude: true })], ['new-shell', ICON.shell, () => openTerm({ claude: false })], ['folders', ICON.folder, () => host.call('folders')]]) {
  $(id).append(icon(d));
  $(id).onclick = act;
}

// ---------- events ----------
let keeping;
function keep() {
  clearTimeout(keeping);
  keeping = setTimeout(() => {
    let t = tree;
    for (const id of L.ids(tree)) if (tiles.get(id)?.kind === 'forming') t = L.remove(t, id);
    host.call('layout', { tree: t, focus });
  }, 200);
}

host.on('do', (what) => {
  if (what === 'claude' || what === 'shell') openTerm({ claude: what === 'claude' });
  else if (what === 'close') closeTile(focus);
  else if (what === 'zoom') { zoom = zoom ? null : focus; draw(); }
  else if (what === 'larger' || what === 'smaller') scaleText(what === 'larger' ? 1 : -1);
  else if (focus) { const n = L.neighbour(L.measure(tree, box(), GAP).tiles, focus, what); if (n) setFocus(n); }
});
host.on('open', openTerm);
host.on('claude', ({ id, state, forming }) => {
  const t = tiles.get(id);
  if (!t) return;
  t.claude = state !== null;
  setState(t, state === 'done' && focus === id && document.hasFocus() ? 'idle' : state);
  if (forming) openForming(id);
  else if (forming === false) endForming(id);
  map.redraw();
});
host.on('term:data', ({ id, data }) => tiles.get(id)?.body?.write(data));
host.on('term:exit', ({ id }) => { if (tiles.has(id)) closeTile(id); });
host.on('app:show', showApp);
host.on('app:hide', ({ id }) => closeTile(id));
host.on('app:gone', ({ id }) => { closeTile(id); apps.delete(id); drawShelf(); });
host.on('feed', (msg) => tiles.get(msg.appId)?.body?.feed(msg));

addEventListener('message', (e) => {
  const t = [...tiles.values()].find((x) => x.kind === 'app' && x.body.frame.contentWindow === e.source);
  if (!t || !e.data) return;
  if (e.data.type === 'focus') { if (focus !== t.id) setFocus(t.id, { grab: false }); } else t.body.message(e.data);
});
addEventListener('resize', () => draw({ still: true }));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());

// ---------- start ----------
await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 13px "Commit Mono"`)));
const start = await host.call('init');
home = start.home;
start.apps.forEach((a) => apps.set(a.id, a));
tree = start.tree;
for (const id of L.ids(tree)) if (!(start.terms[id] || apps.has(id))) tree = L.remove(tree, id);
if (tree) {
  for (const id of L.ids(tree)) {
    const app = apps.get(id);
    const t = makeTile(id, app ? 'app' : 'term', app ? app.dir : start.terms[id].dir);
    if (app) fillApp(t, app); else fillTerm(t, start.terms[id]);
  }
  draw({ still: true });
  for (const id of L.ids(tree)) if (apps.has(id)) host.call('app:open', { id });
  setFocus(tiles.has(start.focus) ? start.focus : L.ids(tree)[0]);
} else openTerm({ claude: start.claude, dir: start.dir });
drawShelf();
