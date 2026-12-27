import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

// Tells Ion what it does as the agents' hooks do, and notes how it was started. Asked to "wait" it goes on working,
// asked to "ask" it wants an answer, and otherwise it does what it was asked, which is to change the app, and finishes.
const AGENT = `const fs = require('fs'), http = require('http');
const [,, me, ...args] = process.argv; const dir = __dirname;
if (args[0] === '--version') { console.log('1.0.0'); process.exit(); }
if (args[0] === 'auth' || args[0] === 'login') { console.log('{"loggedIn":true}'); process.exit(); }
const ask = args.at(-1); const at = args.findIndex((a) => a === '--resume' || a === 'resume'); const old = at < 0 ? null : args[at + 1];
fs.appendFileSync(dir + '/started.txt', JSON.stringify({ me, ask, old, cwd: process.cwd(), thread: process.env.ION_THREAD, limited: args.some((a) => /disallowedTools|read-only/.test(a)) }) + '\\n');
if (old && fs.existsSync(dir + '/forgotten')) { console.log('No conversation found'); process.exit(1); }
if (fs.existsSync(dir + '/broken')) { console.log('This needs bubblewrap'); process.exit(1); }
const session = old || me + '-' + process.pid;
const post = (path, body) => new Promise((done) => { const r = http.request({ socketPath: process.env.ION_SOCKET, path, method: 'POST' }, (res) => { let b = ''; res.on('data', (d) => { b += d; }).on('end', () => done(b && JSON.parse(b))); }); r.on('error', done).end(JSON.stringify(body)); });
const hook = (hook_event_name, more) => post('/hook?tile=' + process.env.ION_TILE + '&agent=' + me, { hook_event_name, session_id: session, ...more });
const call = (method, params) => post('/call', { method, tile: process.env.ION_TILE, params: { dir: process.cwd(), ...params } });
async function turn(prompt) {
  await hook('UserPromptSubmit', { prompt });
  if (/wait/.test(prompt)) return;
  if (/ask/.test(prompt)) { console.log('\\r\\nMay I?'); await hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'look' } }); return; }
  if (/crash/.test(prompt)) process.exit(1);
  // Slowly, so that others get in between. Refused, it reads the app again, as an agent is told to.
  for (;;) {
    const { result } = await call('get_ion_app', { id: process.env.ION_THREAD });
    while (/hold/.test(prompt) && !fs.existsSync(dir + '/go')) await new Promise((r) => setTimeout(r, 50));
    if (/slow/.test(prompt)) await new Promise((r) => setTimeout(r, 1500));
    const html = /add/.test(prompt) ? result.html.replace('</p>', ' ' + me + '</p>') : '<p>' + me + ' ' + result.version + '</p>';
    const { error } = await call('update_ion_app', { id: result.id, based_on: result.version, html });
    if (!error) break;
    fs.appendFileSync(dir + '/refused.txt', error + '\\n');
  }
  await hook('Stop', { last_assistant_message: 'Changed it.' });
}
(async () => { let text = '';
  process.stdin.setRawMode(true); process.stdin.on('data', (d) => { for (const c of d.toString()) { if (c === '\\r') { const said = text; text = ''; if (said) turn(said); } else text += c; } process.stdout.write('\\r\\x1b[K> ' + text); });
  process.stdout.write('This is ' + me + '\\r\\n> ');
  await hook('SessionStart', { source: old ? 'resume' : 'startup' }); if (process.env.ION_THREAD) await turn(ask); })();`;

function pretend() {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  fs.writeFileSync(path.join(bin, 'agent.js'), AGENT);
  const list = {};
  for (const id of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, id), `#!/bin/sh\nexec "${process.execPath}" ${bin}/agent.js ${id} "$@"\n`, { mode: 0o755 });
    list[id] = { name: id, install: 'true', login: ['login', 'status'] };
  }
  fs.writeFileSync(path.join(bin, 'agents.json'), JSON.stringify(list));
  // The user's own shell files could lead these names to the real programs.
  for (const f of ['.zshrc', '.bash_profile', '.bashrc']) fs.writeFileSync(path.join(bin, f), `export PATH="${bin}:$PATH"\n`);
  const started = () => { try { return fs.readFileSync(path.join(bin, 'started.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  return { bin, started, env: { ION_AGENTS: path.join(bin, 'agents.json'), ZDOTDIR: bin, PATH: `${bin}:${process.env.PATH}` } };
}
async function withApp(t, { agents = pretend(), dir = folder('harbour'), data } = {}) {
  const ion = await launch({ data, env: { ION_DIR: dir, ...agents.env } });
  t.after(() => ion.app.close().catch(() => {}));
  const { w } = ion;
  const { call } = await tileSocket(w, dir);
  const made = await call('create_ion_app', { title: 'Tide clock', html: '<p>tide</p>' });
  await w.locator('.change .ask').waitFor();
  const ask = async (text) => { await w.click('.change .ask'); await w.locator('.change .box > textarea').waitFor(); await w.keyboard.type(text); await w.keyboard.press('Enter'); };
  // While the app is replaced by its next version there is nothing to read.
  const shows = async () => w.frames().find((f) => f.url().includes(made.id))?.locator('p').textContent().catch(() => null);
  const choice = (name) => w.locator(`.change .to button[aria-label="${name}, for this app"]`);
  return { ...ion, ...agents, agents, dir, call, made, ask, shows, choice };
}
const says = (w) => w.locator('.change p').textContent();

test('an app has a thread of its own: out of sight, limited, and shown on the app when wanted', async (t) => {
  const { w, errors, snap, started, dir, made, ask, shows, choice } = await withApp(t);
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  assert.deepEqual(started(), [{ me: 'claude', ask: `About the Ion app ${made.id}: bigger`, old: null, cwd: fs.realpathSync(dir), thread: made.id, limited: true }]);
  assert.equal(await w.locator('.tile').count(), 2, 'it takes no room of its own');
  assert.equal(await w.locator('.change .box:not(.away)').count(), 0);
  await until('finished', async () => !(await w.locator('.change.working').count()));
  assert.equal(await w.locator('#brand .count').textContent(), '', 'what finished in plain sight does not call');

  // Its screen is there to write on, and Escape is the agent's.
  await w.click('.change .ask');
  await until('its screen', () => w.locator('.change .talk .xterm').isVisible());
  assert.equal(await w.locator('.change .box > textarea').isVisible(), false, 'there is one place to write');
  await w.keyboard.press('Escape');
  await w.keyboard.press('Backspace');
  assert.equal(await w.locator('.change .box.talking:not(.away)').count(), 1);
  await wait(300); await snap('thread-open');
  await w.keyboard.type('ask');
  await w.keyboard.press('Enter');
  await until('asking', () => w.locator('.change .face.asking').count());
  assert.equal(await choice('Codex').isDisabled(), false, 'offered from when it was opened');
  await w.click('.change .ask');
  assert.match(await says(w), /asking you something/);
  assert.equal(started().length, 1, 'all in one conversation');

  // The inbox has it too, and leads to it.
  assert.equal(await w.locator('#brand .count').textContent(), '1');
  await w.click('#brand');
  await w.locator('.letter').click();
  await w.click('.there');
  await until('there', () => w.locator('.change .talk .xterm').isVisible());
  assert.equal(await choice('Codex').isDisabled(), true, 'not while it is in the middle of something');
  assert.deepEqual(errors, []);
});

test('another agent can take over, each takes up its own conversation, and Ion remembers after a restart', async (t) => {
  const first = await withApp(t);
  const { w, started, ask, shows, choice, app, data, agents, dir, made } = first;
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  await until('finished', async () => !(await w.locator('.change.working').count()));
  await w.click('.change .ask');
  await choice('Codex').click();
  await w.keyboard.type('blue');
  await w.keyboard.press('Enter');
  await until('codex did', async () => await shows() === 'codex 2');
  assert.deepEqual([started()[1].me, started()[1].old, started()[1].limited], ['codex', null, true]);
  assert.match(started()[1].ask, /: blue\n\n\(Asked of another agent before this[\s\S]*\n- bigger\)$/);
  await until('finished', async () => !(await w.locator('.change.working').count()));
  await wait(600);
  await app.close();

  const { app: again, w: w2, errors } = await launch({ data, env: { ION_DIR: dir, ...agents.env } });
  t.after(() => again.close());
  await w2.locator('.change .ask').waitFor();
  assert.equal(started().length, 2, 'nothing starts by itself');
  await w2.click('.change .ask');
  assert.equal(await w2.locator('.change .to button').first().getAttribute('aria-label'), 'Codex, for this app', 'the one it was last with');
  await w2.locator('.change .to button[aria-label="Claude, for this app"]').click();
  await w2.keyboard.type('red');
  await w2.keyboard.press('Enter');
  await until('claude again', () => started().length === 3);
  assert.match(started()[2].old, /^claude-\d+$/);
  assert.match(started()[2].ask, /: red\n[\s\S]*\n- blue\)$/);
  assert.ok(made.id);
  assert.deepEqual([...first.errors, ...errors], []);
});

test('a conversation that is gone is begun anew, and an agent that cannot start says why', async (t) => {
  const { w, errors, bin, started, ask, shows, call, made } = await withApp(t);
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  await until('finished', async () => !(await w.locator('.change.working').count()));
  // Put away and opened again, the app has its thread still, but nothing runs meanwhile.
  await call('close_ion_app', { id: made.id });
  await until('gone', async () => !(await w.locator('.change').count()));
  await call('open_ion_app', { id: made.id });
  await w.locator('.change .ask').waitFor();
  fs.writeFileSync(path.join(bin, 'forgotten'), '');
  await ask('red');
  await until('changed again', async () => await shows() === 'claude 2');
  assert.deepEqual(started().map((s) => !!s.old), [false, true, false]);

  await until('finished', async () => !(await w.locator('.change.working').count()));
  await call('close_ion_app', { id: made.id });
  await until('gone', async () => !(await w.locator('.change').count()));
  await call('open_ion_app', { id: made.id });
  fs.writeFileSync(path.join(bin, 'broken'), '');
  await ask('green');
  await until('why', async () => /could not start: This needs bubblewrap/.test(await says(w)));
  await w.click('.change .ask');
  assert.equal(await w.locator('.change .box > textarea').inputValue(), 'green', 'what was written is not lost');
  assert.deepEqual(errors, []);
});

test('the main agent and the thread change one app at the same time, and neither is lost', async (t) => {
  const { w, errors, bin, ask, shows, call, made } = await withApp(t);
  await ask('add slowly');
  await until('at work', () => w.locator('.change.working').count());
  await wait(700); // it has read the app and is writing
  const now = await call('get_ion_app', { id: made.id });
  await call('update_ion_app', { id: made.id, based_on: now.version, html: '<p>tide main</p>' });
  await until('both', async () => await shows() === 'tide main claude');
  assert.match(fs.readFileSync(path.join(bin, 'refused.txt'), 'utf8'), /now version 2, and your change is based on 1/);
  await assert.rejects(call('update_ion_app', { id: made.id, based_on: 2, html: '<p>late</p>' }), /has changed/, 'and the other way round');
  assert.deepEqual(errors, []);
});

test('several apps are worked on at once, each by its own thread', async (t) => {
  const { w, errors, bin, dir, call, started, app } = await withApp(t);
  const others = [];
  for (const n of [2, 3, 4]) others.push(await call('create_ion_app', { title: `App ${n}`, html: '<p>new</p>' }));
  await until('all there', async () => await w.locator('.change .ask').count() === 4);
  const asks = w.locator('.change .ask');
  for (let i = 0; i < 4; i += 1) {
    await asks.nth(i).click();
    await w.locator('.change .box:not(.away) > textarea').waitFor();
    await w.keyboard.type(`hold ${i}`);
    await w.keyboard.press('Enter');
  }
  await until('all at work', async () => await w.locator('.change.working').count() === 4, 20000);
  fs.writeFileSync(path.join(bin, 'go'), '');
  await until('all finished', async () => !(await w.locator('.change:is(.working, .sent)').count()), 15000);
  const apps = await call('list_ion_apps');
  assert.equal(new Set(started().map((s) => s.thread)).size, 4);
  for (const a of apps) assert.equal((await call('get_ion_app', { id: a.id })).html, '<p>claude 1</p>', a.title);
  // One deleted while its thread works takes the thread with it, and the others carry on.
  const [gone, stays] = await Promise.all(others.slice(0, 2).map((a) => w.evaluate((id) => id, a.id)));
  const tileOf = (id) => w.locator('.tile', { has: w.locator(`iframe[src*="${id}"]`) });
  for (const id of [gone, stays]) {
    await tileOf(id).locator('.ask').click();
    await until('its screen', () => tileOf(id).locator('.talk .xterm').isVisible());
    await w.keyboard.type('slow again');
    await w.keyboard.press('Enter');
    await until('at work', () => tileOf(id).locator('.change.working').count());
    await tileOf(id).locator('.ask').click();
  }
  await w.evaluate((id) => window.host.call('app:delete', { id }), gone);
  await until('three left', async () => await w.locator('.change').count() === 3);
  await until('the other did it', async () => (await call('get_ion_app', { id: stays })).html === '<p>claude 2</p>');
  await assert.rejects(call('get_ion_app', { id: gone }), /No Ion app/);
  assert.ok(dir && app);
  assert.deepEqual(errors, []);
});

test('a thread that breaks off says so, and one app keeps one thread in two projects', async (t) => {
  const { w, errors, app, ask, shows, made, started, dir } = await withApp(t);
  await ask('crash');
  await until('said', async () => /stopped before it had finished/.test(await says(w)));
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  await until('finished', async () => !(await w.locator('.change.working').count()));
  assert.equal(started().length, 2);
  await w.click('.change .ask');
  await until('its screen', () => w.locator('.change .talk .xterm').isVisible());

  const two = folder('lantern');
  await app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), two);
  await until('away', async () => await w.locator('#where').textContent() === 'lantern');
  await w.evaluate(([id, project]) => window.host.call('app:open', { id, project, by: 'user' }), [made.id, fs.realpathSync(two)]).catch(() => {});
  await w.evaluate(([id, project]) => window.host.call('app:open', { id, project, by: 'user' }), [made.id, two]);
  const here = w.locator('.board:not([hidden]) .change');
  await here.locator('.ask').click();
  await until('it came along', () => here.locator('.talk .xterm').isVisible());
  await w.keyboard.type('redder');
  await w.keyboard.press('Enter');
  await until('at work or done', () => w.locator('.board:not([hidden]) .change').count());
  await wait(600);
  assert.equal(started().length, 2, 'the same conversation');
  await app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), dir);
  await until('back', async () => await w.locator('#where').textContent() === 'harbour');
  assert.equal(await w.locator('.board:not([hidden]) .change .box:not(.away)').count(), 0, 'no empty panel is left behind');
  assert.deepEqual(errors, []);
});

test('the thread and an agent in the project are asked at once, and the one that needs the user is shown', async (t) => {
  const { w, errors, ask, choice, started } = await withApp(t);
  await w.click('#new-claude');
  await until('an agent in the project', () => started().length === 1);
  await ask('wait');
  await w.click('.change .ask');
  assert.equal(await choice('Codex').isDisabled(), true, 'what was just asked is not dropped for another agent');
  await w.click('.change .ask');
  await until('at work', () => w.locator('.change.working').count());
  await w.click('.change .ask');
  await w.click('.change .to button[aria-label="Claude, in its tile"]');
  await w.keyboard.type('ask');
  await w.keyboard.press('Enter');
  await until('asking', async () => await w.locator('.change.asking').count() && /asking you/.test(await says(w)), 12000);
  await w.click('.change .ask');
  assert.equal(await w.locator('.change .box:not(.away)').count(), 0, 'it leads to the one that asks');
  assert.equal(await w.evaluate(() => !!document.activeElement.closest('.tile') && !document.activeElement.closest('.change')), true);
  assert.equal(started().length, 2);
  assert.deepEqual(errors, []);
});
