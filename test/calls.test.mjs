// What the window may ask of the main process, and who may ask it. Electron is stood in for, so this needs no window.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const require = createRequire(import.meta.url);
const seen = { handlers: new Map(), opened: [], asked: [], notices: [], answer: 1 };
class Notification {
  static isSupported() { return true; }
  constructor(says) { Object.assign(this, says, { on: (_event, fn) => { this.press = fn; }, show: () => seen.notices.push(this), close: () => { this.closed = true; } }); }
}
const electron = {
  Notification,
  ipcMain: { handle: (channel, fn) => seen.handlers.set(channel, fn) },
  shell: { openExternal: async (url) => { seen.opened.push(url); } },
  dialog: { showMessageBox: async (_win, says) => { seen.asked.push(says.detail); return { response: seen.answer }; } },
};
const load = Module._load;
Module._load = (name, ...rest) => (name === 'electron' ? electron : load(name, ...rest));
const { answerCalls } = require('../src/main/calls.js');
Module._load = load;

const page = {};
/** Ion's answers, with only the parts a test needs. call: asks as Ion's own page does. */
function answers(parts = {}) {
  Object.assign(seen, { handlers: new Map(), opened: [], asked: [], notices: [], answer: 1 });
  const store = { state: { quiet: false, projects: [], terms: {} }, saved: 0, save() { store.saved += 1; }, remember: (dir) => { store.remembered = dir; } };
  const win = { webContents: { mainFrame: page }, show() {}, focus() {} };
  answerCalls({ win: () => win, store, send() {}, asked: () => null, ...parts });
  return { store, call: (channel, arg) => seen.handlers.get(channel)({ senderFrame: page }, arg) };
}

test('only the page of Ion itself is answered, never an app in a frame inside it', () => {
  const { store, call } = answers();
  const preload = fs.readFileSync(path.join(import.meta.dirname, '../src/main/preload.js'), 'utf8');
  const offered = [.../const CALLS = \[([^\]]*)\]/.exec(preload)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...seen.handlers.keys()].sort(), offered.sort(), 'what the page may ask for is what is answered');
  for (const [channel, fn] of seen.handlers) for (const senderFrame of [{}, null]) assert.throws(() => fn({ senderFrame }, {}), /^Error: blocked$/, channel);
  assert.equal(store.saved, 0);
  call('quiet', { quiet: true });
  assert.deepEqual([store.state.quiet, store.saved], [true, 1]);
});

test('an app opens a link only over https and once the user agrees, and a no is not asked again', async () => {
  const { call } = answers({ apps: { need: (id) => ({ id, title: id }) } });
  const link = (id, url) => call('app:link', { id, url });
  for (const url of ['http://a.example/', 'file:///etc/passwd', 'javascript:alert(1)', ' https://a.example/']) await link('one', url);
  assert.deepEqual(seen.asked, []);
  await link('one', 'https://a.example/x');
  await link('one', 'https://a.example/y');
  assert.deepEqual([seen.asked, seen.opened], [['https://a.example/x'], []], 'the user said no');
  seen.answer = 0;
  await Promise.all([link('two', 'https://b.example/'), link('three', 'https://c.example/')]);
  assert.deepEqual([seen.asked.slice(1), seen.opened], [['https://b.example/'], ['https://b.example/']], 'one question at a time');
});

test('a tile has one notification at most, and none while Ion is quiet', () => {
  const sent = [];
  const { store, call } = answers({ send: (...all) => sent.push(all) });
  call('notify', { id: 't', title: 'Done', body: 'b'.repeat(500) });
  call('notify', { id: 't', title: 'Asking' });
  assert.deepEqual(seen.notices.map((n) => [n.title, n.body.length, !!n.closed]), [['Done', 200, true], ['Asking', 0, false]]);
  seen.notices[1].press();
  assert.deepEqual(sent, [['visit', { id: 't' }]]);
  call('notify', { id: 't' });
  assert.equal(seen.notices[1].closed, true, 'taken back');
  store.state.quiet = true;
  call('notify', { id: 't', title: 'Done' });
  assert.equal(seen.notices.length, 2);
});

test('a terminal remembers its folder, unless it is an app\'s own thread or installs an agent', async () => {
  const started = [];
  const terminals = { all: new Map([['t', { dir: '/one' }]]), start: (t) => started.push(t) };
  const { store, call } = answers({ terminals, agents: { dirs: async () => ['/bin/agents'] }, apps: { need() {} }, threads: { opening: (t) => ({ ...t, limited: true }) } });
  await call('term:start', { id: 't', thread: 'a' });
  assert.equal(started[0].limited, true, 'a thread starts with its limits');
  await call('term:start', { id: 't', install: 'claude' });
  assert.ok(started[1].PATH.startsWith(`/bin/agents${path.delimiter}`));
  assert.equal(store.remembered, undefined);
  await call('term:start', { id: 't' });
  assert.equal(store.remembered, '/one');
});

test('a folder given from outside is opened only when there is no project yet', (t) => {
  const { store, call } = answers({ apps: { all: new Map() }, threads: { agents: () => [] } });
  const had = process.env.ION_DIR;
  t.after(() => { if (had === undefined) delete process.env.ION_DIR; else process.env.ION_DIR = had; });
  process.env.ION_DIR = os.tmpdir();
  assert.equal(call('init').first.dir, os.tmpdir());
  store.state.projects = [{}];
  assert.equal(call('init').first, null);
  store.state.projects = [];
  process.env.ION_DIR = '/no/such/folder';
  assert.equal(call('init').first, null);
});
