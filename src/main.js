// Ion's main process: the window, the menu, and the wiring between terminals, apps and Claude.
const { app, BrowserWindow, dialog, ipcMain, Menu, Notification, protocol, safeStorage, session, shell, systemPreferences } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Agents, AGENTS, face } = require('./agents.js');
const { openKeys } = require('./keys.js');
const { Apps } = require('./apps.js');
const { openBridge } = require('./bridge.js');
const { Terminals, isDir, pickShell } = require('./terminals.js');

const mac = process.platform === 'darwin';
app.setPath('userData', process.env.ION_DATA || path.join(app.getPath('appData'), 'ion-workspace'));
// Ion brings its own layout back. After a crash or force quit, macOS would otherwise hold the app at a
// "reopen windows?" question before anything is on screen.
if (mac) systemPreferences.setUserDefault('ApplePersistenceIgnoreState', 'boolean', true);
// Tests open many windows; they must never take the keyboard from whoever is using the computer.
const background = !!process.env.ION_BACKGROUND;
if (background && mac) app.setActivationPolicy('accessory');
if (background) app.commandLine.appendSwitch('use-mock-keychain'); // tests leave the real one alone
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { win?.show(); win?.focus(); });

const dataDir = app.getPath('userData');
const stateFile = path.join(dataDir, 'state.json');
let state = { projects: [], now: null, agent: null, folders: [], terms: {}, bounds: null, quiet: false };
try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; } catch { /* first run */ }
// Before projects there was one board, and Claude was the only agent.
for (const t of Object.values(state.terms)) if (t.claude !== undefined) { t.agent = t.claude ? 'claude' : null; delete t.claude; }
if (state.tree) {
  const dir = state.terms[state.focus]?.dir ?? state.folders[0] ?? os.homedir();
  state.projects = [{ id: 'p-first', dir, tree: state.tree, focus: state.focus }];
  Object.assign(state, { now: 'p-first', agent: 'claude' });
}
delete state.tree;
delete state.focus;
// An agent Ion no longer offers leaves a plain terminal behind.
const offered = (id) => (Object.hasOwn(AGENTS, id ?? '') ? id : null);
for (const t of Object.values(state.terms)) t.agent = offered(t.agent);
if (state.agent !== 'shell') state.agent = offered(state.agent);

protocol.registerSchemesAsPrivileged([
  { scheme: 'ion-ui', privileges: { standard: true, secure: true } },
  { scheme: 'ion-app', privileges: { standard: true, secure: true } },
]);

let win;
let quitting = false;
const send = (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };

// ---------- state ----------
let saving;
const leaves = (t) => (t?.id ? [t.id] : t ? [...leaves(t.a), ...leaves(t.b)] : []);
function writeState() {
  clearTimeout(saving);
  // Terminals in projects not yet visited have not started, so keep what is known about them.
  const kept = new Set(state.projects.flatMap((p) => leaves(p.tree)));
  state.terms = { ...Object.fromEntries(Object.entries(state.terms).filter(([id]) => kept.has(id))), ...terminals.snapshot() };
  fs.writeFileSync(stateFile, JSON.stringify(state));
}
function save() {
  if (quitting) return;
  clearTimeout(saving);
  saving = setTimeout(writeState, 300);
}
function remember(dir) {
  state.folders = [dir, ...state.folders.filter((d) => d !== dir)].slice(0, 9);
  save();
}

// ---------- parts ----------
const agents = new Agents(pickShell(), (all) => send('agents', all), dataDir);
const apps = new Apps({ dir: dataDir, send, env: () => agents.env, keys: openKeys(dataDir, safeStorage) });
const bridge = openBridge({
  onHook: (tile, event, agent) => terminals.hook(tile, event, agent),
  onCall(method, params, tile) {
    const dir = isDir(params.dir) ? params.dir : os.homedir();
    const project = projectOf(tile) ?? dir;
    const told = (a) => apps.describe(a, project);
    switch (method) {
      case 'create_ion_app': return told(apps.create({ ...params, dir, project, origin: tile }));
      case 'update_ion_app': return told(apps.update({ ...params, project, origin: tile }));
      case 'open_ion_app': {
        const a = apps.need(params.id);
        if (a.only && a.home !== project) throw new Error(`This app belongs to ${a.home}. For one like it here, read it with get_ion_app and create another.`);
        if (!apps.place(a, project).open) apps.open(a, tile, 'agent', project);
        return told(a);
      }
      case 'close_ion_app': { const a = apps.need(params.id); send('app:hide', { id: a.id, project }); return told(a); }
      case 'get_ion_app': { const a = apps.need(params.id); return { ...told(a), glyph: a.glyph, html: a.html }; }
      default: return [...apps.all.values()].map(told);
    }
  },
});
const terminals = new Terminals({ send, env: bridge.env, changed: save });

/** The folder of the project a tile is in, or of the one on show. */
function projectOf(tile) {
  const p = state.projects.find((x) => leaves(x.tree).includes(tile)) ?? state.projects.find((x) => x.id === state.now);
  return p?.dir;
}

// An app had one tile, named after it, before it could be in several projects.
const renamed = (p, t) => (!t ? t : t.id ? { ...t, id: apps.all.has(t.id) ? `${t.id}@${p.id}` : t.id } : { ...t, a: renamed(p, t.a), b: renamed(p, t.b) });
for (const p of state.projects) Object.assign(p, { tree: renamed(p, p.tree), focus: apps.all.has(p.focus) ? `${p.focus}@${p.id}` : p.focus });

// ---------- calls from the window ----------
function on(channel, fn) {
  ipcMain.handle(channel, (event, arg) => {
    if (event.senderFrame !== win.webContents.mainFrame) throw new Error('blocked');
    return fn(arg);
  });
}

const tilde = (d) => (d === os.homedir() || d.startsWith(`${os.homedir()}/`) ? d.replace(os.homedir(), '~') : d);

async function pickFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return canceled ? null : filePaths[0];
}
async function openFolder() {
  const dir = await pickFolder();
  if (dir) send('project', { dir });
}

on('init', () => {
  const dir = process.env.ION_DIR;
  // A folder given from outside opens straight away; otherwise a first run begins at the welcome screen.
  const first = !state.projects.length && isDir(dir) ? { dir, agent: process.env.ION_FIRST_TILE === 'shell' ? null : state.agent ?? 'claude' } : null;
  return { agents: Object.entries(AGENTS).map(face), home: os.homedir(), mac, quiet: state.quiet, first, agent: state.agent, projects: state.projects, now: state.now, terms: state.terms, apps: [...apps.all.values()].map((a) => apps.face(a)) };
});
on('layout', ({ projects, now }) => {
  Object.assign(state, { projects, now });
  save();
  if (named() !== listed) Menu.setApplicationMenu(menu());
});
on('agents', async ({ fresh }) => { if (fresh) await agents.refresh(); return agents.list(); });
on('agents:check', () => agents.check());
on('agents:add', ({ id }) => agents.add(id));
on('agents:update', ({ id }) => agents.update(id));
on('agent', ({ id }) => { state.agent = id === 'shell' || Object.hasOwn(AGENTS, id) ? id : state.agent; save(); });
on('folder', pickFolder);
on('recent', () => state.folders.filter(isDir));
on('isdir', ({ dir }) => isDir(dir));
on('term:start', async (t) => {
  const PATH = t.install && [...await agents.dirs(), process.env.PATH].join(path.delimiter);
  terminals.start({ ...t, PATH });
  if (!t.install) remember(terminals.all.get(t.id).dir);
});
on('term:write', ({ id, data }) => terminals.write(id, data));
on('term:resize', ({ id, cols, rows }) => terminals.resize(id, cols, rows));
on('term:dir', ({ id, dir }) => terminals.moved(id, dir));
on('term:agent', ({ id, agent }) => terminals.ran(id, agent));
on('term:formed', ({ id }) => terminals.formed(id));
on('term:close', ({ id }) => { terminals.close(id); save(); });
on('app:open', ({ id, project, by }) => apps.open(apps.need(id), undefined, ['user', 'agent'].includes(by) ? by : 'restore', project));
on('app:close', ({ id, project }) => { const a = apps.all.get(id); if (a) apps.close(a, project); });
on('app:versions', ({ id }) => apps.versions(apps.need(id)));
on('app:revert', ({ id, n }) => apps.revert(apps.need(id), n));
on('app:approve', ({ id, project, hash, keys }) => apps.approve(apps.need(id), hash, keys, project));
// Errors are passed back as they are: thrown here, they would gain a prefix that means nothing to the app.
on('app:ask', async ({ id, project, pass, what, params }) => { try { return { value: await apps.ask(apps.need(id), pass, what, params, project) }; } catch (e) { return { error: e.message }; } });
on('app:error', ({ id, project, message }) => apps.report(apps.need(id), message, project));
on('app:delete', ({ id }) => apps.discard(apps.need(id)));
let asking = false;
const hushed = new Map();
on('app:link', async ({ id, url }) => {
  const a = apps.need(id);
  if (asking || Date.now() < (hushed.get(id) ?? 0) || !/^https:\/\//.test(url)) return;
  asking = true;
  try {
    const { response } = await dialog.showMessageBox(win, { message: `Open this link from ${a.title}?`, detail: new URL(url).href, buttons: ['Open', 'Cancel'], defaultId: 1, cancelId: 1 });
    if (response === 0) await shell.openExternal(new URL(url).href);
    else hushed.set(id, Date.now() + 30_000); // after a no, that app cannot ask again for a while
  } finally { asking = false; }
});
on('link', ({ url }) => { if (/^https?:\/\//.test(url)) return shell.openExternal(new URL(url).href); });
// Pictures of app tiles, in two steps: the first returns the moment the window has been read,
// so whatever wants to cover it can start moving; the slow part, encoding, comes second.
const shots = new Map();
let shot = 0;
on('shoot', async () => {
  const id = ++shot;
  shots.set(id, await win.webContents.capturePage());
  setTimeout(() => shots.delete(id), 5000);
  return id;
});
on('shots', ({ id, width, rects }) => {
  const image = shots.get(id);
  shots.delete(id);
  if (!image) return [];
  const size = image.getSize();
  const k = size.width / width;
  return rects.map((r) => {
    const x = Math.max(0, Math.round(r.x * k));
    const y = Math.max(0, Math.round(r.y * k));
    const part = image.crop({ x, y, width: Math.min(size.width - x, Math.round(r.w * k)), height: Math.min(size.height - y, Math.round(r.h * k)) });
    const small = part.getSize().width > 900 ? part.resize({ width: 900 }) : part;
    return `data:image/jpeg;base64,${small.toJPEG(85).toString('base64')}`;
  });
});
on('quit', () => win.close());
// One notification per tile, taken back once it no longer holds. Pressing it goes to the tile.
const notices = new Map();
on('notify', ({ id, title, body }) => {
  notices.get(id)?.close();
  notices.delete(id);
  if (!title || state.quiet || !Notification.isSupported()) return;
  const n = new Notification({ title: String(title).slice(0, 120), body: String(body ?? '').slice(0, 200), silent: false });
  n.on('click', () => { win.show(); win.focus(); send('visit', { id }); });
  notices.set(id, n);
  n.show();
});
on('waiting', ({ count }) => { if (!background) app.setBadgeCount(count); });
on('quiet', ({ quiet }) => { state.quiet = !!quiet; save(); });

// ---------- window ----------
const UI = path.join(__dirname, 'ui');
const packageDir = (name) => path.dirname(require.resolve(`${name}/package.json`));
const VENDOR = {
  'xterm.mjs': [packageDir('@xterm/xterm'), 'lib/xterm.mjs'], 'xterm.css': [packageDir('@xterm/xterm'), 'css/xterm.css'],
  'fit.mjs': [packageDir('@xterm/addon-fit'), 'lib/addon-fit.mjs'], 'webgl.mjs': [packageDir('@xterm/addon-webgl'), 'lib/addon-webgl.mjs'],
  'links.mjs': [packageDir('@xterm/addon-web-links'), 'lib/addon-web-links.mjs'],
  '400.woff2': [packageDir('@fontsource/commit-mono'), 'files/commit-mono-latin-400-normal.woff2'],
  '700.woff2': [packageDir('@fontsource/commit-mono'), 'files/commit-mono-latin-700-normal.woff2'],
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.mjs': 'text/javascript', '.woff2': 'font/woff2' };
const UI_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src data: blob:; frame-src ion-app:";

function serveUI(req) {
  const name = new URL(req.url).pathname.slice(1) || 'index.html';
  const file = name.startsWith('vendor/')
    ? Object.hasOwn(VENDOR, name.slice(7)) && path.join(...VENDOR[name.slice(7)])
    : /^[\w-]+\.(html|css|mjs)$/.test(name) && path.join(UI, name);
  if (!file || !fs.existsSync(file)) return new Response('', { status: 404 });
  return new Response(fs.readFileSync(file), { headers: { 'content-type': TYPES[path.extname(file)], 'content-security-policy': UI_CSP } });
}

/** Projects in the order they were opened, which is what their number keys follow. */
const numbered = () => [...state.projects].sort((a, b) => (a.made ?? 0) - (b.made ?? 0)).slice(0, 9).map((p) => (p.dir === os.homedir() ? '~' : path.basename(p.dir) || p.dir));
const named = () => numbered().join('\n');
let listed = '';

function menu() {
  listed = named();
  // On Linux, plain Ctrl belongs to the shell, so Ion's keys add Shift.
  const key = (k) => (mac ? `Cmd+${k}` : `Ctrl+Shift+${k}`);
  const act = (label, accelerator, action) => ({ label, accelerator, click: () => send('do', action) });
  return Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      act('New Agent', key('N'), 'agent'), act('New Terminal', key('T'), 'shell'),
      { label: 'Open Folder…', accelerator: key('O'), click: openFolder },
      act('Apps', key('E'), 'apps'), act('Inbox', key('J'), 'inbox'), act('Agents', key('I'), 'agents'),
      { type: 'separator' }, act('Getting Started…', undefined, 'welcome'),
      { type: 'separator' }, act('Close Tile', key('W'), 'close'),
      ...(mac ? [] : [{ role: 'quit', accelerator: 'Ctrl+Shift+Q' }]),
    ] },
    { label: 'Edit', submenu: [
      { role: 'copy', accelerator: key('C') }, { role: 'paste', accelerator: key('V') },
      { role: 'selectAll', accelerator: key('A') },
    ] },
    { label: 'Project', submenu: [
      act('Switch Project', key('P'), 'projects'),
      { label: `Quick Switch: hold ${mac ? '⌃' : 'Ctrl'}, tap ${mac ? '⇥' : 'Tab'}`, enabled: false },
      { type: 'separator' },
      ...numbered().map((name, i) => ({ label: name.replaceAll('&', '&&'), accelerator: key(i + 1), click: () => send('goto', i) })),
    ] },
    { label: 'Tile', submenu: [
      act('Fill Window', key('Return'), 'zoom'), { type: 'separator' },
      ...['Left', 'Right', 'Up', 'Down'].map((d) => act(`Focus ${d}`, mac ? `Cmd+Alt+${d}` : `Ctrl+Alt+${d}`, d.toLowerCase())),
      { type: 'separator' },
      act('Larger Text', mac ? 'Cmd+=' : 'Ctrl+=', 'larger'), act('Smaller Text', mac ? 'Cmd+-' : 'Ctrl+-', 'smaller'),
    ] },
    { label: 'Window', submenu: [{ role: 'minimize', accelerator: mac ? 'Cmd+M' : '' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' }])] },
  ]);
}

app.whenReady().then(() => {
  protocol.handle('ion-ui', serveUI);
  protocol.handle('ion-app', (req) => { const u = new URL(req.url); return apps.document(u.hostname, u.searchParams.get('h')); });
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));
  Menu.setApplicationMenu(menu());
  win = new BrowserWindow({
    width: 1360, height: 860, ...state.bounds, minWidth: 560, minHeight: 360, title: 'Ion', backgroundColor: '#14171c', show: false,
    ...(mac ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 13 }, titleBarOverlay: { height: 38 } /* tells the page where the window buttons are */ } : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#aeb4bf', height: 38 }, autoHideMenuBar: true }),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  // Nothing in the window needs the network. CSP covers requests; this covers WebRTC and anything else.
  win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  session.defaultSession.setProxy({ proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' });
  win.once('ready-to-show', () => (background ? win.showInactive() : win.show()));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // Only Ion decides what a tile shows. An app that moved its own frame could run another app's code with its own leave.
  win.webContents.on('will-frame-navigate', (e) => { if (!e.isMainFrame && e.initiator !== win.webContents.mainFrame) e.preventDefault(); });
  // Hold Ctrl and tap Tab to look through projects; let go to land. Read here so it also works inside an app's frame.
  let held = false;
  // The Tab is not stopped here, because Chromium would then hide the release of Ctrl too; the page ignores it instead.
  win.webContents.on('before-input-event', (_e, i) => {
    if (i.type === 'keyDown' && i.key === 'Tab' && i.control && !i.meta && !i.alt) {
      held = true;
      send('switch', i.shift ? 'back' : 'next');
    } else if (i.type === 'keyUp' && i.key === 'Control' && held) { held = false; send('switch', 'land'); }
  });
  win.on('close', () => {
    if (quitting) return;
    if (!win.isFullScreen()) state.bounds = win.getBounds();
    writeState(); // before the shells end and take their sessions with them
    quitting = true;
  });
  win.loadURL('ion-ui://ion/');
});
app.on('window-all-closed', () => app.quit());
let ended = false;
app.on('will-quit', async (event) => {
  if (ended) return;
  ended = true;
  apps.stopAll();
  bridge.close();
  if (!terminals.running.size) return;
  event.preventDefault();
  await terminals.closeAll().catch(() => {});
  setImmediate(() => app.quit()); // asked again within this event, it would not be heard
});
