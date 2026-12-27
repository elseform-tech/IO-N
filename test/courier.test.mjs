import assert from 'node:assert/strict';
import test from 'node:test';
import { candidates, createCourier, oneLine } from '../src/ui/courier.mjs';

function setUp(state = 'idle') {
  const said = [];
  const stages = [];
  let time = 1000;
  const box = { empty: true };
  const agent = { id: 't-1', kind: 'term', agent: 'claude', state, since: 0, body: { clear: () => box.empty, say: (text, enter) => said.push([text, enter]) } };
  const tiles = new Map([['a@p', { id: 'a@p' }], ['b@p', { id: 'b@p' }], ['t-1', agent]]);
  const courier = createCourier({ tiles, clock: () => time, every: 1e6, told: (from, l) => stages.push([from, l.stage, l.why].filter(Boolean).join(' ')) });
  const pass = (ms = 250) => { time += ms; courier.step(); };
  const become = (s) => { Object.assign(agent, { state: s, since: time + 1 }); pass(); };
  return { said, stages, box, agent, tiles, courier, pass, become };
}

test('a free agent gets it at once, on one line, and it is followed to the end', (t) => {
  const { said, stages, courier, become } = setUp();
  t.after(courier.stop);
  courier.send('a@p', 't-1', 'bigger\n\ttext\x1b[201~ ');
  assert.deepEqual(said, [['bigger text [201~', true]]);
  become('working'); become('asking'); become('working'); become('done'); become('working');
  assert.deepEqual(stages, ['a@p sent', 'a@p working', 'a@p asking', 'a@p working', 'a@p done']);
});

test('nothing is typed while an agent works, asks, or has a draft or menu in its box', (t) => {
  const { said, stages, box, courier, become, pass } = setUp('working');
  t.after(courier.stop);
  courier.send('a@p', 't-1', 'bigger');
  become('asking');
  box.empty = false;
  become('done');
  pass(60_000);
  assert.deepEqual(said, []);
  assert.deepEqual(stages, ['a@p held busy', 'a@p held asking', 'a@p held box']);
  box.empty = true;
  pass();
  assert.deepEqual(said, [['bigger', true]]);
});

test('an agent whose state is unknown has to look ready for a while, and Enter is left to the user', (t) => {
  const { said, stages, box, courier, pass } = setUp(null);
  t.after(courier.stop);
  courier.send('a@p', 't-1', 'bigger');
  pass(2000);
  box.empty = false; pass(); box.empty = true;
  pass(2000); pass(2000);
  assert.deepEqual(said, []);
  pass(2000);
  assert.deepEqual(said, [['bigger', false]]);
  assert.equal(stages.at(-1), 'a@p typed');
  pass(60_001);
  assert.equal(stages.at(-1), 'a@p done', 'it does not wait for ever');
});

test('two for one agent go one after the other', (t) => {
  const { said, courier, become } = setUp();
  t.after(courier.stop);
  courier.send('a@p', 't-1', 'one');
  courier.send('b@p', 't-1', 'two');
  assert.equal(said.length, 1);
  become('working');
  assert.equal(said.length, 1);
  become('done');
  assert.deepEqual(said.map(([x]) => x), ['one', 'two']);
});

test('what an agent leaves behind never reaches its shell', (t) => {
  const { said, stages, agent, tiles, courier, pass } = setUp('working');
  t.after(courier.stop);
  courier.send('a@p', 't-1', 'one');
  Object.assign(agent, { agent: null, state: null });
  pass();
  assert.equal(stages.at(-1), 'a@p lost');
  agent.agent = 'claude'; agent.state = 'working';
  courier.send('a@p', 't-1', 'two');
  courier.recall('a@p');
  courier.send('b@p', 't-1', 'three');
  tiles.delete('b@p');
  agent.state = 'idle';
  pass(10_000);
  assert.deepEqual(said, []);
});

test('the agent that made the app comes first, then the one used last, in this project only', () => {
  const term = (id, used, more) => ({ id, kind: 'term', agent: 'claude', board: 1, used, ...more });
  const all = [term('old', 1), term('new', 9), term('maker', 0), term('shell', 10, { agent: null }), term('far', 11, { board: 2 }), { id: 'app', kind: 'app', board: 1 }];
  assert.deepEqual(candidates(all, 1, 'maker').map((x) => x.id), ['maker', 'new', 'old']);
  assert.deepEqual(candidates(all, 1, 'gone').map((x) => x.id), ['new', 'old', 'maker']);
  assert.equal(oneLine('  a \n b\u0007 '), 'a b');
});
