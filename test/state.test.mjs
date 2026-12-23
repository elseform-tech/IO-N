import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import states from '../src/main/state.js';

const { openState } = states;
const fresh = (saved) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionstate-'));
  if (saved) fs.writeFileSync(path.join(dir, 'state.json'), JSON.stringify(saved));
  return dir;
};
const open = (dir, snapshot = () => ({})) => openState({ dir, snapshot });
const read = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'));
const two = { dir: 'x', ratio: 0.5, a: { id: 't-1' }, b: { id: 'tide' } };

test('a first run has no project, and what is kept comes back', () => {
  const dir = fresh();
  const s = open(dir, () => ({ 't-1': { dir: '/a', agent: 'claude', session: 's' } }));
  assert.deepEqual([s.state.projects, s.state.now, s.numbered()], [[], null, []]);
  s.state.projects = [{ id: 'p', dir: '/a', tree: { id: 't-1' }, focus: 't-1' }];
  s.stop();
  assert.deepEqual(open(dir).state.terms['t-1'], { dir: '/a', agent: 'claude', session: 's' });
});

test('terminals of projects not visited are kept, and those that are gone are not', () => {
  const dir = fresh({ projects: [{ id: 'p', dir: '/a', tree: two }], terms: { 't-1': { dir: '/a', agent: null }, 't-9': { dir: '/b', agent: null } } });
  open(dir).stop();
  assert.deepEqual(Object.keys(read(dir).terms), ['t-1']);
});

test('saving waits a moment, and nothing is saved after the last time', async () => {
  const dir = fresh();
  const s = open(dir);
  s.save(); s.save();
  assert.equal(fs.existsSync(path.join(dir, 'state.json')), false);
  await new Promise((r) => { setTimeout(r, 400); });
  assert.equal(read(dir).quiet, false);
  s.state.quiet = true;
  s.stop();
  s.state.quiet = 'later';
  s.save();
  await new Promise((r) => { setTimeout(r, 400); });
  assert.equal(read(dir).quiet, true);
});

test('a layout that cannot be saved does not stop Ion', () => {
  const dir = fresh();
  const s = open(dir);
  fs.chmodSync(dir, 0o500);
  try { s.stop(); } finally { fs.chmodSync(dir, 0o700); }
  assert.equal(fs.existsSync(path.join(dir, 'state.json')), false);
});

test('what older versions saved is understood', () => {
  const { state } = open(fresh({ tree: two, focus: 't-1', terms: { 't-1': { dir: '/a', claude: true }, 't-2': { dir: '/b', claude: false }, 't-3': { dir: '/c', agent: 'gone' } }, folders: [] }));
  assert.deepEqual(state.projects, [{ id: 'p-first', dir: '/a', tree: two, focus: 't-1' }]);
  assert.deepEqual([state.now, state.agent, state.tree], ['p-first', 'claude', undefined]);
  assert.deepEqual(Object.values(state.terms).map((t) => t.agent), ['claude', null, null]);
  assert.equal(open(fresh({ agent: 'gone' })).state.agent, null);
  assert.equal(open(fresh({ agent: 'shell' })).state.agent, 'shell');

  const s = open(fresh({ projects: [{ id: 'p', dir: '/a', tree: two, focus: 'tide' }] }));
  s.seatApps((id) => id === 'tide');
  assert.deepEqual([s.state.projects[0].tree.a.id, s.state.projects[0].tree.b.id, s.state.projects[0].focus], ['t-1', 'tide@p', 'tide@p']);
});

test('projects are numbered as they were opened, and a tile knows its own', () => {
  const s = open(fresh({ now: 'b', projects: [{ id: 'b', dir: '/x/second', made: 2, tree: { id: 't-2' } }, { id: 'a', dir: os.homedir(), made: 1, tree: two }, { id: 'c', dir: '/', made: 3, tree: null }] }));
  assert.deepEqual(s.numbered(), ['~', 'second', '/']);
  assert.deepEqual([s.projectOf('t-1'), s.projectOf('t-2'), s.projectOf('none')], [os.homedir(), '/x/second', '/x/second']);
  for (let i = 0; i < 12; i += 1) s.remember(`/f${i}`);
  s.remember('/f5');
  assert.deepEqual([s.state.folders.length, s.state.folders[0], s.state.folders.filter((f) => f === '/f5').length], [9, '/f5', 1]);
  s.stop();
});
