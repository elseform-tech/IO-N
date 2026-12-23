import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const { Apps } = createRequire(import.meta.url)('../src/main/apps.js');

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
