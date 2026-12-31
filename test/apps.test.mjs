import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Apps } = require('../src/main/apps.js');
const { openKeys } = require('../src/main/keys.js');

test('an agent cannot restart commands the user once approved; the user can', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
  const ran = () => { try { return fs.readFileSync(path.join(dir, 'ran'), 'utf8').length; } catch { return 0; } };
  const settle = () => new Promise((r) => { setTimeout(r, 400); });
  const apps = new Apps({ dir, send() {}, env: async () => process.env });
  const a = apps.create({ title: 'Probe', glyph: 'M4 12h16', html: '<p>', dir, feeds: [{ id: 'f', command: ['/bin/sh', '-c', 'printf x >> ran'], every: 3600 }] });
  await settle();
  assert.equal(ran(), 0, 'a new app waits');
  apps.approve(a, apps.hash(a));
  await settle();
  assert.equal(ran(), 1);

  apps.close(a);
  apps.open(a, 't', 'agent');
  await settle();
  assert.equal(ran(), 1, 'opened by an agent');
  assert.equal(apps.view(a).approved, false);
  apps.update({ id: a.id, html: '<p>new' });
  await settle();
  assert.equal(ran(), 1, 'changing it is no way round');
  apps.close(a);
  apps.update({ id: a.id, html: '<p>newer' });
  await settle();
  assert.equal(ran(), 1, 'nor is changing it while it is put away');
  apps.approve(a, apps.hash(a));
  await settle();
  assert.equal(ran(), 2, 'run pressed');

  apps.update({ id: a.id, html: '<p>newest' });
  assert.equal(apps.view(a).approved, true, 'an app that is running stays approved when its looks change');
  const { feeds } = a;
  apps.update({ id: a.id, feeds: [] });
  apps.update({ id: a.id, feeds });
  assert.equal(apps.view(a).approved, false, 'commands taken out and put back');
  apps.open(a);
  assert.equal(apps.view(a).approved, false, 'bringing its project back does not lift the hold');
  apps.close(a);
  const later = new Apps({ dir, send() {}, env: async () => process.env });
  later.open(later.need(a.id));
  assert.equal(later.view(later.need(a.id)).approved, false, 'nor does starting Ion again');
  later.open(later.need(a.id), undefined, 'user');
  assert.equal(later.view(later.need(a.id)).approved, true, 'opened by the user');
  later.close(later.need(a.id));
});

test('a failed command leaves no arguments in the log', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
  const { openLog, logFile, log } = createRequire(import.meta.url)('../src/main/log.js');
  openLog(dir);
  log('info', 'started');
  const told = [];
  const apps = new Apps({ dir, send: (channel, m) => told.push([channel, m]), env: async () => process.env });
  const a = apps.create({ title: 'Probe', html: '<p>', dir, feeds: [{ id: 'f', command: ['/bin/sh', '-c', 'echo secret-answer >&2; exit 1', 'secret-word'], every: 3600 }] });
  apps.approve(a, apps.hash(a));
  for (let i = 0; i < 50 && !told.some(([c]) => c === 'feed'); i += 1) await new Promise((r) => { setTimeout(r, 50); });
  assert.ok(told.some(([c, m]) => c === 'feed' && m.error), 'it failed');
  assert.doesNotMatch(fs.readFileSync(logFile(), 'utf8'), /secret/);
  apps.stopAll();
});

test('a damaged app is left out and kept, and the others still open', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
  const open = () => new Apps({ dir, send() {}, env: async () => process.env });
  const first = open();
  const [good, bad] = ['Good', 'Bad'].map((title) => first.create({ title, html: `<p>${title}`, dir }));
  fs.writeFileSync(path.join(dir, 'apps', bad.id, 'manifest.json'), '{"title":');
  fs.writeFileSync(path.join(dir, 'approvals.json'), '{}');
  assert.deepEqual([...open().all.keys()], [good.id]);
  assert.equal(fs.readFileSync(path.join(dir, 'apps', bad.id, 'index.html'), 'utf8'), '<p>Bad');
  assert.ok(fs.existsSync(path.join(dir, 'apps', bad.id, 'manifest.json.damaged')));
});

test('going back is a change like any other: what an update would ask about, it asks about', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionback-'));
  const apps = new Apps({ dir, send() {}, env: () => new Promise(() => {}) });
  const a = apps.create({ title: 'x', html: 'one', dir, feeds: [{ id: 'f', command: ['true'], every: 60 }] });
  apps.approve(a, apps.hash(a));
  apps.update({ id: a.id, html: 'two' });
  apps.revert(a, 1);
  assert.deepEqual([a.html, apps.approved(a)], ['one', true], 'the same commands');
  apps.update({ id: a.id, feeds: [{ id: 'f', command: ['false'], every: 60 }] });
  apps.approve(a, apps.hash(a));
  apps.close(a);
  apps.revert(a, apps.past(a)[0]);
  assert.deepEqual([a.feeds[0].command, apps.approved(a), apps.place(a).open], [['true'], false, false], 'even to commands allowed before, and it is not opened');
  assert.throws(() => apps.revert(a, 99), /gone/);
  assert.throws(() => apps.revert(a, '../../x'), /gone/);
  apps.stopAll();
});

test('a version keeps its number, and going back loses none', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionback-'));
  const apps = new Apps({ dir, send() {}, env: () => new Promise(() => {}) });
  const a = apps.create({ title: 'x', html: '1', dir });
  for (let i = 2; i <= 11; i += 1) apps.update({ id: a.id, html: String(i) });
  assert.deepEqual([apps.number(a), apps.past(a)], [11, [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]]);
  apps.revert(a, 10);
  assert.deepEqual([a.html, apps.number(a), apps.past(a)], ['10', 12, [11, 9, 8, 7, 6, 5, 4, 3, 2, 1]]);
  assert.equal(apps.earlier(a, 11).html, '11');
  apps.revert(a, 11);
  assert.deepEqual([a.html, apps.past(a)], ['11', [12, 9, 8, 7, 6, 5, 4, 3, 2, 1]]);
});

test('an app says how it is doing until it starts again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionback-'));
  const apps = new Apps({ dir, send() {}, env: () => new Promise(() => {}) });
  const a = apps.create({ title: 'x', html: '1', dir });
  const how = () => { const { blank, trouble } = apps.describe(a, dir); return [!!blank, trouble]; };
  apps.health(a, { blank: true }, dir);
  apps.health(a, { trouble: 'n'.repeat(500) }, dir);
  assert.deepEqual(how(), [true, 'n'.repeat(140)]);
  apps.health(a, { trouble: { not: 'text' } }, dir);
  assert.deepEqual(how(), [true, undefined]);
  apps.update({ id: a.id, html: '2' });
  assert.deepEqual(how(), [false, undefined]);
});

test('of two agents changing one app, the second has to see what the first did', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionback-'));
  const apps = new Apps({ dir, send() {}, env: () => new Promise(() => {}) });
  const a = apps.create({ title: 'x', html: '1', dir });
  const { version } = apps.describe(a, dir);
  apps.update({ id: a.id, html: '2', based_on: version });
  assert.throws(() => apps.update({ id: a.id, html: '3', based_on: version }), /now version 2, and your change is based on 1/);
  assert.equal(a.html, '2');
  apps.update({ id: a.id, html: '3', based_on: apps.describe(a, dir).version });
  assert.equal(a.html, '3');
  apps.revert(a, 1);
  assert.throws(() => apps.update({ id: a.id, html: '4', based_on: 3 }), /has changed/, 'going back is a change too');
});

test('a new app is empty until its first version, which must be whole and is not kept as an earlier one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
  const apps = new Apps({ dir, send() {}, env: async () => process.env });
  const a = apps.blank(dir);
  assert.equal(apps.face(a).blank, true);
  assert.throws(() => apps.update({ id: a.id, based_on: 1, html: '<p>tide</p>' }), /title, glyph and html together/);
  apps.update({ id: a.id, based_on: 1, title: 'Tide', glyph: 'M4 12h16', html: '<p>tide</p>' });
  assert.deepEqual([apps.face(a).blank, apps.past(a).length, apps.number(a)], [false, 0, 1]);
  apps.update({ id: a.id, based_on: 1, html: '<p>tides</p>' });
  assert.equal(apps.past(a).length, 1);
});

test('one site it may send to, or has a key for, is enough for new code to ask again', () => {
  for (const more of [{ send: true }, { key: { name: 'x-key', in: 'header' } }]) {
    const apps = new Apps({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-')), send() {}, env: async () => process.env });
    const a = apps.create({ title: 'Two sites', html: '<p>', dir: '/one', access: [{ host: 'reads.example' }, { host: 'more.example', ...more }] });
    apps.approve(a, apps.hash(a));
    assert.equal(apps.approved(a, '/one'), true);
    apps.update({ id: a.id, html: '<p>new' });
    assert.equal(apps.approved(a, '/one'), false, JSON.stringify(more));
  }
});

test('the key for a site an app no longer names is forgotten, and the others are kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionapps-'));
  const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: String };
  const key = { name: 'x-key', in: 'header' };
  const keys = openKeys(dir, safe);
  const apps = new Apps({ dir, send() {}, env: async () => process.env, keys });
  const [stays, goes, plain] = ['stays.example', 'goes.example', 'plain.example'];
  const a = apps.create({ title: 'Keys', html: '<p>', dir: '/one', access: [stays, goes, plain].map((host) => ({ host, key })) });
  apps.approve(a, apps.hash(a), { [stays]: 'one', [goes]: 'two', [plain]: 'three' });
  assert.deepEqual([stays, goes, plain].map((h) => keys.get(a.id, h)), ['one', 'two', 'three']);
  apps.update({ id: a.id, access: [{ host: stays, key }, { host: plain }] });
  // Both as Ion runs and as it would find them when next opened.
  for (const k of [keys, openKeys(dir, safe)]) assert.deepEqual([stays, goes, plain].map((h) => k.get(a.id, h)), ['one', null, null]);
});
