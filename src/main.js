// Ion's main process: the window, the menu, and the wiring between terminals, apps and Claude.
const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Apps } = require('./apps.js');
const { openBridge } = require('./bridge.js');
const { Terminals, isDir, pickShell } = require('./terminals.js');

const mac = process.platform === 'darwin';
app.setPath('userData', process.env.ION_DATA || path.join(app.getPath('appData'), 'ion-workspace'));
if (!app.requestSingleInstanceLock()) app.exit(0);
app.on('second-instance', () => { win?.show(); win?.focus(); });

const dataDir = app.getPath('userData');
const stateFile = path.join(dataDir, 'state.json');
let state = { folders: [], tree: null, focus: null, terms: {}, bounds: null };
try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, 'utf8')) }; } catch { /* first run */ }

protocol.registerSchemesAsPrivileged([
  { scheme: 'ion-ui', privileges: { standard: true, secure: true } },
  { scheme: 'ion-app', privileges: { standard: true, secure: true } },
]);

let win;
let quitting = false;
const send = (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };

// ---------- state ----------
let saving;
function writeState() {
  clearTimeout(saving);
  if (terminals.all.size) state.terms = terminals.snapshot();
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

// Apps opened from the desktop get a bare PATH, so ask the user's shell for the real one.
const commandEnv = new Promise((resolve) => {
  const child = execFile(pickShell(), ['-ilc', 'printf "<ion>%s</ion>" "$PATH"'], { timeout: 6000 }, (_err, out) => {
    const found = /<ion>(.*)<\/ion>/s.exec(out || '')?.[1];
    resolve({ ...process.env, PATH: found || process.env.PATH });
  });
  child.stdin?.end();
});

// ---------- parts ----------
const apps = new Apps({ dir: dataDir, send, env: commandEnv });
const bridge = openBridge({
  onHook: (tile, event) => terminals.hook(tile, event),
  onCall(method, params, tile) {
    const dir = isDir(params.dir) ? params.dir : os.homedir();
    switch (method) {
      case 'create_ion_app': return apps.describe(apps.create({ ...params, dir, origin: tile }));
      case 'update_ion_app': return apps.describe(apps.update({ ...params, origin: tile }));
      case 'open_ion_app': { const a = apps.need(params.id); if (!a.open) apps.open(a, tile); return apps.describe(a); }
      case 'close_ion_app': { const a = apps.need(params.id); send('app:hide', { id: a.id }); return apps.describe(a); }
      case 'get_ion_app': { const a = apps.need(params.id); return { ...apps.describe(a), glyph: a.glyph, html: a.html }; }
      default: return [...apps.all.values()].map((a) => apps.describe(a));
    }
  },
});
const terminals = new Terminals({ send, env: bridge.env, changed: save });

// ---------- calls from the window ----------
function on(channel, fn) {
  ipcMain.handle(channel, (event, arg) => {
    if (event.senderFrame !== win.webContents.mainFrame) throw new Error('blocked');
    return fn(arg);
  });
}

const tilde = (d) => (d === os.homedir() || d.startsWith(`${os.homedir()}/`) ? d.replace(os.homedir(), '~') : d);

async function openFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  if (canceled) return;
  remember(filePaths[0]);
  send('open', { claude: true, dir: filePaths[0] });
}

on('init', async () => {
  let dir = process.env.ION_DIR || state.folders[0];
  if (!state.tree && !dir) {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    dir = canceled ? os.homedir() : filePaths[0];
  }
  if (!isDir(dir)) dir = os.homedir();
  remember(dir);
  return { home: os.homedir(), mac, dir, claude: process.env.ION_FIRST_TILE !== 'shell', tree: state.tree, focus: state.focus, terms: state.terms, apps: [...apps.all.values()].map((a) => apps.view(a)) };
});
on('layout', ({ tree, focus }) => { Object.assign(state, { tree, focus }); save(); });
on('term:start', (t) => { terminals.start(t); remember(terminals.all.get(t.id).dir); });
on('term:write', ({ id, data }) => terminals.write(id, data));
on('term:resize', ({ id, cols, rows }) => terminals.resize(id, cols, rows));
on('term:dir', ({ id, dir }) => terminals.moved(id, dir));
on('term:close', ({ id }) => { terminals.close(id); save(); });
on('app:open', ({ id }) => apps.open(apps.need(id)));
on('app:close', ({ id }) => { const a = apps.all.get(id); if (a) apps.close(a); });
on('app:approve', ({ id, hash }) => apps.approve(apps.need(id), hash));
on('app:error', ({ id, message }) => apps.report(apps.need(id), message));
on('app:menu', ({ id }) => {
  const a = apps.need(id);
  Menu.buildFromTemplate([
    { label: a.title, enabled: false },
    { label: 'Open', click: () => apps.open(a) },
    { label: 'Delete', click: () => apps.discard(a) },
  ]).popup({ window: win });
});
let asking = false;
on('app:link', async ({ id, url }) => {
  const a = apps.need(id);
  if (asking || !/^https:\/\//.test(url)) return;
  asking = true;
  try {
    const { response } = await dialog.showMessageBox(win, { message: `Open this link from ${a.title}?`, detail: new URL(url).href, buttons: ['Open', 'Cancel'], defaultId: 0, cancelId: 1 });
    if (response === 0) await shell.openExternal(new URL(url).href);
  } finally { asking = false; }
});
on('link', ({ url }) => { if (/^https?:\/\//.test(url)) return shell.openExternal(new URL(url).href); });
on('folders', () => {
  const known = state.folders.filter(isDir);
  if (known.length < 2) return void openFolder();
  Menu.buildFromTemplate([
    ...known.map((d) => ({ label: tilde(d), click: () => { remember(d); send('open', { claude: true, dir: d }); } })),
    { type: 'separator' },
    { label: 'Other folder…', click: openFolder },
  ]).popup({ window: win });
});
on('picture', async () => {
  const image = await win.webContents.capturePage();
  return image.resize({ width: 900 }).toDataURL();
});
on('quit', () => win.close());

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

function menu() {
  // On Linux, plain Ctrl belongs to the shell, so Ion's keys add Shift.
  const key = (k) => (mac ? `Cmd+${k}` : `Ctrl+Shift+${k}`);
  const act = (label, accelerator, action) => ({ label, accelerator, click: () => send('do', action) });
  return Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      act('New Claude', key('N'), 'claude'), act('New Terminal', key('T'), 'shell'),
      { label: 'Open Folder…', accelerator: key('O'), click: openFolder },
      { type: 'separator' }, act('Close Tile', key('W'), 'close'),
      ...(mac ? [] : [{ role: 'quit', accelerator: 'Ctrl+Shift+Q' }]),
    ] },
    { label: 'Edit', submenu: [
      { role: 'copy', accelerator: key('C') }, { role: 'paste', accelerator: key('V') },
      { role: 'selectAll', accelerator: key('A') },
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
    ...(mac ? { titleBarStyle: 'hidden', trafficLightPosition: { x: 14, y: 13 } } : { titleBarStyle: 'hidden', titleBarOverlay: { color: '#00000000', symbolColor: '#aeb4bf', height: 38 }, autoHideMenuBar: true }),
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', () => {
    if (quitting) return;
    if (!win.isFullScreen()) state.bounds = win.getBounds();
    writeState(); // before the shells end and take their sessions with them
    quitting = true;
  });
  win.loadURL('ion-ui://ion/');
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  apps.all.forEach((a) => apps.stop(a));
  terminals.closeAll();
  bridge.close();
});
