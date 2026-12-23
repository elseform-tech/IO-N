import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import bridge from '../src/main/bridge.js';
import terminals from '../src/main/terminals.js';

function tile() {
  const said = [];
  const all = new terminals.Terminals({ send: (_c, m) => said.push(m), env: {}, changed() {} });
  const t = { agent: null, session: null, state: null };
  all.all.set('t', t);
  return { all, t, last: () => said.at(-1), hook: (name, more) => all.hook('t', { hook_event_name: name, session_id: 's', ...more }, 'codex') };
}

test('codex reports like claude does, and also when it is interrupted', () => {
  const { all, t, last, hook } = tile();
  all.ran('t', 'codex');
  hook('SessionStart', { source: 'startup' });
  hook('UserPromptSubmit', { prompt: 'make an Ion app: a tide clock' });
  assert.deepEqual(last(), { id: 't', agent: 'codex', state: 'working', forming: true, ask: 'a tide clock', note: undefined });
  hook('PermissionRequest');
  assert.equal(last().state, 'asking');
  hook('PostToolUse');
  assert.equal(last().state, 'working');
  hook('Interrupt');
  assert.deepEqual([last().state, last().forming], ['idle', 'paused']);
  hook('UserPromptSubmit', { prompt: 'make it blue' });
  assert.equal(last().forming, true);
  hook('Stop');
  assert.deepEqual([last().state, last().forming, t.session], ['done', false, 's']);
  all.ran('t', null); // the shell says it ended, whether or not Codex did
  assert.deepEqual([t.agent, t.live, t.session, last().state], [null, null, null, null]);
});

test('what codex is asked to trust reads the same every time, so it asks once', () => {
  const [a, b] = [1, 2].map(() => { const x = bridge.openBridge({ onHook() {}, onCall() {} }); x.close(); return x.env; });
  assert.notEqual(a.ION_SOCKET, b.ION_SOCKET);
  assert.equal(a.ION_CODEX_HOOKS, b.ION_CODEX_HOOKS);
  const run = (args) => execFileSync('/bin/sh', ['-c', `_ion_codex() { printf '%s\\n' "$@"; }; . ${path.join(import.meta.dirname, '../src/shell/agents.sh')}; codex ${args}`], { env: { ...process.env, ...a } }).toString();
  assert.ok(run('').includes(a.ION_CODEX_HOOKS));
  assert.ok(!run('').includes('bypass-hook-trust'), 'that would also trust hooks from any project');
  assert.equal(run('mcp list').trim(), 'mcp\nlist');
});

test('a reported session can never become an option', () => {
  const id = '0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
  assert.equal(terminals.opening('codex', id), `codex resume ${id}`);
  assert.equal(terminals.opening('claude', id), `claude --resume ${id}`);
  assert.equal(terminals.opening(null, id), null);
  for (const bad of ['--dangerously-bypass-approvals-and-sandbox', '-c', 'a b', 'a;b', 'a\nb', '', null, ['x']]) {
    assert.equal(terminals.opening('codex', bad), 'codex');
    assert.equal(terminals.opening('claude', bad), 'claude');
    const { t, hook } = tile();
    hook('UserPromptSubmit', { session_id: bad, prompt: 'hello' });
    assert.equal(t.session, null);
  }
});

test('the inbox says what is wanted in one line', () => {
  const n = terminals.noteOf;
  assert.equal(n({ tool_name: 'Bash', tool_input: { command: 'rm -f old' } }), 'Wants to run rm -f old');
  assert.equal(n({ tool_name: 'Edit', tool_input: { file_path: '/a/b/pier.js' } }), 'Wants to change pier.js');
  assert.equal(n({ tool_name: 'AskUserQuestion', tool_input: { questions: [{ question: 'Which pier?' }] } }), 'Which pier?');
  assert.equal(n({ last_assistant_message: '\n## **Done**\nmore' }), 'Done');
  assert.equal(n({ last_assistant_message: 'x'.repeat(400) }).length, 160);
  assert.equal(n({ tool_name: 'Bash', tool_input: { command: 'ls\nrm -rf *' } }), 'Wants to run ls ⏎ rm -rf *', 'every line of a command, as it is');
  assert.equal(n({ tool_name: 'Bash', tool_input: { command: 'rm \u202etxt.a' } }), 'Wants to run rm \ufffdtxt.a');
  assert.equal(n({}), '');
});
