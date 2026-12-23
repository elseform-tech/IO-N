import * as L from './layout.mjs';
import { ICON, glyphOf, hueOf, icon } from './look.mjs';
import { AppTile } from './tiles/app-tile.mjs';
import { Face } from './brand.mjs';
import { createDrawer } from './panels/drawer.mjs';
import { Forming } from './tiles/forming.mjs';
import { createInbox } from './panels/inbox.mjs';
import { createMap } from './panels/map.mjs';
import { createStatus } from './panels/status.mjs';
import { createSwitcher } from './panels/switcher.mjs';
import { TermTile, scaleText } from './tiles/terminal.mjs';
import { Welcome } from './welcome/welcome.mjs';

const { host } = window;
const $ = (id) => document.getElementById(id);
const stage = $('stage');
const ion = $('ion');
const GAP = 8;

// A project is a folder with a board of tiles. Only one board is on show; the others carry on out of sight.
let boards = []; // { id, dir, name, place, hue, el, tree, focus, zoom, asleep }, the latest used first
let now = null;
const tiles = new Map(); // id -> { id, kind: 'term' | 'app' | 'forming', board, el, edge, body, dir, hue, state }
const apps = new Map(); // every app, open or put away. Its tile in a project is named after both
const seatOf = (id, b) => `${id}@${b.id}`;
const appOf = (tile) => apps.get(tile.split('@')[0]);
const boardOf = (project) => boards.find((b) => b.dir === project);
let stored = {}; // terminals from last time, for projects not visited yet
let agent = 'claude';
let picked = false; // whether that was the user's choice
let home = '';
let mac = false;
let welcome = null;

const AGENT = { shell: 'Terminal' }; // id -> short name; the agents are filled in at the start
let known = [];
const tilde = (d) => (d === home || d.startsWith(`${home}/`) ? `~${d.slice(home.length)}` : d);

// ---------- drawing ----------
const box = () => ({ x: 0, y: 0, w: stage.clientWidth, h: stage.clientHeight });
const place = (el, r) => Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
const isApp = (id) => tiles.get(id)?.kind !== 'term';
const measure = (b) => L.measure(b.tree, box(), GAP);

function draw(b, { still = false } = {}) {
  stage.classList.toggle('still', still);
  const { tiles: rects, seams } = measure(b);
  for (const [id, r] of rects) {
    const t = tiles.get(id);
    t.el.classList.toggle('zoomed', b.zoom === id);
    place(t.el, b.zoom === id ? box() : r);
  }
  b.el.querySelectorAll('.seam').forEach((s) => s.remove());
  if (!b.zoom) for (const s of seams) b.el.append(seam(b, s));
  if (b === now) { shine(); map.update(b.tree); photograph(); }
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
function shine() {
  const r = now?.focus && (now.zoom === now.focus ? box() : measure(now).tiles.get(now.focus));
  ion.classList.toggle('lit', !!r);
  if (!r) { spot = null; return; }
  const to = { x: r.x + 14, y: r.y - 5 };
  const from = spot;
  spot = to;
  ion.style.left = `${to.x}px`;
  ion.style.top = `${to.y}px`;
  const s = stage.getBoundingClientRect();
  face.look(s.x + r.x + r.w / 2, s.y + r.y + r.h / 2);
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
  const t = tiles.get(id);
  if (!t) return;
  const b = t.board;
  const before = b.focus;
  b.focus = id;
  if (b !== now) return; // it will have the focus when its project is next on show
  if (b.zoom && b.zoom !== id) { b.zoom = null; draw(b); }
  dye(t.hue);
  if (t.state === 'done') setState(t, 'idle');
  if (grab) t.body?.focus?.();
  shine();
  map.redraw();
  if (before !== id) keep();
}

const dye = (hue) => document.documentElement.style.setProperty('--h', hue);

function setState(t, state) {
  if (t.state !== state) t.since = Date.now();
  t.state = state;
  t.edge.className = `edge ${state ?? ''}`;
  mood();
  tally();
  status.redraw();
}

/** The face shows the most pressing thing happening in any project. */
function mood() {
  const states = new Set([...tiles.values()].map((t) => t.state));
  face.mood(states.has('asking') ? 'asking' : states.has('working') ? 'working' : document.hasFocus() ? null : 'asleep');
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
    slash: () => known.find((a) => a.id === t.agent)?.slash,
    onAgent(name) { t.agent = name; map.redraw(); status.redraw(); host.call('term:agent', { id: t.id, agent: name }); },
    onDir(dir) { // cd changes the colour of the room
      if (dir === t.dir) return;
      t.dir = dir;
      t.hue = hueOf(dir);
      t.el.style.setProperty('--h', t.hue);
      t.body.tint(t.hue);
      if (now?.focus === t.id) dye(t.hue);
      map.redraw();
      host.call('term:dir', { id: t.id, dir });
    },
  });
}

function fillApp(t, app) {
  t.dir = app.dir;
  t.hue = hueOf(app.dir);
  t.el.style.setProperty('--h', t.hue);
  t.body = new AppTile({ el: t.fill, app, hue: t.hue, home, onClose: () => closeTile(t.id, 'user') });
}

function join(b, id, target, side) {
  b.zoom = null;
  b.tree = b.tree && target ? L.insert(b.tree, target, id, side) : { id };
  place(tiles.get(id).el, measure(b).tiles.get(id)); // it appears in place while the others make room
}

function openTerm({ agent: who, dir, board: b = now }) {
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
function showApp({ app, origin, by = 'agent' }) {
  apps.set(app.id, app);
  const seed = tiles.get(`f-${origin}`);
  const b = tiles.get(origin)?.board ?? boardOf(app.project);
  if (!b) { drawer.refresh(); return; }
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
    face.feel('glad');
  } else if (b) {
    const { tiles: rects } = measure(b);
    const at = L.hostFor(rects, isApp, origin ?? b.focus);
    const t = makeTile(b, id, 'app', app.dir);
    join(b, id, at, at && L.sideFor(rects.get(at)));
    fillApp(t, app);
    draw(b);
    if (!origin) setFocus(id);
  }
  drawer.refresh();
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
  tally();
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

function closeTile(id, by = 'agent') {
  const t = tiles.get(id);
  if (!t) return;
  if (t.kind === 'forming') { endForming(id.slice(2)); return; }
  letGo(t);
  dropTile(id, by);
  drawer.refresh();
}

/** Takes an app off a project, including one not visited yet. */
function putAway(app, b) {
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
const numbered = () => [...boards].sort((a, b) => a.made - b.made);
const keyOf = (b) => { const n = numbered().indexOf(b) + 1; return n > 9 ? '' : `${mac ? '⌘' : 'Ctrl ⇧ '}${n}`; };

function show(b, by = 'user') {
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

function openProject(dir, who = agent) {
  const known = boards.find((b) => b.dir === dir);
  if (known) { show(known); return; }
  const b = makeBoard({ dir });
  boards.push(b);
  openTerm({ agent: who, dir, board: b });
  show(b);
}

function closeBoard(b, by) {
  for (const t of [...tiles.values()].filter((x) => x.board === b)) { tiles.delete(t.id); letGo(t); }
  b.el.remove();
  boards = boards.filter((x) => x !== b);
  if (now === b) {
    now = null;
    if (boards.length) show(boards[0], by); else begin();
  }
  mood();
  drawer.refresh();
  keep();
}

/** The way in: shown when there is no project, or when asked for. */
function begin(who = picked ? agent : null) {
  if (welcome) return;
  putDown();
  if (!now) { document.body.classList.add('empty'); map.update(null); shine(); $('where').textContent = ''; }
  const leave = () => { welcome.dispose(); welcome = null; document.body.classList.remove('welcoming'); if (now) setFocus(now.focus); };
  welcome = new Welcome({
    agent: who, about: known, home, hue: now?.hue ?? 285,
    onDone(dir, who) { setAgent(who); leave(); openProject(dir); face.feel('glad'); },
    onLeave: now && leave,
  });
  if (!now) dye(285);
  document.body.classList.add('welcoming');
  document.body.append(welcome.el);
}

// ---------- pictures of apps ----------
// Everything else can be drawn at will, but an app is sandboxed, so its preview is a picture of the window.
const pause = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** Keeps the pictures recent, so a project left by any route still has them. Only while nothing covers the board. */
let photo;
let lastPhoto = 0;
function photograph(after = 700) {
  clearTimeout(photo);
  photo = setTimeout(() => { if (!switcher.busy && !welcome && !document.querySelector('.sheet[open]') && !$('map').classList.contains('open')) ready(() => null, 1500); }, after);
}

/** Resolves once it is safe to cover the board. `cover` says what is covering it, if this ran late. */
async function ready(cover, patience = 120) {
  const seen = !now || welcome ? [] : L.ids(now.tree).map((id) => tiles.get(id)).filter((t) => t.kind === 'app' && (!now.zoom || now.zoom === t.id));
  if (!seen.length) return;
  const rects = seen.map((t) => t.el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }));
  let late = false;
  const taken = host.call('shoot').then(async (id) => {
    const over = late ? cover() : null;
    if (late && !over) return;
    const urls = await host.call('shots', { id, width: innerWidth, rects });
    await Promise.all(urls.map(async (url, i) => {
      const r = rects[i];
      if (over && r.x < over.right + 20 && r.x + r.w > over.left - 20 && r.y < over.bottom + 20) return;
      const image = new Image();
      image.src = url;
      await image.decode();
      seen[i].shot = image;
    }));
    map.repaint();
  }).catch(() => {});
  await Promise.race([taken, pause(patience).then(() => { late = true; })]);
}

// ---------- top edge ----------
const face = new Face(26);
$('brand').append(face.el);
$('here').prepend(icon(ICON.folder, 16));
$('here').onclick = () => switcher.open();
$('brand').onclick = () => { if (now && !welcome) inbox.open(); else face.feel('glad'); };

/** What a preview needs to know about a tile, whether or not its project has been visited yet. */
function describe(id, b = now) {
  const t = tiles.get(id);
  const app = appOf(id);
  const dir = t?.dir ?? stored[id]?.dir ?? b.dir;
  const who = t ? t.agent : stored[id]?.agent;
  const glyph = app ? glyphOf(app) : ICON[who ?? 'shell'];
  return { on: b.focus === id, state: t?.state, hue: t?.hue ?? hueOf(dir), name: app?.title ?? `${AGENT[who ?? 'shell']} ${dir}`, tile: t ? Object.assign(t, { glyph }) : { kind: 'asleep', glyph } };
}

const map = createMap($('map'), {
  stage, describe, ready,
  focus(id) { setFocus(id); map.shrink(); },
  close: (id) => closeTile(id, 'user'),
  commit(next) { now.zoom = null; now.tree = next; draw(now); keep(); },
});

const drawer = createDrawer($('drawer'), {
  ask: () => known.find((a) => a.id === agent)?.ask ?? '/ion',
  list: () => [...apps.values()].map((a) => ({ ...a, shown: !!now && L.ids(now.tree).includes(seatOf(a.id, now)) })),
  // It opens in the project on show, unless it is about another one.
  async open(id) {
    const app = apps.get(id);
    if (app.only && app.home !== now.dir && await host.call('isdir', { dir: app.home })) openProject(app.home);
    if (tiles.has(seatOf(id, now))) setFocus(seatOf(id, now)); else host.call('app:open', { id, project: now.dir, by: 'user' });
  },
  versions: (id) => host.call('app:versions', { id }),
  revert: (id, n) => host.call('app:revert', { id, n }),
  remove: (id) => host.call('app:delete', { id }),
  onArm: (armed) => { if (armed) face.feel('worried', 4000); else face.feel(null, 0); },
  onClose() { if (now) setFocus(now.focus); },
});

const status = createStatus($('status'), $('agents'), {
  check: () => host.call('agents:check'),
  update: (id) => host.call('agents:update', { id }),
  add: (id) => host.call('agents:add', { id }),
  setup: (id) => begin(id),
  tiles: () => [...tiles.values()].filter((t) => t.kind === 'term'),
  onClose() { if (now && !welcome) setFocus(now.focus); },
});
const inbox = createInbox($('inbox'), $('brand'), {
  waiting: () => [...tiles.values()].filter((t) => t.state === 'asking' || t.state === 'done')
    .map((t) => ({ id: t.id, state: t.state, agent: t.agent, note: t.note, since: t.since, project: t.board.name, hue: t.board.hue }))
    .sort((a, b) => (b.state === 'asking') - (a.state === 'asking') || a.since - b.since),
  body: (id) => tiles.get(id)?.body,
  go: visit,
  read(id) { const t = tiles.get(id); if (t?.state === 'done') setState(t, 'idle'); },
  onQuiet: (quiet) => host.call('quiet', { quiet }),
  onClose() { if (now && !welcome) setFocus(now.focus); },
});
let counted = 0;
function tally() {
  const n = inbox.draw().length;
  if (n !== counted) host.call('waiting', { count: counted = n });
}
/** To a tile in whichever project it is. */
function visit(id) {
  const t = tiles.get(id);
  if (!t || welcome) return;
  if (t.board !== now) show(t.board);
  setFocus(id);
}
const putDown = () => { drawer.close(); status.close(); inbox.close(); };

const switcher = createSwitcher({
  stage, ready, show, describe,
  boards: () => boards,
  numbered,
  keyOf,
  now: () => now,
  dye: (b) => dye(b.hue),
  async add() { const dir = await host.call('folder'); if (dir) openProject(dir); return !!dir; },
  remove: closeBoard,
  onArm: (armed) => { if (armed) face.feel('worried', 4000); else face.feel(null, 0); },
});

function setAgent(id) {
  agent = id ?? 'claude';
  picked = !!id;
}
/** Starts this agent, which New Agent (Cmd+N) then repeats. One that is not here yet is set up first. */
function launch(id) {
  if (status.missing(id)) { begin(id); return; }
  setAgent(id);
  host.call('agent', { id });
  openTerm({ agent: id });
}
for (const [id, d, act] of [
  ['agents', ICON.agents, () => status.open()],
  ['apps', ICON.apps, () => drawer.open()],
  ['new-shell', ICON.shell, () => openTerm({ agent: null })],
  ['projects', ICON.projects, () => switcher.open()],
]) {
  $(id).append(icon(d));
  $(id).onclick = act;
  $(id).title = $(id).ariaLabel;
}
/** A button for each agent, left of the plain terminal's. */
function agentButtons() {
  document.documentElement.style.setProperty('--tools', known.length + 2);
  for (const a of known) {
    AGENT[a.id] = a.short;
    const b = Object.assign(document.createElement('button'), { id: `new-${a.id}`, ariaLabel: `New ${a.short}`, title: `New ${a.short}`, onclick: () => launch(a.id) });
    b.append(icon(ICON[a.id]));
    $('new-shell').before(b);
  }
}

// ---------- events ----------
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

host.on('do', (what) => {
  if (what === 'larger' || what === 'smaller') { scaleText(what === 'larger' ? 1 : -1); return; }
  if (what === 'close' && welcome) { if (now) welcome.onLeave(); else host.call('quit'); return; }
  if (what === 'projects' && switcher.busy) { switcher.open(1); return; }
  if (welcome || !now || switcher.busy) return;
  const sheet = { apps: drawer, agents: status, inbox }[what];
  if (sheet) { for (const x of [drawer, status, inbox]) if (x !== sheet) x.close(); sheet.open(); return; }
  putDown();
  if (what === 'agent' || what === 'shell') openTerm({ agent: what === 'agent' ? agent : null });
  else if (what === 'welcome') begin();
  else if (what === 'projects') switcher.open();
  else if (what === 'close') closeTile(now.focus, 'user');
  else if (what === 'zoom') { now.zoom = now.zoom ? null : now.focus; draw(now); }
  else { const n = L.neighbour(measure(now).tiles, now.focus, what); if (n) setFocus(n); }
});
host.on('project', ({ dir }) => {
  if (welcome) welcome.go(dir); else if (!switcher.busy) { putDown(); openProject(dir); }
});
host.on('visit', ({ id }) => { putDown(); visit(id); });
host.on('goto', (i) => {
  const b = numbered()[i];
  if (!b || !now || welcome) return;
  putDown();
  switcher.go(b);
});
host.on('agents', (all) => { status.heard(all); welcome?.heard(all); });
host.on('switch', (what) => {
  if (welcome || !now) return;
  putDown();
  if (what === 'land') switcher.land(); else switcher.open(what === 'next' ? 1 : -1);
});
host.on('agent', ({ id, agent: who, state, forming, ask, note }) => {
  const t = tiles.get(id);
  if (!t) return;
  t.agent = state === null ? null : who;
  const watching = now?.focus === id && document.hasFocus();
  if (state === 'done' && t.state !== 'done') face.feel('glad');
  t.note = note;
  const called = (state === 'asking' || state === 'done') && !document.hasFocus();
  if (called) host.call('notify', { id, title: `${AGENT[who]} ${state === 'asking' ? 'needs you' : 'has finished'} in ${t.board.name}`, body: note });
  else if (t.called) host.call('notify', { id });
  t.called = called;
  setState(t, state === 'done' && watching ? 'idle' : state);
  if (forming === 'paused') tiles.get(`f-${id}`)?.body.pause();
  else if (forming) openForming(id, ask);
  else if (forming === false) endForming(id);
  map.redraw();
});
host.on('term:data', ({ id, data }) => { if (tiles.has(id)) tiles.get(id).body?.write(data); else welcome?.write(id, data); });
host.on('term:exit', ({ id, code }) => { if (tiles.has(id)) closeTile(id); else welcome?.ended(id, code); });
host.on('app:show', showApp);
host.on('app:face', ({ app }) => { apps.set(app.id, { ...apps.get(app.id), ...app }); map.redraw(); drawer.refresh(); });
host.on('app:hide', ({ id, project }) => { const b = boardOf(project); if (b) putAway(id, b); });
host.on('app:gone', ({ id }) => { for (const b of [...boards]) putAway(id, b); apps.delete(id); drawer.refresh(); });
host.on('feed', (msg) => {
  const b = boardOf(msg.project);
  const t = b && tiles.get(seatOf(msg.appId, b));
  t?.body?.feed(msg);
  if (t?.board === now && now && performance.now() - lastPhoto > 8000) { lastPhoto = performance.now(); photograph(400); }
});

addEventListener('message', (e) => {
  const t = [...tiles.values()].find((x) => x.kind === 'app' && x.body?.frame.contentWindow === e.source);
  if (!t || !e.data) return;
  if (e.data.type === 'focus') { if (now?.focus !== t.id) setFocus(t.id, { grab: false }); } else t.body.message(e.data);
});
addEventListener('resize', () => { if (now) draw(now, { still: true }); });
addEventListener('focus', mood);
addEventListener('blur', () => setTimeout(mood)); // a moment later, as a frame taking the focus also blurs this page
addEventListener('keydown', (e) => { if (e.key === 'Tab' && e.ctrlKey) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());

// ---------- start ----------
await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 13px "Commit Mono"`)));
const start = await host.call('init');
known = start.agents;
agentButtons();
home = start.home;
mac = start.mac;
inbox.quiet = start.quiet;
stored = start.terms;
start.apps.forEach((a) => apps.set(a.id, a));
setAgent(start.agent);
for (const [i, p] of start.projects.entries()) {
  let { tree } = p;
  for (const id of L.ids(tree)) if (!(stored[id] || appOf(id))) tree = L.remove(tree, id);
  if (tree) boards.push(makeBoard({ made: i, ...p, tree }));
}
if (start.first) openProject(start.first.dir, start.first.agent);
else if (boards.length) show(boards.find((b) => b.id === start.now) ?? boards[0]);
else begin();
// Only ever a look: updating is the user's to start.
setTimeout(status.look, 3000);
setInterval(status.look, 6 * 3600_000);
