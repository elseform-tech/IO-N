// Ion's main process: starts everything and connects it. Each part is in a file beside this one.
const { app, autoUpdater: squirrel, dialog, Menu, protocol, safeStorage, shell, systemPreferences } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Agents } = require('./agents.js');
const { Apps } = require('./apps.js');
const { keepTo, openBridge } = require('./bridge.js');
const { answerCalls } = require('./calls.js');
const { openKeys } = require('./keys.js');
const { about, log, logFile, openLog } = require('./log.js');
const { buildMenu } = require('./menu.js');
const { endPicture, picture } = require('./picture.js');
const { openState } = require('./state.js');
const { folderIn, Terminals, isDir, pickShell } = require('./terminals.js');
const { Threads } = require('./threads.js');
const { recent } = require('./conversation.js');
const { stuck, Updates, withoutAppImage } = require('./updates.js');
const { openWindow, serveUI } = require('./window.js');

const mac = process.platform === 'darwin';
withoutAppImage(process.env); // before anything is started from here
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
const threads = new Threads(store);
const apps = new Apps({ dir: dataDir, send, env: () => agents.env, keys: openKeys(dataDir, safeStorage) });
/** The latest of what was said with the agent the user last wrote to in a project, for an app's own thread. */
function conversationIn(project) {
  const [t] = [...terminals.all].filter(([id, x]) => !x.thread && x.asked && x.transcript && store.projectOf(id) === project).map(([, x]) => x).sort((a, b) => b.asked - a.asked);
  return t ? { with: t.agent, messages: recent(t.transcript) } : 'Nothing has been said to an agent in this project since Ion was opened.';
}

function openHere(id, project, tile) {
  const a = apps.need(id);
  if (a.only && a.home !== project) throw new Error(`This app belongs to ${a.home}. For one like it here, ask for another with create_ion_app.`);
  if (!apps.place(a, project).open) apps.open(a, tile, 'agent', project);
  return a;
}

/** What the user asks an agent in the project about an app, new or not, goes to that app's own thread, as if asked on its tile. */
function handOver({ id, ask }, project, tile) {
  const said = String(ask ?? '').trim();
  if (!said) throw new Error('Say in ask what the user wants.');
  // One that is starting has no state yet, and has still to do what it was asked.
  if (id && [...terminals.all.values()].some((t) => t.thread === id && !['idle', 'done'].includes(t.state))) throw new Error('That app is being worked on, or its agent waits for the user. Tell the user to press Ion on its tile and ask there.');
  const a = id ? openHere(id, project, tile) : apps.blank(project, tile);
  send('app:asked', { app: a.id, project: apps.place(a, project).project, ask: said, agent: terminals.all.get(tile)?.agent });
  return { id: a.id, said: 'An agent of its own is at work on it, on its tile, where the user can follow it. Do not wait for it or do any of it yourself.' };
}

/** The project a call is about: for an app's own thread, the one the app is looked at in. */
function projectOf(from, tile) {
  // Its limits went with it, so what it still had on the way is not done.
  if (!from && String(tile).startsWith('h-')) throw new Error('This conversation has ended.');
  return from?.thread ? from.project : store.projectOf(tile);
}
/** An app with its code, or an earlier version of it. */
function whole(a, version, told) {
  if (version) return { id: a.id, ...apps.earlier(a, version) };
  return { ...told(a), glyph: a.glyph, html: a.html, earlierVersions: apps.versions(a).map(({ n, at, title }) => ({ version: n, title, at: new Date(at).toISOString() })) };
}

const bridge = openBridge({
  onHook(tile, event, agent) { terminals.hook(tile, event, agent); threads.heard(terminals.all.get(tile), event); },
  onCall(method, params, tile) {
    const dir = isDir(params.dir) ? params.dir : os.homedir();
    const from = terminals.all.get(tile);
    keepTo(from?.thread, method, params.id);
    if (params.feeds?.some((f) => f.command && bridge.scratchy(f.command))) throw new Error('A command of an app cannot use the scratch folder: it is gone when Ion closes, and the user could not tell what they allow.');
    const project = projectOf(from, tile) ?? dir;
    const told = (a) => apps.describe(a, project);
    switch (method) {
      case 'look_at_ion_app': return picture(apps.need(params.id), params);
      case 'read_conversation': return conversationIn(project);
      case 'ask_ion': return handOver(params, project, tile);
      case 'create_ion_app': return told(apps.create({ ...params, dir, project, origin: tile }));
      case 'update_ion_app': return told(apps.update({ ...params, project, origin: tile }));
      case 'open_ion_app': return told(openHere(params.id, project, tile));
      case 'close_ion_app': { const a = apps.need(params.id); send('app:hide', { id: a.id, project }); return told(a); }
      case 'get_ion_app': return whole(apps.need(params.id), params.version, told);
      case 'revert_ion_app': { const a = apps.need(params.id); apps.revert(a, params.version); return told(a); }
      default: return [...apps.all.values()].map(told);
    }
  },
});
// A thread can be taken along to another project, even one opened after it began. Most of those are in the home folder.
const limited = (app, reads, passed) => bridge.limited({ app, reads, passed, closed: [...reads, os.homedir(), ...store.state.projects.map((p) => p.dir)] });
const terminals = new Terminals({ send, env: bridge.env, limited, changed: store.save });
// Tests must not fetch a real update; those about updates bring a place of their own to get one from.
const from = process.env.ION_UPDATES;
const updates = new Updates({
  updater: autoUpdater, system: mac ? squirrel : null, version: app.getVersion(), log, onChange: (it) => send('ion', it),
  why: background && !from ? 'source' : stuck({ packaged: app.isPackaged, platform: process.platform, exec: process.execPath, env: process.env, kind: fs.existsSync(path.join(process.resourcesPath, 'package-type')) }),
});
if (from && !updates.state.why) autoUpdater.setFeedURL({ provider: 'generic', url: from });

store.seatApps((id) => apps.all.has(id));
const seated = JSON.stringify(store.state.projects);
for (const a of [...apps.all.values()]) if (!a.html && !seated.includes(a.id)) apps.discard(a); // left empty when Ion last ended
for (const id of Object.keys(store.state.threads)) if (!apps.all.has(id)) threads.forget(id);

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

answerCalls({ win: () => win, send, store, agents, apps, terminals, threads, updates, background, refreshMenu, pickFolder, asked: () => { listening = true; return wanted; } });

// ---------- start and end ----------
app.whenReady().then(() => {
  protocol.handle('ion-ui', serveUI);
  protocol.handle('ion-app', (req) => { const u = new URL(req.url); return apps.document(u.hostname, u.searchParams.get('h')); });
  refreshMenu();
  win = openWindow({ bounds: store.state.bounds, background, send });
  setTimeout(() => updates.start(), 3000);
  let closing = false;
  win.on('close', () => {
    if (closing) return;
    closing = true;
    endPicture();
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
  if (!terminals.running.size && !updates.wanted) return;
  event.preventDefault();
  await terminals.closeAll().catch(() => {});
  setImmediate(() => { if (updates.wanted) renew(); else app.quit(); }); // asked again within this event, it would not be heard
});
/** Puts the update in place and starts it. By now everything is saved and closed, so the new Ion finds all of it. */
function renew() {
  app.releaseSingleInstanceLock(); // the new one may be there before this one has gone
  if (updates.install()) return;
  app.relaunch(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE } : {});
  app.quit();
}
