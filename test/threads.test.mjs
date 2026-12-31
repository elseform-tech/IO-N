import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import threadsModule from '../src/main/threads.js';

const { Threads } = threadsModule;
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ionthread-'));
function make() {
  const store = { state: { threads: {} }, saved: 0, save() { this.saved += 1; } };
  const threads = new Threads(store);
  const dir = folder();
  const open = (agent, ask, where = dir) => threads.opening({ thread: 'tide-1', agent, ask, dir: where });
  const hear = (agent, session, prompt, more) => threads.heard({ thread: 'tide-1', agent, session, dir }, { hook_event_name: 'UserPromptSubmit', session_id: session, prompt, ...more });
  return { store, threads, dir, open, hear };
}

test('a thread begins with what is asked, and is taken up again where it was', () => {
  const { store, threads, dir, open, hear } = make();
  const first = open('claude', ' bigger ');
  assert.deepEqual([first.ask, first.session, first.dir, first.project], ['About the Ion app tide-1: bigger', null, dir, dir]);
  hear('claude', 's1', first.ask);
  assert.deepEqual(store.state.threads['tide-1'], { agent: 'claude', sessions: { claude: { id: 's1', dir } }, asked: [{ agent: 'claude', said: 'bigger' }] });
  const elsewhere = folder();
  const again = open('claude', 'red', elsewhere);
  assert.deepEqual([again.session, again.dir, again.project], ['s1', dir, elsewhere], 'in the folder the conversation began in');
  assert.equal(again.ask, `About the Ion app tide-1, open in ${elsewhere}: red`);
  hear('claude', 's1', again.ask);
  assert.equal(store.state.threads['tide-1'].asked.at(-1).said, 'red');
  fs.rmSync(dir, { recursive: true });
  assert.deepEqual([open('claude', 'x', elsewhere).session, open('claude', 'x', elsewhere).dir], [null, elsewhere], 'unless that is gone');
  assert.deepEqual(threads.agents(), { 'tide-1': { agent: 'claude', kept: false } });
});

test('a conversation is opened again as it was, with nothing asked', () => {
  const { threads, dir, open, hear } = make();
  const kept = () => threads.agents()['tide-1'].kept;
  open('claude', 'bigger');
  assert.equal(kept(), false, 'nothing has arrived yet');
  hear('claude', 's1', 'About the Ion app tide-1: bigger');
  assert.equal(kept(), true);
  const elsewhere = folder();
  const back = open('claude', null, elsewhere);
  assert.deepEqual([back.ask, back.session, back.dir, back.project], ['', 's1', dir, elsewhere]);
  open('codex', 'blue');
  assert.equal(kept(), false, 'Codex has yet to be heard');
  hear('codex', 'c1', 'blue');
  assert.equal(kept(), true);
  open('claude', 'red');
  assert.equal(kept(), false, 'Claude has to be told what it missed');
  hear('claude', 's1', 'red');
  fs.rmSync(dir, { recursive: true });
  assert.equal(kept(), false, 'nor where its folder is gone');
});

test('another agent is told what it missed, and only that', () => {
  const { store, open, hear } = make();
  hear('claude', 's1', 'About the Ion app tide-1: bigger');
  hear('claude', 's1', 'no,\n smaller');
  const codex = open('codex', 'blue');
  assert.equal(codex.session, null);
  assert.match(codex.ask, /^About the Ion app tide-1: blue\n\n\(Asked of another agent before this[^\n]*\n- bigger\n- no, smaller\)$/);
  hear('codex', 'c1', codex.ask);
  assert.equal(store.state.threads['tide-1'].asked.at(-1).said, 'blue', 'what Ion added is not taken for the user\'s words');
  const back = open('claude', 'green');
  assert.equal(back.session, 's1');
  assert.match(back.ask, /:\n- blue\)$/);
  for (let i = 0; i < 30; i += 1) hear('claude', 's1', 'n'.repeat(900));
  assert.deepEqual([store.state.threads['tide-1'].asked.length, store.state.threads['tide-1'].asked[0].said.length], [12, 300]);
});

test('only a thread is noted, and it can be dropped and forgotten', () => {
  const { store, threads, dir, hear } = make();
  threads.heard(undefined, { hook_event_name: 'UserPromptSubmit' });
  threads.heard({ agent: 'claude', session: 's', dir }, { hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: 'x' });
  hear('claude', 's1', 'x', { session_id: 'other' });
  hear('claude', 's1', 'x', { hook_event_name: 'Stop' });
  assert.deepEqual(store.state.threads, {});
  hear('claude', 's1', 'x');
  assert.deepEqual([threads.drop('tide-1', 'claude'), threads.drop('tide-1', 'claude')], [true, false]);
  threads.forget('tide-1');
  assert.deepEqual(store.state.threads, {});
});
