// Drives a real Ion window with a shell and a pretend agent. Needs a display.
// Every launch has its own data folder, so the files here can run side by side.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';

// ION_APP tests a packaged build instead of the source.
const packaged = process.env.ION_APP;
const electronPath = packaged || createRequire(import.meta.url)('electron');
const root = path.join(import.meta.dirname, '../..');

export const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
export async function until(what, fn, ms = 8000) {
  const end = Date.now() + ms;
  while (!(await fn())) {
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await wait(60);
  }
}

// Folders for one run. They go when the test file is done, which is after each test has closed its Ion: a used data folder is 10 MB.
const made = [];
export const fresh = (prefix) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); made.push(d); return d; };
process.on('exit', () => {
  for (const d of made) {
    try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (e) { console.error(`left behind: ${d} (${e.code})`); }
  }
});

export const folder = (name) => { const d = path.join(fresh('ionproj-'), name); fs.mkdirSync(d); return d; };

// No real agent is asked about, installed or updated unless a test says otherwise.
const nobody = path.join(fresh('ionbin-'), 'agents.json');
fs.writeFileSync(nobody, JSON.stringify({ claude: { name: 'Claude Code', install: 'true' }, codex: { name: 'Codex', install: 'true' } }));

export async function launch({ data = fresh('iontest-'), env = {}, args = [], expect = '.tile' } = {}) {
  // Projects opened by a test get a plain terminal, not a real agent.
  if (expect === '.tile' && !fs.existsSync(path.join(data, 'state.json'))) fs.writeFileSync(path.join(data, 'state.json'), '{"agent":"shell"}');
  const app = await _electron.launch({ executablePath: electronPath, args: [...(packaged ? [] : [root]), ...args], env: { ...process.env, ION_DATA: data, ION_FIRST_TILE: 'shell', ION_BACKGROUND: '1', ION_AGENTS: nobody, ION_PROJECTS: path.join(data, 'projects'), ...env } });
  const w = await app.firstWindow();
  w.setDefaultTimeout(5000);
  const errors = [];
  w.on('pageerror', (e) => { if (!/planned/.test(e.message)) errors.push(e.message); });
  // Notifications are noted down rather than shown.
  await app.evaluate(({ Notification }) => { globalThis.notices = []; Notification.prototype.show = function show() { globalThis.notices.push(this); }; });
  // Someone may be using the computer: their pointer must not wander into a test. Playwright's own still works.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setIgnoreMouseEvents(true));
  // Some still get in when a window opens under the pointer. Those are exactly where the pointer is; the tests' own are not.
  await app.evaluate(({ BrowserWindow, screen }) => {
    const [win] = BrowserWindow.getAllWindows();
    win.webContents.on('before-mouse-event', (e, m) => {
      const [at, by] = [screen.getCursorScreenPoint(), win.getContentBounds()];
      if (Math.hypot(by.x + m.x - at.x, by.y + m.y - at.y) < 1.5) e.preventDefault();
    });
  });
  // Even so, a window hears that a pointer passing over it has left, which would undo what a test is pointing at.
  // Playwright's never leaves the window, so that is always someone else's.
  const deaf = () => { for (const k of ['pointerleave', 'pointerout', 'mouseleave', 'mouseout']) window.addEventListener(k, (e) => { if (e.isTrusted && !e.relatedTarget) e.stopImmediatePropagation(); }, true); };
  await w.addInitScript(deaf);
  await w.evaluate(deaf);
  // Several test windows are open at once and only one can be in front, so each is told it is.
  await (await w.context().newCDPSession(w)).send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const front = (on) => w.evaluate((v) => { document.hasFocus = () => v; }, on);
  // That is lost, with other windows open, once an app's frame has the keyboard, and Ion would call for what is in plain sight.
  await front(true);
  await w.locator(expect).first().waitFor();
  await wait(1200);
  const snap = async (n) => { if (process.env.SHOTS) await w.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`) }); };
  // Playwright's own keyboard enters below the place where Ion listens for Ctrl+Tab; this goes the way real keys do.
  const send = (type, keyCode, modifiers) => app.evaluate(({ BrowserWindow }, e) => BrowserWindow.getAllWindows()[0].webContents.sendInputEvent(e), { type, keyCode, modifiers });
  const ctrl = {
    async tab() { await send('keyDown', 'Control', ['control']); await send('keyDown', 'Tab', ['control']); await send('keyUp', 'Tab', ['control']); },
    release: () => send('keyUp', 'Control', []),
  };
  return { app, w, errors, snap, data, ctrl, front };
}

/** Starts Ion again beside one that runs, as the ion command does. Resolves when it has passed on what it was given. */
export const again = (data, ...args) => new Promise((done) => { execFile(electronPath, [...(packaged ? [] : [root]), ...args], { env: { ...process.env, ION_DATA: data, ION_BACKGROUND: '1' } }, done); });

/** Speaks to Ion's private socket the way a tile's hooks and tools do. */
export async function tileSocket(w, dir) {
  const out = path.join(dir, 'env.txt');
  let asked = 0;
  await until('shell ran', async () => {
    // The user's own shell files can take a while, and may throw away some of what was typed meanwhile. What is left can
    // be half a command with an open quote, so another try first gets out of that.
    if (Date.now() - asked > 3500) { await w.keyboard.press(asked ? 'Control+c' : 'Control+u'); asked = Date.now(); await w.keyboard.type('echo "$ION_SOCKET $ION_TILE $(type claude | head -1)" > env.txt\n'); }
    return fs.existsSync(out) && fs.readFileSync(out, 'utf8').includes('function');
  }, 20000);
  const [socketPath, tile] = fs.readFileSync(out, 'utf8').split(' ');
  const post = (url, body) => new Promise((done, fail) => {
    const r = http.request({ socketPath, path: url, method: 'POST' }, (res) => { let b = ''; res.on('data', (d) => { b += d; }).on('end', () => done(b && JSON.parse(b))); });
    r.on('error', fail).end(JSON.stringify(body));
  });
  return {
    hook: (hook_event_name, more = {}, agent = 'claude') => post(`/hook?tile=${tile}&agent=${agent}`, { hook_event_name, session_id: 's1', ...more }),
    anonymous: (method, params = {}) => post('/call', { method, params }),
    async call(method, params = {}) { const r = await post('/call', { method, tile, params: { dir, ...params } }); if (r.error) throw new Error(r.error); return r.result; },
  };
}
