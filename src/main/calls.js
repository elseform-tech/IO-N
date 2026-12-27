// Everything the window may ask of the main process.
const { app, dialog, ipcMain, Notification, shell } = require('electron');
const os = require('node:os');
const path = require('node:path');
const { AGENTS, face } = require('./agents.js');
const { openNamed } = require('./projects.js');
const { isDir } = require('./terminals.js');

const mac = process.platform === 'darwin';

/** win: returns the window, which opens later. asked: the folder Ion was started for, if any. */
function answerCalls({ win, send, store, agents, apps, terminals, threads, updates, background, refreshMenu, pickFolder, asked }) {
  const { state, save } = store;
  // Only Ion's own page is answered, never a frame inside it.
  function on(channel, fn) {
    ipcMain.handle(channel, (event, arg) => {
      if (event.senderFrame !== win().webContents.mainFrame) throw new Error('blocked');
      return fn(arg);
    });
  }

  on('init', () => {
    const dir = process.env.ION_DIR;
    // A folder given from outside opens straight away; otherwise a first run begins at the welcome screen.
    const first = !state.projects.length && isDir(dir) ? { dir, agent: process.env.ION_FIRST_TILE === 'shell' ? null : state.agent ?? 'claude' } : null;
    return { agents: Object.entries(AGENTS).map(face), home: os.homedir(), mac, quiet: state.quiet, first, agent: state.agent, projects: state.projects, now: state.now, asked: asked(), terms: state.terms, threads: threads.agents(), apps: [...apps.all.values()].map((a) => apps.face(a)) };
  });
  on('layout', ({ projects, now }) => {
    Object.assign(state, { projects, now });
    save();
    refreshMenu();
  });
  on('agents', async ({ fresh }) => { if (fresh) await agents.refresh(); return agents.list(); });
  on('agents:check', () => agents.check());
  on('agents:add', ({ id }) => agents.add(id));
  on('agents:update', ({ id }) => agents.update(id));
  on('ion', ({ check } = {}) => (check ? updates.check() : updates.state));
  on('ion:relaunch', () => updates.relaunch(() => app.quit()));
  on('ion:move', () => app.moveToApplicationsFolder());
  on('agent', ({ id }) => { state.agent = id === 'shell' || Object.hasOwn(AGENTS, id) ? id : state.agent; save(); });
  on('folder', pickFolder);
  on('named', async ({ name }) => { try { return await openNamed(name, await agents.env); } catch (e) { return { error: e.message }; } });
  on('recent', () => state.folders.filter(isDir));
  on('isdir', ({ dir }) => isDir(dir));
  on('term:start', async (t) => {
    const PATH = t.install && [...await agents.dirs(), process.env.PATH].join(path.delimiter);
    if (t.thread) { apps.need(t.thread); terminals.start(threads.opening(t)); return; }
    terminals.start({ ...t, PATH });
    if (!t.install) store.remember(terminals.all.get(t.id).dir);
  });
  on('term:write', ({ id, data }) => terminals.write(id, data));
  on('term:resize', ({ id, cols, rows }) => terminals.resize(id, cols, rows));
  on('term:dir', ({ id, dir }) => terminals.moved(id, dir));
  on('term:agent', ({ id, agent }) => terminals.ran(id, agent));
  on('term:formed', ({ id }) => terminals.formed(id));
  on('term:close', ({ id }) => { terminals.close(id); save(); });
  on('term:at', ({ id, project }) => { const t = terminals.all.get(id); if (t?.thread) t.project = project; });
  on('thread:drop', ({ app: id, agent }) => threads.drop(id, agent));
  on('app:open', ({ id, project, by }) => apps.open(apps.need(id), undefined, ['user', 'agent'].includes(by) ? by : 'restore', project));
  on('app:new', ({ project }) => { if (isDir(project)) apps.blank(project); });
  const discard = (a) => { apps.discard(a); threads.forget(a.id); };
  // One put away before there was anything in it leaves nothing behind.
  on('app:close', ({ id, project }) => { const a = apps.all.get(id); if (a && !a.html) discard(a); else if (a) apps.close(a, project); });
  on('app:versions', ({ id }) => apps.versions(apps.need(id)));
  on('app:revert', ({ id, n }) => apps.revert(apps.need(id), n));
  on('app:approve', ({ id, project, hash, keys }) => apps.approve(apps.need(id), hash, keys, project));
  // Errors are passed back as they are: thrown here, they would gain a prefix that means nothing to the app.
  on('app:ask', async ({ id, project, pass, what, params }) => { try { return { value: await apps.ask(apps.need(id), pass, what, params, project) }; } catch (e) { return { error: e.message }; } });
  on('app:error', ({ id, project, message }) => apps.report(apps.need(id), message, project));
  on('app:health', ({ id, project, blank, trouble }) => apps.health(apps.need(id), { blank, trouble }, project));
  on('app:delete', ({ id }) => discard(apps.need(id)));
  let asking = false;
  const hushed = new Map();
  on('app:link', async ({ id, url }) => {
    const a = apps.need(id);
    if (asking || Date.now() < (hushed.get(id) ?? 0) || !/^https:\/\//.test(url)) return;
    asking = true;
    try {
      const { response } = await dialog.showMessageBox(win(), { message: `Open this link from ${a.title}?`, detail: new URL(url).href, buttons: ['Open', 'Cancel'], defaultId: 1, cancelId: 1 });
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
    shots.set(id, await win().webContents.capturePage());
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
  on('quit', () => win().close());
  // One notification per tile, taken back once it no longer holds. Pressing it goes to the tile.
  const notices = new Map();
  on('notify', ({ id, title, body }) => {
    notices.get(id)?.close();
    notices.delete(id);
    if (!title || state.quiet || !Notification.isSupported()) return;
    const n = new Notification({ title: String(title).slice(0, 120), body: String(body ?? '').slice(0, 200), silent: false });
    n.on('click', () => { win().show(); win().focus(); send('visit', { id }); });
    notices.set(id, n);
    n.show();
  });
  on('waiting', ({ count }) => { if (!background) app.setBadgeCount(count); });
  on('quiet', ({ quiet }) => { state.quiet = !!quiet; save(); });
}

module.exports = { answerCalls };
