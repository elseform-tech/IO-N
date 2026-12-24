import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import agents from '../src/main/agents.js';
import logs from '../src/main/log.js';
import terminals from '../src/main/terminals.js';

test('room is made for an app when Ion is asked for one, and not otherwise', () => {
  for (const p of ['/ion a clock', '/ion', '@ion a clock', '@Ion a clock', '/ion:ion a clock', 'ion a clock', 'ion: clock', 'make me an Ion app that shows PRs', 'I want an ion dashboard']) assert.ok(terminals.wantsApp(p), p);
  for (const p of ['/ionic', '@ionic a clock', '@ion/readme.md is wrong', 'ion is quiet today', 'make a dashboard', 'why is ion so quiet', 'create a function', 'add a region option']) assert.ok(!terminals.wantsApp(p), p);
});

const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ionterm-'));
const until = async (what, fn) => { for (let i = 0; i < 100; i += 1) { if (fn()) return; await new Promise((r) => { setTimeout(r, 50); }); } throw new Error(`never happened: ${what}`); };
function make() {
  const said = [];
  const all = new terminals.Terminals({ send: (channel, m) => said.push({ channel, ...m }), env: { ION_AGENT_IDS: '' }, changed() {} });
  all.shell = '/bin/bash';
  return { all, said, text: () => said.filter((m) => m.channel === 'term:data').map((m) => m.data).join('') };
}
const size = { cols: 80, rows: 24 };

test('an agent in a tile is a session of its own, even when Ion was opened from inside another', async (t) => {
  const marks = ['CLAUDECODE', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_EFFORT', 'CODEX_THREAD_ID', 'CODEX_SANDBOX'];
  const chosen = ['CLAUDE_CONFIG_DIR', 'CODEX_HOME'];
  const before = { ...process.env };
  t.after(() => { for (const k of [...marks, ...chosen]) if (k in before) process.env[k] = before[k]; else delete process.env[k]; });
  for (const k of [...marks, ...chosen]) process.env[k] = 'outer';
  const { all, said, text } = make();
  all.start({ id: 't', dir: fresh(), key: 'k', ...size });
  all.write('t', `echo "left:${[...marks, ...chosen].map((k) => `$${k}`).join(',')}:"; exit\r`);
  await until('it ended', () => said.some((m) => m.channel === 'term:exit'));
  assert.ok(text().includes(`left:${','.repeat(marks.length)}outer,outer:`), text());
});

test('a shell starts in its folder, hears what is typed, and says when it ends', async () => {
  const { all, said, text } = make();
  const dir = fs.realpathSync(fresh());
  all.start({ id: 't', dir, key: 'k', ...size });
  all.write('t', 'echo "in:$PWD:$ION_TILE"; exit 5\r');
  await until('it ended', () => said.some((m) => m.channel === 'term:exit'));
  assert.ok(text().includes(`in:${dir}:t`), text());
  assert.equal(said.at(-1).code, 5);
  assert.equal(all.all.size, 0);
  all.write('t', 'x'); all.resize('t', 1, 1); all.close('t'); // it is gone, and that is fine
});

test('an install runs only what Ion lists, and its failure is logged without what it said', async () => {
  const { all, said } = make();
  const dir = fresh();
  logs.openLog(dir);
  assert.throws(() => all.start({ id: 'i', dir, install: 'constructor', ...size }), /unknown agent/);
  const real = agents.AGENTS.codex.install;
  agents.AGENTS.codex.install = 'echo secret-word; exit 3';
  try { all.start({ id: 'i', dir, install: 'codex', PATH: process.env.PATH, ...size }); } finally { agents.AGENTS.codex.install = real; }
  await until('it failed', () => said.some((m) => m.channel === 'term:exit'));
  const log = fs.readFileSync(logs.logFile(), 'utf8');
  assert.match(log, /warn Installing codex failed \(3\)/);
  assert.doesNotMatch(log, /secret/);
});

test('closing waits for every shell, even one that will not go', async () => {
  const { all, text } = make();
  for (const id of ['a', 'b']) all.start({ id, dir: fresh(), ...size });
  all.write('a', "trap '' HUP TERM; echo rea''dy; sleep 30\r");
  await until('ready', () => text().includes('ready'));
  assert.deepEqual(Object.keys(all.snapshot()), ['a', 'b']);
  await all.closeAll();
  assert.equal(all.running.size, 0);
});

test('Escape stops Claude only with proof: its transcript, or a screen fallen still', async () => {
  const { all, said } = make();
  const transcript = path.join(fresh(), 't.jsonl');
  fs.writeFileSync(transcript, 'before\n');
  const t = { pty: { write() {}, resize() {}, kill() {} }, agent: 'claude', session: null, state: null };
  all.all.set('t', t);
  const hook = (name, more) => all.hook('t', { hook_event_name: name, session_id: 's', transcript_path: transcript, ...more }, 'claude');
  hook('UserPromptSubmit', { prompt: '/ion a clock' });
  all.write('t', '\x1b');
  assert.equal(t.state, 'working', 'it may only have closed a menu');
  fs.appendFileSync(transcript, '[Request interrupted by user]\n');
  await until('stopped', () => t.state === 'idle');
  assert.equal(said.at(-1).forming, 'paused');
  hook('PostToolUse');
  assert.equal(t.state, 'idle', 'the transcript is certain');
  hook('UserPromptSubmit', { prompt: 'go on' });
  all.write('t', '\x03');
  await until('still', () => t.state === 'idle');
  hook('PostToolUse');
  assert.equal(t.state, 'working', 'a still screen is not');
  all.close('t');
});
