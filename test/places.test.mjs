import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const { Apps, ties } = createRequire(import.meta.url)('../src/main/apps.js');
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
const make = (dir, sent = []) => new Apps({ dir, send: (c, p) => sent.push([c, p]), env: async () => process.env });
const settle = () => new Promise((r) => { setTimeout(r, 300); });

test('one app in two projects: its own folder, approval and notes in each', async () => {
  const [data, one, two] = [fresh(), fresh(), fresh()];
  const ran = (d) => { try { return fs.readFileSync(path.join(d, 'ran'), 'utf8').length; } catch { return 0; } };
  const sent = [];
  const apps = make(data, sent);
  const a = apps.create({ title: 'Probe', html: 'one', dir: one, feeds: [{ id: 'f', command: ['/bin/sh', '-c', 'printf x >> ran; pwd'], every: 3600 }] });
  apps.approve(a, apps.hash(a, one), {}, one);
  apps.open(a, undefined, 'user', two);
  await settle();
  assert.deepEqual([ran(one), ran(two)], [1, 0], 'a new folder asks');
  assert.equal(apps.view(a, two).dir, two);
  apps.approve(a, apps.hash(a, one), {}, two);
  assert.ok(!apps.approved(a, two), 'leave for one folder is no leave for another');
  apps.approve(a, apps.hash(a, two), {}, two);
  await settle();
  assert.deepEqual([ran(one), ran(two)], [1, 1]);
  assert.deepEqual(sent.filter(([c]) => c === 'feed').map(([, p]) => [p.project, p.data.trim() === fs.realpathSync(p.project)]), [[one, true], [two, true]]);

  await apps.answer(a, 'save', { name: 'n', value: '1' }, one);
  assert.equal(await apps.answer(a, 'load', { name: 'n' }, two), null);
  apps.close(a, one);
  assert.deepEqual([apps.view(a, one).open, apps.view(a, two).open], [false, true]);

  // An update reaches the other project too, and new commands wait in both.
  apps.update({ id: a.id, project: one, feeds: [{ id: 'f', command: ['true'], every: 3600 }] });
  assert.deepEqual([apps.approved(a, one), apps.approved(a, two)], [false, false]);
  assert.ok(sent.some(([c, p]) => c === 'app:show' && p.app.project === two && p.app.version === 2));
  apps.stopAll();

  const later = make(data);
  assert.equal(await (async () => { const b = later.need(a.id); later.approve(b, later.hash(b, one), {}, one); return later.answer(b, 'load', { name: 'n' }, one); })(), '1');
  later.stopAll();
});

test('sites are allowed once for every project, and notes without commands are shared', async () => {
  const [data, one, two] = [fresh(), fresh(), fresh()];
  const apps = make(data);
  const a = apps.create({ title: 'Tide', html: 'one', dir: one, access: [{ host: 'a.example' }] });
  apps.open(a, undefined, 'user', two);
  assert.ok(!apps.approved(a, two));
  apps.approve(a, apps.hash(a, two), {}, two);
  assert.ok(apps.approved(a, one) && apps.approved(a, two));
  await apps.answer(a, 'save', { name: 'n', value: '1' }, one);
  assert.equal(await apps.answer(a, 'load', { name: 'n' }, two), '1');
  apps.discard(a);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, 'approvals.json'))), []);
});

test('versions: ten are kept, going back can be undone, and old commands ask again', async () => {
  const data = fresh();
  const apps = make(data);
  const feeds = [{ id: 'f', command: ['true'], every: 3600 }];
  const a = apps.create({ title: 'Probe', html: 'v0', dir: data, feeds });
  apps.approve(a, apps.hash(a));
  apps.update({ id: a.id, html: 'v0' });
  assert.equal(apps.versions(a).length, 0, 'nothing changed');
  apps.update({ id: a.id, title: 'Renamed', html: 'v1', feeds: [] });
  assert.ok(apps.approved(a));
  const [first] = apps.versions(a);
  assert.equal(first.title, 'Probe');
  apps.revert(a, first.n);
  assert.deepEqual([a.title, a.html, a.feeds, a.at], ['Probe', 'v0', feeds, first.at]);
  assert.ok(!apps.approved(a), 'as after any change of commands');
  assert.deepEqual(apps.versions(a).map((v) => v.title), ['Renamed']);
  apps.revert(a, apps.versions(a)[0].n);
  assert.equal(a.html, 'v1', 'and forward again');
  for (let i = 2; i < 20; i++) apps.update({ id: a.id, html: `v${i}` });
  assert.equal(apps.versions(a).length, 10);
  assert.equal(make(data).need(a.id).html, 'v19');
  assert.throws(() => apps.revert(a, '../../manifest'));
  apps.discard(a);
  assert.ok(!fs.existsSync(path.join(data, 'apps', a.id)));
});

test('an app from before keeps its approval, hold and notes', async () => {
  const data = fresh();
  const apps = make(data);
  const a = apps.create({ title: 'Old', html: 'one', dir: data, feeds: [{ id: 'f', command: ['true'], every: 3600 }] });
  apps.approve(a, apps.hash(a));
  apps.stopAll();
  const folder = path.join(data, 'apps', a.id);
  const write = (held) => fs.writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({ title: 'Old', dir: data, feeds: a.feeds, held }));
  write(false);
  fs.writeFileSync(path.join(folder, 'data.json'), '{"n":"1"}');
  const next = make(data);
  assert.ok(next.approved(next.need(a.id)));
  assert.equal(await next.answer(next.need(a.id), 'load', { name: 'n' }), '1');
  assert.equal(await (async () => { const b = next.need(a.id); next.open(b, undefined, 'user', '/tmp'); next.approve(b, next.hash(b, '/tmp'), {}, '/tmp'); next.stopAll(); return next.answer(b, 'load', { name: 'n' }, '/tmp'); })(), null, 'they are about the old folder');
  write(true);
  const held = make(data);
  assert.ok(!held.approved(held.need(a.id)));
});

test('what ties an app to a project is pointed out', () => {
  const app = (html, command = []) => ({ title: 'x', html, feeds: [{ command }] });
  const of = (a) => ties(a, '/Users/me/harbour', '/Users/me');
  assert.deepEqual(of(app('<p>git', ['git', 'log'])), []);
  assert.deepEqual(of(app('the harbour app')), ['the name "harbour"']);
  assert.deepEqual(of(app('harbours')), []);
  assert.equal(of(app('', ['cat', '/Users/me/harbour/a'])).length, 2);
  assert.deepEqual(of(app('', ['cat', '/Users/me/other/a'])), ['a path in /Users/me']);
  assert.deepEqual(ties(app('', ['ls']), '/Users/me', '/Users/me'), []);
});
