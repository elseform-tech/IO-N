// How the work grows with the size of the job. Steps are counted rather than timed, so a slow computer changes nothing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import * as L from '../src/ui/layout.mjs';

const { Apps } = createRequire(import.meta.url)('../src/main/apps.js');

/** Counts every look at a tree. */
function counted(tree) {
  let looks = 0;
  const watch = (t) => (t && typeof t === 'object' ? new Proxy(t, { get(o, k) { looks += 1; return watch(o[k]); } }) : t);
  return { tree: watch(tree), looks: () => looks };
}
function tiles(n) {
  let t = { id: 't0' };
  for (let i = 1; i < n; i += 1) t = L.insert(t, `t${Math.floor((i - 1) / 2)}`, `t${i}`, i % 2 ? 'right' : 'bottom');
  return t;
}
const box = { x: 0, y: 0, w: 1e6, h: 1e6 };

for (const [name, work] of Object.entries({
  measure: (t) => L.measure(t, box, 8), remove: (t) => L.remove(t, 't0'), swap: (t) => L.swap(t, 't0', 't1'), ids: (t) => L.ids(t), insert: (t) => L.insert(t, 't0', 'new', 'left'),
})) {
  test(`tiles: ten times as many make ${name} no more than ten times the work`, () => {
    const cost = (n) => { const c = counted(tiles(n)); work(c.tree); return c.looks(); };
    assert.ok(cost(300) <= cost(30) * 11, `${cost(30)} looks for 30 tiles, ${cost(300)} for 300`);
  });
}

/** How often the disk is touched while something is done. */
function touches(work) {
  const names = ['writeFileSync', 'readFileSync', 'readdirSync', 'renameSync', 'mkdirSync', 'statSync', 'openSync'];
  const real = Object.fromEntries(names.map((n) => [n, fs[n]]));
  let n = 0;
  for (const k of names) fs[k] = (...a) => { n += 1; return real[k](...a); };
  try { work(); } finally { Object.assign(fs, real); }
  return n;
}
function withApps(n) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionscale-'));
  const apps = new Apps({ dir, send() {}, env: async () => process.env });
  for (let i = 0; i < n; i += 1) apps.create({ title: `App ${i}`, html: '<p>', dir });
  return { apps, dir, one: [...apps.all.values()][0] };
}

test('apps: making, changing and closing one takes the same however many there are', () => {
  const cost = (n) => { const { apps, dir, one } = withApps(n); return [() => apps.create({ title: 'New', html: '<p>', dir }), () => apps.update({ id: one.id, html: '<p>2' }), () => apps.close(one)].map(touches); };
  assert.deepEqual(cost(50), cost(5));
});

test('apps: telling an agent about all of them grows no faster than their number', () => {
  const cost = (n) => { const { apps, dir } = withApps(n); return touches(() => [...apps.all.values()].map((a) => apps.describe(a, dir))); };
  assert.ok(cost(50) <= cost(5) * 10, `${cost(5)}, then ${cost(50)}`);
});

test('apps: a hundred changes leave ten earlier versions, and the last costs what the twentieth did', () => {
  const { apps, dir, one } = withApps(1);
  const cost = Array.from({ length: 100 }, (_, i) => touches(() => apps.update({ id: one.id, html: `<p>${i}` })));
  assert.equal(fs.readdirSync(path.join(dir, 'apps', one.id, 'versions')).length, 10);
  assert.equal(cost.at(-1), cost[20]);
});
