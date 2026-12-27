// The window: its top edge, the panels, and what reaches it from the main process. The board itself is in board.mjs.
import * as B from './board.mjs';
import { Face } from './brand.mjs';
import { candidates, createCourier } from './courier.mjs';
import * as L from './layout.mjs';
import { ICON, glyphOf, hueOf, icon } from './look.mjs';
import { createDrawer } from './panels/drawer.mjs';
import { createInbox } from './panels/inbox.mjs';
import { createMap } from './panels/map.mjs';
import { createStatus } from './panels/status.mjs';
import { createUpdate } from './panels/update.mjs';
import { createSwitcher } from './panels/switcher.mjs';
import { createPreviews } from './previews.mjs';
import { agentSays } from './says.mjs';
import { createThreads } from './threads.mjs';
import { scaleText } from './tiles/terminal.mjs';
import { Welcome } from './welcome/welcome.mjs';

const { host } = window;
const $ = (id) => document.getElementById(id);
const stage = $('stage');

let agent = 'claude';
let picked = false; // whether that was the user's choice
let home = '';
let welcome = null;
const AGENT = { shell: 'Terminal' }; // id -> short name; the agents are filled in at the start
let known = [];
const openProject = (dir, who = agent) => B.openProject(dir, who);

/** The way in: shown when there is no project, or when asked for. */
function begin(who = picked ? agent : null) {
  if (welcome) return;
  putDown();
  if (!B.now) { document.body.classList.add('empty'); map.update(null); B.shine(); $('where').textContent = ''; }
  const leave = () => { welcome.dispose(); welcome = null; document.body.classList.remove('welcoming'); if (B.now) B.setFocus(B.now.focus); };
  welcome = new Welcome({
    agent: who, about: known, version: update.version, home, hue: B.now?.hue ?? 285,
    onDone(dir, who) { setAgent(who); leave(); openProject(dir); face.feel('glad'); },
    onLeave: B.now && leave,
  });
  if (!B.now) B.dye(285);
  document.body.classList.add('welcoming');
  document.body.append(welcome.el);
}

const { ready, photograph, refresh } = createPreviews({
  onShow: () => (!B.now || welcome ? [] : L.ids(B.now.tree).map((id) => B.tiles.get(id)).filter((t) => t.kind === 'app' && (!B.now.zoom || B.now.zoom === t.id))),
  covered: () => switcher.busy || welcome || document.querySelector('.sheet[open]') || $('map').classList.contains('open'),
  repaint: () => map.repaint(),
});

// ---------- top edge ----------
const face = new Face(26);
$('brand').append(face.el);
$('here').prepend(icon(ICON.folder, 16));
$('here').onclick = () => switcher.open();
$('brand').onclick = () => { if (B.now && !welcome) inbox.open(); else face.feel('glad'); };

/** What a preview needs to know about a tile, whether or not its project has been visited yet. */
function describe(id, b = B.now) {
  const t = B.tiles.get(id);
  const app = B.appOf(id);
  const dir = t?.dir ?? B.stored[id]?.dir ?? b.dir;
  const who = t ? t.agent : B.stored[id]?.agent;
  const glyph = app ? glyphOf(app) : ICON[who ?? 'shell'];
  return { on: b.focus === id, state: t?.state, hue: t?.hue ?? hueOf(dir), name: app?.title ?? `${AGENT[who ?? 'shell']} ${dir}`, tile: t ? Object.assign(t, { glyph }) : { kind: 'asleep', glyph } };
}

const map = createMap($('map'), {
  stage, describe, ready,
  focus(id) { B.setFocus(id); map.shrink(); },
  close: (id) => B.closeTile(id, 'user'),
  commit: B.rearrange,
});

const drawer = createDrawer($('drawer'), {
  ask: () => known.find((a) => a.id === agent)?.ask ?? '/ion',
  make: newApp,
  list: () => [...B.apps.values()].filter((a) => !a.blank).map((a) => ({ ...a, shown: !!B.now && L.ids(B.now.tree).includes(B.seatOf(a.id, B.now)) })),
  // It opens in the project on show, unless it is about another one.
  async open(id) {
    const app = B.apps.get(id);
    if (app.only && app.home !== B.now.dir && await host.call('isdir', { dir: app.home })) openProject(app.home);
    if (B.tiles.has(B.seatOf(id, B.now))) B.setFocus(B.seatOf(id, B.now)); else host.call('app:open', { id, project: B.now.dir, by: 'user' });
  },
  versions: (id) => host.call('app:versions', { id }),
  revert: (id, n) => host.call('app:revert', { id, n }),
  remove: (id) => host.call('app:delete', { id }),
  onArm: (armed) => { if (armed) face.feel('worried', 4000); else face.feel(null, 0); },
  onClose() { if (B.now) B.setFocus(B.now.focus); },
});

const update = createUpdate($('update'), {
  call: (what) => host.call(what),
  busy: () => [...B.tiles.values()].filter((t) => runs(t) && (t.state === 'working' || t.state === 'asking')).length,
  onChange: () => status.redraw(),
});
const status = createStatus($('status'), $('agents'), {
  check: () => host.call('agents:check'),
  update: (id) => host.call('agents:update', { id }),
  add: (id) => host.call('agents:add', { id }),
  setup: (id) => begin(id),
  ion: { row: update.row, check: () => host.call('ion', { check: true }).then(update.heard) },
  tiles: () => [...B.tiles.values()].filter(runs),
  onClose() { if (B.now && !welcome) B.setFocus(B.now.focus); },
});
const inbox = createInbox($('inbox'), $('brand'), {
  waiting: () => [...B.tiles.values()].filter((t) => t.state === 'asking' || t.state === 'done')
    .map((t) => ({ id: t.id, state: t.state, agent: t.agent, note: t.note, since: t.since, project: t.board.name, hue: t.board.hue }))
    .sort((a, b) => (b.state === 'asking') - (a.state === 'asking') || a.since - b.since),
  body: (id) => B.tiles.get(id)?.body,
  go: visit,
  read(id) { const t = B.tiles.get(id); if (t?.state === 'done') B.setState(t, 'idle'); },
  onQuiet: (quiet) => host.call('quiet', { quiet }),
  onClose() { if (B.now && !welcome) B.setFocus(B.now.focus); },
});
let counted = 0;
function tally() {
  const n = inbox.draw().length;
  if (n !== counted) host.call('waiting', { count: counted = n });
}
function visit(id) {
  if (welcome) return;
  const { seat } = B.tiles.get(id) ?? {}; // the thread of an app is on that app's tile
  B.visit(seat ?? id);
  if (seat) B.tiles.get(seat)?.body.change.open();
}
const runs = (t) => t.kind === 'term' || t.kind === 'thread';
const putDown = () => { drawer.close(); status.close(); inbox.close(); };

const switcher = createSwitcher({
  stage, ready, describe,
  show: B.show,
  boards: () => B.boards,
  numbered: B.numbered,
  keyOf: B.keyOf,
  now: () => B.now,
  dye: (b) => B.dye(b.hue),
  async add() { setTimeout(begin); return true; }, // once the row has gone
  remove: B.closeBoard,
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
  B.openTerm({ agent: id });
}
/** A tile that asks what the app is to be. */
function newApp() {
  if (known.every((a) => status.missing(a.id))) begin(); else host.call('app:new', { project: B.now.dir });
}
for (const [id, d, act] of [
  ['agents', ICON.agents, () => status.open()],
  ['apps', ICON.apps, () => drawer.open()],
  ['new-shell', ICON.shell, () => B.openTerm({ agent: null })],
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

// ---------- asking an agent to change an app ----------
const makers = new Map(); // app -> the terminal whose agent last worked on it, as far as is known since Ion started
const courier = createCourier({ tiles: B.tiles, told: (from, letter) => B.tiles.get(from).body?.change.told(letter) });
const threads = createThreads({ board: B, running: (id) => known.find((a) => a.id === id), told: (seat, letter) => B.tiles.get(seat)?.body?.change.told(letter, 'own'), counted: tally });
B.connect({ map, drawer, status, face, photograph, tally, begin, agentOf: (id) => known.find((a) => a.id === id), nameOf: (id) => AGENT[id], change });

/** The app's own thread, with each agent there is: the one it was last with first, then the one used last. */
function ownAgents(app) {
  const at = threads.of(app);
  const busy = threads.busy(app);
  const first = threads.agentOf(app) ?? agent;
  return known.filter((a) => !status.missing(a.id)).sort((a, b) => (b.id === first) - (a.id === first))
    .map((a) => ({ own: true, agent: a.id, name: `${a.short}, for this app`, live: at?.agent === a.id, barred: busy && at.agent !== a.id }));
}
/** The agents in the project, numbered as they were opened if there are several of a kind. */
function tileAgents(t, app) {
  const here = candidates(B.tiles.values(), t.board, makers.get(app));
  const alike = (a) => [...B.tiles.values()].filter((x) => here.includes(x) && x.agent === a.agent);
  return here.map((a) => ({ id: a.id, agent: a.agent, name: `${AGENT[a.agent]}${alike(a).length > 1 ? ` ${alike(a).indexOf(a) + 1}` : ''}, in its tile` }));
}
/** What the face on an app's tile can do. */
function change(t) {
  const app = B.appOf(t.id).id;
  return {
    agents: () => [...ownAgents(app), ...(B.apps.get(app).blank ? [] : tileAgents(t, app))],
    // The app is named by its id, which Ion made. Its title is an agent's words, and would be sent as if they were the user's.
    send(to, text) { if (to.own) threads.begin(app, t, to.agent, text); else courier.send(t.id, to.id, `About the Ion app ${app}: ${text}`); },
    recall: () => courier.recall(t.id),
    bring: () => threads.bring(app, t),
    aim: (id) => B.tiles.forEach((x) => x.el.classList.toggle('aimed', x.id === id)),
    visit,
    nameOf: (id) => AGENT[id],
    closed: () => threads.leave(t.id),
  };
}
host.on('change', () => { if (B.now && !welcome && !switcher.busy) { putDown(); B.tiles.get(B.now.focus)?.body?.change?.press(); } });


// ---------- events ----------
const ACTS = {
  agent() { if (agent === 'shell') B.openTerm({ agent: null }); else launch(agent); },
  shell: () => B.openTerm({ agent: null }),
  app: newApp,
  welcome: () => begin(),
  projects: () => switcher.open(),
  close: () => B.closeTile(B.now.focus, 'user'),
  zoom: B.zoom,
};
host.on('do', (what) => {
  if (what === 'larger' || what === 'smaller') { scaleText(what === 'larger' ? 1 : -1); return; }
  if (what === 'close' && welcome) { if (B.now) welcome.onLeave(); else host.call('quit'); return; }
  if (what === 'projects' && switcher.busy) { switcher.open(1); return; }
  if (welcome || !B.now || switcher.busy) return;
  const sheet = { apps: drawer, agents: status, inbox }[what];
  if (sheet) { for (const x of [drawer, status, inbox]) if (x !== sheet) x.close(); sheet.open(); return; }
  putDown();
  if (ACTS[what]) ACTS[what](); else { const n = L.neighbour(B.measure(B.now).tiles, B.now.focus, what); if (n) B.setFocus(n); }
});
function visitFolder({ dir }) {
  if (!welcome && switcher.busy) return;
  // With its agent gone, the folder waits in Getting Started until there is one again.
  if (!welcome && status.missing(agent) && !B.boards.some((b) => b.dir === dir)) begin(agent);
  if (welcome) { welcome.go(dir); return; }
  putDown();
  openProject(dir);
}
host.on('project', visitFolder);
host.on('visit', ({ id }) => { putDown(); visit(id); });
host.on('goto', (i) => {
  const b = B.numbered()[i];
  if (!b || !B.now || welcome) return;
  putDown();
  switcher.go(b);
});
host.on('ion', update.heard);
host.on('agents', (all) => { status.heard(all); welcome?.heard(all); });
host.on('switch', (what) => {
  if (welcome || !B.now) return;
  putDown();
  if (what === 'land') switcher.land(); else switcher.open(what === 'next' ? 1 : -1);
});
host.on('agent', (said) => { agentSays(said, { face, map, nameOf: (id) => AGENT[id] }); threads.heard(said); });
host.on('term:data', ({ id, data }) => { if (B.tiles.has(id)) B.tiles.get(id).body?.write(data); else welcome?.write(id, data); });
host.on('term:exit', ({ id, code }) => { if (B.tiles.get(id)?.kind === 'thread') threads.ended(id); else if (B.tiles.has(id)) B.closeTile(id); else welcome?.ended(id, code); });
host.on('app:show', (shown) => { if (shown.origin) makers.set(shown.app.id, shown.origin); B.showApp(shown); });
host.on('app:face', ({ app }) => B.renewApp(app));
host.on('app:hide', ({ id, project }) => { const b = B.boardOf(project); if (b) B.putAway(id, b); });
host.on('app:gone', ({ id }) => B.forgetApp(id));
host.on('feed', (msg) => {
  const b = B.boardOf(msg.project);
  const t = b && B.tiles.get(B.seatOf(msg.appId, b));
  t?.body?.feed(msg);
  if (t && t.board === B.now) refresh();
});

addEventListener('message', (e) => {
  const t = [...B.tiles.values()].find((x) => x.kind === 'app' && x.body?.frame.contentWindow === e.source);
  if (!t || !e.data) return;
  if (e.data.type === 'focus') { if (B.now?.focus !== t.id) B.setFocus(t.id, { grab: false }); } else t.body.message(e.data);
});
addEventListener('resize', () => { if (B.now) B.draw(B.now, { still: true }); });
addEventListener('focus', B.mood);
addEventListener('blur', () => setTimeout(B.mood)); // a moment later, as a frame taking the focus also blurs this page
addEventListener('keydown', (e) => { if (e.key === 'Tab' && e.ctrlKey) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => e.preventDefault());

// ---------- start ----------
await Promise.all([400, 700].map((w) => document.fonts.load(`${w} 13px "Commit Mono"`)));
const start = await host.call('init');
update.heard(await host.call('ion'));
known = start.agents;
agentButtons();
({ home } = start);
document.documentElement.classList.toggle('linux', !start.mac);
inbox.quiet = start.quiet;
setAgent(start.agent);
threads.restore(start.threads);
B.restore(start);
if (start.first) openProject(start.first.dir, start.first.agent);
else if (B.boards.length) B.show(B.boards.find((b) => b.id === start.now) ?? B.boards[0]);
else begin();
if (start.asked) visitFolder({ dir: start.asked });
// Projects are back, but every agent may have been removed since. Their terminals still work, so this can be left.
const back = !welcome && !start.first;
host.call('agents', {}).then((found) => {
  status.heard(found);
  if (back && agent !== 'shell' && !found.some((a) => a.installed)) begin(agent);
});
// Only ever a look: updating is the user's to start.
setTimeout(status.look, 3000);
setInterval(status.look, 6 * 3600_000);
