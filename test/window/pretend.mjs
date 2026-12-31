// Claude and Codex as far as Ion can tell, for tests that must not start the real ones.
import fs from 'node:fs';
import path from 'node:path';
import { folder, fresh, launch, tileSocket, until, wait } from './helper.mjs';

// Tells Ion what it does as the agents' hooks do, and notes how it was started. Asked to "wait" it goes on working,
// asked to "ask" it wants an answer, and otherwise it does what it was asked, which is to change the app, and finishes.
const AGENT = `const fs = require('fs'), http = require('http');
const [,, me, ...args] = process.argv; const dir = __dirname;
if (args[0] === '--version') { console.log('1.0.0'); process.exit(); }
if (args[0] === 'sandbox') process.exit();
if (args.includes('mcp')) { console.log('[]'); process.exit(); }
if (args[0] === 'auth' || args[0] === 'login') { console.log('{"loggedIn":true}'); process.exit(); }
const at = args.findIndex((a) => a === '--resume' || a === 'resume'); const old = at < 0 ? null : args[at + 1]; const ask = at >= 0 && at + 2 === args.length ? null : args.at(-1);
fs.appendFileSync(dir + '/started.txt', JSON.stringify({ me, ask, old, cwd: process.cwd(), thread: process.env.ION_THREAD, limited: args.some((a) => /disallowedTools|:read-only/.test(a)) }) + '\\n');
if (old && fs.existsSync(dir + '/forgotten')) { console.log('No conversation found'); process.exit(1); }
if (fs.existsSync(dir + '/broken')) { console.log('This needs bubblewrap'); process.exit(1); }
const session = old || me + '-' + process.pid;
const post = (path, body) => new Promise((done) => { const r = http.request({ socketPath: process.env.ION_SOCKET, path, method: 'POST' }, (res) => { let b = ''; res.on('data', (d) => { b += d; }).on('end', () => done(b && JSON.parse(b))); }); r.on('error', done).end(JSON.stringify(body)); });
const hook = (hook_event_name, more) => post('/hook?tile=' + process.env.ION_TILE + '&agent=' + me, { hook_event_name, session_id: session, ...more });
const call = (method, params) => post('/call', { method, tile: process.env.ION_TILE, params: { dir: process.cwd(), ...params } });
async function turn(said) {
  await hook('UserPromptSubmit', { prompt: said });
  const prompt = said.replace(/^About the Ion app [^:]*: /, ''); // an app's id can have "add" in it
  if (/wait/.test(prompt)) return;
  if (/ask/.test(prompt)) { console.log('\\r\\nMay I?'); await hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'look' } }); return; }
  if (/crash/.test(prompt)) process.exit(1);
  if (/chat/.test(prompt)) { console.log('\\r\\nWhich tide?'); await hook('Stop', { last_assistant_message: 'Which tide?' }); return; }
  // Slowly, so that others get in between. Refused, it reads the app again, as an agent is told to.
  for (;;) {
    const { result } = await call('get_ion_app', { id: process.env.ION_THREAD });
    while (/hold/.test(prompt) && !fs.existsSync(dir + '/go')) await new Promise((r) => setTimeout(r, 50));
    if (/slow/.test(prompt)) await new Promise((r) => setTimeout(r, 1500));
    const html = /add/.test(prompt) ? result.html.replace('</p>', ' ' + me + '</p>') : '<p>' + me + ' ' + result.version + '</p>';
    const { error } = await call('update_ion_app', { id: result.id, based_on: result.version, html, ...(result.html ? {} : { title: 'Tide clock', glyph: 'M4 12h16' }) });
    if (!error) break;
    fs.appendFileSync(dir + '/refused.txt', error + '\\n');
  }
  await hook('Stop', { last_assistant_message: 'Changed it.' });
}
(async () => { let text = '';
  process.stdin.setRawMode(true); process.stdin.on('data', (d) => { for (const c of d.toString()) { if (c === '\\r') { const said = text; text = ''; if (said) turn(said); } else if (c >= ' ') text += c; } process.stdout.write('\\r\\x1b[K> ' + text); });
  process.stdout.write((old ? 'Back with ' : 'This is ') + me + '\\r\\n> ');
  if (me === 'codex' && !ask) return; // as an agent may that reports nothing until it is written to
  await hook('SessionStart', { source: old ? 'resume' : 'startup' }); if (process.env.ION_THREAD && ask) await turn(ask); })();`;

export function pretend() {
  const bin = fresh('ionbin-');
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

/** Ion with one app open, and pretend agents to work on it. */
export async function withApp(t, { agents = pretend(), dir = folder('harbour'), data, clock } = {}) {
  const ion = await launch({ data, env: { ION_DIR: dir, ...agents.env } });
  t.after(() => ion.app.close().catch(() => {}));
  const { w } = ion;
  if (clock) { await w.clock.install(); await w.reload(); await w.locator('.tile').first().waitFor(); await wait(1200); } // so that a test can move time on
  const { call } = await tileSocket(w, dir);
  const made = await call('create_ion_app', { title: 'Tide clock', html: '<p>tide</p>' });
  await w.locator('.change .ask').waitFor();
  const ask = async (text) => { await w.click('.change .ask'); await w.locator('.change .box > textarea').waitFor(); await w.keyboard.type(text); await w.keyboard.press('Enter'); };
  // While the app is replaced by its next version there is nothing to read.
  const shows = async () => w.frames().find((f) => f.url().includes(made.id))?.locator('p').textContent().catch(() => null);
  const choice = (name) => w.locator(`.change .to button[aria-label="${name}"]`);
  return { ...ion, ...agents, agents, dir, call, made, ask, shows, choice };
}
export const opened = (w) => until('the conversation', () => w.locator('.change .box.talking:not(.away) .xterm').isVisible());
