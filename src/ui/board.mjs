// The projects and their tiles. Everything about them is kept here and changed only here; other files read it, and ask
// for changes through the functions below.
import * as L from './layout.mjs';
import { glyphOf, hueOf } from './look.mjs';
import { AppTile } from './tiles/app-tile.mjs';
import { Forming } from './tiles/forming.mjs';
import { TermTile } from './tiles/terminal.mjs';

const { host } = window;
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const ion = $('ion');
const GAP = 8;

// A project is a folder with a board of tiles. Only one board is on show; the others carry on out of sight.
export let boards = []; // { id, dir, name, place, hue, el, tree, focus, zoom, asleep }, the latest used first
export let now = null;
export const tiles = new Map(); // id -> { id, kind: 'term' | 'app' | 'forming', board, el, edge, body, dir, hue, state }
export const apps = new Map(); // every app, open or put away. Its tile in a project is named after both
export let stored = {}; // terminals from last time, for projects not visited yet
export const seatOf = (id, b) => `${id}@${b.id}`;
export const appOf = (tile) => apps.get(tile.split('@')[0]);
export const boardOf = (project) => boards.find((b) => b.dir === project);
let home = '';
let mac = false;
const tilde = (d) => (d === home || d.startsWith(`${home}/`) ? `~${d.slice(home.length)}` : d);

/** What has to follow when a board changes: { map, drawer, status, face, photograph, tally, begin, agentOf, nameOf, change }. */
let ui;
export function connect(parts) { ui = parts; }

/** Everything from last time. Nothing is on show until show() is called. */
export function restore(start) {
  ({ home, mac, terms: stored } = start);
  start.apps.forEach((a) => apps.set(a.id, a));
  for (const [i, p] of start.projects.entries()) {
    let { tree } = p;
    for (const id of L.ids(tree)) if (!(stored[id] || appOf(id))) tree = L.remove(tree, id);
    if (tree) boards.push(makeBoard({ made: i, ...p, tree }));
  }
}

// ---------- drawing ----------
const box = () => ({ x: 0, y: 0, w: stage.clientWidth, h: stage.clientHeight });
const place = (el, r) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
const isApp = (id) => tiles.get(id)?.kind !== 'term';
export const measure = (b) => L.measure(b.tree, box(), GAP);

export function draw(b, { still = false } = {}) {
  stage.classList.toggle('still', still);
  const { tiles: rects, seams } = measure(b);
  for (const [id, r] of rects) {
    const t = tiles.get(id);
    t.el.classList.toggle('zoomed', b.zoom === id);
    place(t.el, b.zoom === id ? box() : r);
  }
  b.el.querySelectorAll('.seam').forEach((s) => s.remove());
  if (!b.zoom) for (const s of seams) b.el.append(seam(b, s));
  if (b === now) { shine(); ui.map.update(b.tree); ui.photograph(); }
  if (still) requestAnimationFrame(() => stage.classList.remove('still'));
}

function seam(b, s) {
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
      b.tree = L.resize(b.tree, s.path, at / s.room);
      const next = measure(b);
      for (const [id, r] of next.tiles) place(tiles.get(id).el, r);
      place(el, next.seams.find((n) => n.path === s.path));
      shine();
    };
    el.onpointerup = el.onpointercancel = () => { stage.classList.remove('sizing'); draw(b); keep(); };
  };
  el.ondblclick = () => { b.tree = L.resize(b.tree, s.path, 0.5); draw(b); keep(); };
  return el;
}

// ---------- the ion ----------
let spot = null;
export function shine() {
  const r = now?.focus && (now.zoom === now.focus ? box() : measure(now).tiles.get(now.focus));
  ion.classList.toggle('lit', !!r);
  if (!r) { spot = null; return; }
  const to = { x: r.x + 14, y: r.y - 5 };
  const from = spot;
  spot = to;
  ion.style.left = `${to.x}px`;
  ion.style.top = `${to.y}px`;
  const s = stage.getBoundingClientRect();
  ui.face.look(s.x + r.x + r.w / 2, s.y + r.y + r.h / 2);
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

export function setFocus(id, { grab = true } = {}) {
  const t = tiles.get(id);
  if (!t) return;
  const b = t.board;
  const before = b.focus;
  b.focus = id;
  t.used = Date.now();
  if (b !== now) return; // it will have the focus when its project is next on show
  if (b.zoom && b.zoom !== id) { b.zoom = null; draw(b); }
  dye(t.hue);
  if (t.state === 'done') setState(t, 'idle');
  if (grab) t.body?.focus?.();
  shine();
  ui.map.redraw();
  if (before !== id) keep();
}

export const dye = (hue) => document.documentElement.style.setProperty('--h', hue);

export function setState(t, state) {
  if (t.state !== state) t.since = Date.now();
  t.state = state;
  t.edge.className = `edge ${state ?? ''}`;
  mood();
  ui.tally();
  ui.status.redraw();
}

/** The face shows the most pressing thing happening in any project. */
export function mood() {
  const states = new Set([...tiles.values()].map((t) => t.state));
  ui.face.mood(states.has('asking') ? 'asking' : states.has('working') ? 'working' : document.hasFocus() ? null : 'asleep');
}

// ---------- tiles ----------
function makeTile(b, id, kind, dir) {
  const el = document.createElement('section');
  const edge = document.createElement('div');
  const fill = document.createElement('div');
  el.className = 'tile born';
  edge.className = 'edge';
  fill.className = kind === 'term' ? 'fill term' : 'fill';
  el.append(edge, fill);
  const t = { id, kind, board: b, el, edge, fill, dir, hue: hueOf(dir), state: null, body: null };
  el.style.setProperty('--h', t.hue);
  el.addEventListener('pointerdown', () => setFocus(id, { grab: false }));
  el.addEventListener('focusin', () => { if (b.focus !== id) setFocus(id, { grab: false }); });
  tiles.set(id, t);
  b.el.append(el);
  return t;
}

function fillTerm(t, { agent: who, session }) {
  t.agent = who;
  t.body = new TermTile({
    id: t.id, el: t.fill, dir: t.dir, agent: who, session, hue: t.hue,
    running: () => ui.agentOf(t.agent),
    onAgent(name) { t.agent = name; ui.map.redraw(); ui.status.redraw(); host.call('term:agent', { id: t.id, agent: name }); },
    onDir(dir) { // cd changes the colour of the room
      if (dir === t.dir) return;
      t.dir = dir;
      t.hue = hueOf(dir);
      t.el.style.setProperty('--h', t.hue);
      t.body.tint(t.hue);
      if (now?.focus === t.id) dye(t.hue);
      ui.map.redraw();
      host.call('term:dir', { id: t.id, dir });
    },
  });
}

function fillApp(t, app) {
  t.dir = app.dir;
  t.hue = hueOf(app.dir);
  t.el.style.setProperty('--h', t.hue);
  t.body = new AppTile({
    el: t.fill, app, hue: t.hue, home, change: ui.change(t),
    onLoad: () => { if (t.board === now) ui.photograph(); }, // one taken before then may show nothing
    onClose: () => closeTile(t.id, 'user'),
  });
}

function join(b, id, target, side) {
  b.zoom = null;
  b.tree = b.tree && target ? L.insert(b.tree, target, id, side) : { id };
  place(tiles.get(id).el, measure(b).tiles.get(id)); // it appears in place while the others make room
}

export function openTerm({ agent: who, dir, board: b = now }) {
  if (!b) return;
  const id = `t-${crypto.randomUUID().slice(0, 8)}`;
  const from = tiles.get(b.focus);
  const r = from && measure(b).tiles.get(b.focus);
  const t = makeTile(b, id, 'term', dir ?? from?.dir ?? b.dir);
  join(b, id, b.focus, r && L.sideFor(r));
  fillTerm(t, { agent: who === 'shell' ? null : who });
  draw(b);
  setFocus(id);
  keep();
}

function openForming(origin, ask) {
  const id = `f-${origin}`;
  if (tiles.has(id)) { tiles.get(id).body.resume(); return; }
  if (!tiles.has(origin)) return;
  const b = tiles.get(origin).board;
  const { tiles: rects } = measure(b);
  const at = L.hostFor(rects, isApp, origin);
  const tile = makeTile(b, id, 'forming', tiles.get(origin).dir);
  join(b, id, at, L.sideFor(rects.get(at)));
  tile.body = new Forming(tile.fill, ask, () => closeTile(id));
  draw(b);
}

function endForming(origin) {
  const t = tiles.get(`f-${origin}`);
  if (!t || t.landing) return;
  t.body.end();
  host.call('term:formed', { id: origin });
  dropTile(t.id);
}

/** An app has something to show in one project. */
export function showApp({ app, origin, by = 'agent' }) {
  apps.set(app.id, app);
  const seed = tiles.get(`f-${origin}`);
  const b = tiles.get(origin)?.board ?? boardOf(app.project);
  if (!b) { ui.drawer.refresh(); return; }
  if (b.asleep) wake(b, by);
  const id = seatOf(app.id, b);
  const there = tiles.get(id);
  if (there) {
    if (there.body) there.body.show(app);
    else {
      fillApp(there, app);
      if (b === now && b.focus === id) setFocus(id);
    }
    if (seed) endForming(origin);
  } else if (seed && !seed.landing) {
    // The waiting tile becomes the app: particles draw its icon, then it appears.
    seed.landing = true;
    host.call('term:formed', { id: origin });
    tiles.delete(seed.id);
    b.tree = L.replace(b.tree, seed.id, { id });
    const particles = seed.body;
    const el = seed.el;
    el.remove();
    const t = makeTile(b, id, 'app', app.dir);
    t.el.classList.remove('born');
    t.el.style.cssText += el.style.cssText;
    t.el.style.setProperty('--h', t.hue);
    fillApp(t, app);
    if (b === now) {
      t.fill.style.opacity = 0;
      t.el.append(particles.canvas);
      particles.el = t.el;
      particles.gather(glyphOf(app)).then(() => {
        t.fill.style.transition = 'opacity .45s';
        t.fill.style.opacity = 1;
      });
    } else particles.end(); // nobody is watching
    if (b.focus === seed.id) b.focus = id;
    if (b.zoom === seed.id) b.zoom = id;
    draw(b);
    ui.face.feel('glad');
  } else if (b) {
    const { tiles: rects } = measure(b);
    const at = L.hostFor(rects, isApp, origin ?? b.focus);
    const t = makeTile(b, id, 'app', app.dir);
    join(b, id, at, at && L.sideFor(rects.get(at)));
    fillApp(t, app);
    draw(b);
    if (!origin) setFocus(id);
  }
  ui.drawer.refresh();
  keep();
}

function dropTile(id, by = 'agent') {
  const t = tiles.get(id);
  if (!t) return;
  const b = t.board;
  const { tiles: rects } = measure(b);
  const next = ['left', 'up', 'right', 'down'].map((d) => L.neighbour(rects, id, d)).find(Boolean);
  tiles.delete(id);
  t.el.remove();
  b.tree = L.remove(b.tree, id);
  if (b.zoom === id) b.zoom = null;
  mood();
  ui.tally();
  if (!b.tree) { closeBoard(b, by); return; }
  const hadFocus = b.focus === id;
  draw(b);
  if (hadFocus) setFocus(next ?? L.ids(b.tree)[0]);
  keep();
}

function letGo(t) {
  if (t.kind === 'forming') { t.body.end(); return; }
  t.body?.dispose();
  if (t.kind === 'app') host.call('app:close', { id: t.id.split('@')[0], project: t.board.dir });
}

export function closeTile(id, by = 'agent') {
  const t = tiles.get(id);
  if (!t) return;
  if (t.kind === 'forming') { endForming(id.slice(2)); return; }
  letGo(t);
  dropTile(id, by);
  ui.drawer.refresh();
}

/** Takes an app off a project, including one not visited yet. */
export function putAway(app, b) {
  const id = seatOf(app, b);
  if (tiles.has(id)) { closeTile(id); return; }
  if (!b.asleep || !L.ids(b.tree).includes(id)) return;
  b.tree = L.remove(b.tree, id);
  if (!b.tree) closeBoard(b, 'agent');
  keep();
}

// ---------- projects ----------
function makeBoard({ id = `p-${crypto.randomUUID().slice(0, 8)}`, made = Date.now(), dir, tree = null, focus = null }) {
  const el = Object.assign(document.createElement('div'), { className: 'board', hidden: true });
  stage.append(el);
  return { id, made, dir, name: dir === home ? '~' : dir.split('/').at(-1) || dir, place: tilde(dir.split('/').slice(0, -1).join('/') || '/'), hue: hueOf(dir), el, tree, focus, zoom: null, asleep: !!tree };
}

/** Projects from last time start their terminals on the first visit, not all at once. Their apps wait unless the user is
 * the one who came (by: 'user'): an agent can close the last tile of a project, which leads to the next one. */
function wake(b, by = 'agent') {
  b.asleep = false;
  for (const id of L.ids(b.tree)) {
    const app = appOf(id); // filled once Ion says how it stands in this project
    const t = makeTile(b, id, app ? 'app' : 'term', app ? b.dir : stored[id].dir);
    t.el.classList.remove('born');
    if (!app) fillTerm(t, stored[id]);
  }
  draw(b, { still: true });
  for (const id of L.ids(b.tree)) if (appOf(id)) host.call('app:open', { id: appOf(id).id, project: b.dir, by: by === 'agent' ? 'agent' : 'restore' });
  if (!tiles.has(b.focus)) [b.focus] = L.ids(b.tree);
}

/** In the order they were opened, so a project keeps its number however often you switch. */
export const numbered = () => [...boards].sort((a, b) => a.made - b.made);
export const keyOf = (b) => { const n = numbered().indexOf(b) + 1; return n > 9 ? '' : `${mac ? '⌘' : 'Ctrl ⇧ '}${n}`; };

export function show(b, by = 'user') {
  const from = now;
  now = b;
  boards = [b, ...boards.filter((x) => x !== b)];
  if (from && from !== b) from.el.hidden = true;
  b.el.hidden = false;
  document.body.classList.remove('empty');
  if (b.asleep) wake(b, by);
  for (const id of L.ids(b.tree)) tiles.get(id).body?.wake?.();
  $('where').textContent = b.name;
  $('here').style.setProperty('--h', b.hue);
  $('here').title = b.dir;
  spot = null; // the light starts afresh here rather than flying across
  draw(b, { still: true });
  setFocus(b.focus);
  keep();
}

export function openProject(dir, who) {
  const open = boards.find((b) => b.dir === dir);
  if (open) { show(open); return; }
  const b = makeBoard({ dir });
  boards.push(b);
  openTerm({ agent: who, dir, board: b });
  show(b);
}

export function closeBoard(b, by) {
  for (const t of [...tiles.values()].filter((x) => x.board === b)) { tiles.delete(t.id); letGo(t); }
  b.el.remove();
  boards = boards.filter((x) => x !== b);
  if (now === b) {
    now = null;
    if (boards.length) show(boards[0], by); else ui.begin();
  }
  mood();
  ui.drawer.refresh();
  keep();
}

let keeping;
function keep() {
  clearTimeout(keeping);
  keeping = setTimeout(() => {
    host.call('layout', {
      now: now?.id ?? null,
      projects: boards.map((b) => {
        let t = b.tree;
        for (const id of L.ids(b.tree)) if (tiles.get(id)?.kind === 'forming') t = L.remove(t, id);
        return { id: b.id, made: b.made, dir: b.dir, tree: t, focus: b.focus };
      }).filter((p) => p.tree),
    });
  }, 200);
}

// ---------- changes asked for elsewhere ----------
/** The map was rearranged. */
export function rearrange(tree) { now.zoom = null; now.tree = tree; draw(now); keep(); }
export function zoom() { now.zoom = now.zoom ? null : now.focus; draw(now); }

/** To a tile in whichever project it is. */
export function visit(id) {
  const t = tiles.get(id);
  if (!t) return;
  if (t.board !== now) show(t.board);
  setFocus(id);
}

/** An app has another name, icon or version, open or not. */
export function renewApp(app) { apps.set(app.id, { ...apps.get(app.id), ...app }); ui.map.redraw(); ui.drawer.refresh(); }
/** An app was deleted. */
export function forgetApp(id) { for (const b of [...boards]) putAway(id, b); apps.delete(id); ui.drawer.refresh(); }

/** What an agent is doing, as its hooks report it. */
export function agentSays({ id, agent: who, state, forming, ask, note }) {
  const t = tiles.get(id);
  if (!t) return;
  t.agent = state === null ? null : who;
  const watching = now?.focus === id && document.hasFocus();
  if (state === 'done' && t.state !== 'done') ui.face.feel('glad');
  t.note = note;
  const called = (state === 'asking' || state === 'done') && !document.hasFocus();
  if (called) host.call('notify', { id, title: `${ui.nameOf(who)} ${state === 'asking' ? 'needs you' : 'has finished'} in ${t.board.name}`, body: note });
  else if (t.called) host.call('notify', { id });
  t.called = called;
  setState(t, state === 'done' && watching ? 'idle' : state);
  if (forming === 'paused') tiles.get(`f-${id}`)?.body.pause();
  else if (forming) openForming(id, ask);
  else if (forming === false) endForming(id);
  ui.map.redraw();
}
