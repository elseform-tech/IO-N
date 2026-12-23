// Ion's main process: starts everything and connects it. Each part is in a file beside this one.
const { app, dialog, Menu, protocol, safeStorage, shell, systemPreferences } = require('electron');
const os = require('node:os');
const path = require('node:path');
const { Agents } = require('./agents.js');
const { Apps } = require('./apps.js');
const { openBridge } = require('./bridge.js');
const { answerCalls } = require('./calls.js');
const { openKeys } = require('./keys.js');
const { about, log, logFile, openLog } = require('./log.js');
const { buildMenu } = require('./menu.js');
const { openState } = require('./state.js');
const { folderIn, Terminals, isDir, pickShell } = require('./terminals.js');
const { openWindow, serveUI } = require('./window.js');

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
let wanted = folderIn(process.argv); // until the window can be told
let listening = false;
app.on('second-instance', (_event, argv) => {
  const dir = folderIn(argv);
  if (dir && listening) send('project', { dir }); else wanted = dir ?? wanted;
  if (background) return;
  win?.show();
  win?.focus();
});

const dataDir = app.getPath('userData');
openLog(dataDir);
log('info', `Ion ${app.getVersion()} started: ${process.platform} ${os.release()} ${process.arch}, Electron ${process.versions.electron}`);
process.on('uncaughtExceptionMonitor', (e) => log('error', about(e)));
process.on('unhandledRejection', (e) => log('error', about(e)));

protocol.registerSchemesAsPrivileged([
  { scheme: 'ion-ui', privileges: { standard: true, secure: true } },
  { scheme: 'ion-app', privileges: { standard: true, secure: true } },
]);

let win;
const send = (channel, payload) => { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); };

// ---------- parts ----------
const store = openState({ dir: dataDir, snapshot: () => terminals.snapshot() });
const agents = new Agents(pickShell(), (all) => send('agents', all), dataDir);
const apps = new Apps({ dir: dataDir, send, env: () => agents.env, keys: openKeys(dataDir, safeStorage) });
const bridge = openBridge({
  onHook: (tile, event, agent) => terminals.hook(tile, event, agent),
  onCall(method, params, tile) {
    const dir = isDir(params.dir) ? params.dir : os.homedir();
    const project = store.projectOf(tile) ?? dir;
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
      case 'get_ion_app': { const a = apps.need(params.id); return params.version ? { id: a.id, ...apps.earlier(a, params.version) } : { ...told(a), glyph: a.glyph, html: a.html, earlierVersions: apps.versions(a).map(({ n, at, title }) => ({ version: n, title, at: new Date(at).toISOString() })) }; }
      case 'revert_ion_app': { const a = apps.need(params.id); apps.revert(a, params.version); return told(a); }
      default: return [...apps.all.values()].map(told);
    }
  },
});
const terminals = new Terminals({ send, env: bridge.env, changed: store.save });

store.seatApps((id) => apps.all.has(id));

async function pickFolder() {
  const { canceled, filePaths } = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return canceled ? null : filePaths[0];
}
async function openFolder() {
  const dir = await pickFolder();
  if (dir) send('project', { dir });
}

let listed; // the projects the menu names now
function refreshMenu() {
  const names = store.numbered();
  if (names.join('\n') === listed) return;
  listed = names.join('\n');
  Menu.setApplicationMenu(buildMenu({ names, send, openFolder, showLog: () => shell.showItemInFolder(logFile()) }));
}

answerCalls({ win: () => win, send, store, agents, apps, terminals, background, refreshMenu, pickFolder, asked: () => { listening = true; return wanted; } });

// ---------- start and end ----------
app.whenReady().then(() => {
  protocol.handle('ion-ui', serveUI);
  protocol.handle('ion-app', (req) => { const u = new URL(req.url); return apps.document(u.hostname, u.searchParams.get('h')); });
  refreshMenu();
  win = openWindow({ bounds: store.state.bounds, background, send });
  let closing = false;
  win.on('close', () => {
    if (closing) return;
    closing = true;
    if (!win.isFullScreen()) store.state.bounds = win.getBounds();
    store.stop();
  });
});
app.on('window-all-closed', () => app.quit());
let ended = false;
app.on('will-quit', async (event) => {
  if (ended) return;
  ended = true;
  log('info', 'Ion stopped');
  apps.stopAll();
  bridge.close();
  if (!terminals.running.size) return;
  event.preventDefault();
  await terminals.closeAll().catch(() => {});
  setImmediate(() => app.quit()); // asked again within this event, it would not be heard
});
