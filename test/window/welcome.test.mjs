import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, until, wait } from './helper.mjs';

test('getting started: install an agent, name a project, begin', async (t) => {
  // Pretend agents and installers: one installs, one fails to at first.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  const list = path.join(bin, 'agents.json');
  // Once installed, this one is signed out until its sign-in command has run.
  fs.writeFileSync(path.join(bin, 'fresh'), `#!/bin/sh
case "$1" in --version) echo 2.1.9 ;; auth) [ -f ${bin}/signed ] && echo '{"loggedIn": true}' || echo '{"loggedIn": false}' ;; esac
`, { mode: 0o755 });
  const put = `cp ${bin}/fresh ${bin}/claude`;
  fs.writeFileSync(path.join(bin, 'other'), `#!/bin/sh
case "$1" in --version) echo 0.9.1 ;; add) sleep 2; touch ${bin}/added ;; list) [ -f ${bin}/added ] && echo '{"installed":[{"pluginId":"ion@ion","enabled":true,"version":"1"}]}' || echo '{"installed":[]}' ;; esac
`, { mode: 0o755 });
  fs.writeFileSync(list, JSON.stringify({
    claude: { name: 'Claude Code', install: `echo fetching; sleep 1; ${put}; echo done`, login: ['auth', 'status'], signin: `echo opening browser; sleep 1; touch ${bin}/signed` },
    codex: { name: 'Codex', install: `[ -f ${bin}/online ] || { echo no network; exit 7; }; cp ${bin}/other ${bin}/codex`, plugin: { id: 'ion@ion', version: '1', files: 'codex', list: ['list'], add: [['add', '{files}']] } },
  }));
  const { app, w, errors, snap, data } = await launch({ env: { ION_AGENTS: list, ION_DIR: '' }, expect: '#welcome .one' });
  t.after(() => app.close());
  assert.equal(await w.locator('.tile').count(), 0, 'there is no default project');
  assert.deepEqual(await w.locator('.one').allInnerTexts().then((all) => all.map((x) => x.replace(/\s*\n\s*/g, ', '))), ['Claude Code, Not installed', 'Codex, Not installed']);
  // With no agent there is one thing to do, and nothing else to read.
  assert.equal(await w.locator('.need .run').textContent(), 'Install Claude Code');
  assert.deepEqual((await w.locator('.need').innerText()).split(/\n+/), ['Comes with the Ion plugin, so you can ask it for apps', 'Install Claude Code'], 'what it gives, and no command');
  for (const later of ['.tour', '.where']) assert.equal(await w.locator(later).isVisible(), false, later);
  await wait(600); await snap('welcome');

  await w.locator('.one').filter({ hasText: 'Codex' }).click();
  await w.click('.need .run');
  await until('failure is offered again', () => w.locator('.need .run').filter({ hasText: 'Try again' }).count());
  assert.equal(await w.locator('.need .term').isVisible(), true, 'and what it said is shown');
  await snap('welcome-failed');
  await w.click('.need .run');

  await w.locator('.one').filter({ hasText: 'Claude Code' }).click();
  await wait(300); await snap('welcome-install');
  await w.click('.need .run');
  await wait(900); await snap('welcome-installing');
  assert.equal(await w.locator('.need .working').innerText(), 'Installing Claude Code');
  assert.equal(await w.locator('.need .term').isVisible(), false, 'only a spinner');
  await w.click('.need .details');
  assert.equal(await w.locator('.need .term').isVisible(), true, 'unless it is asked for');
  await w.click('.need .details');
  // Signing in follows by itself, and can be put off.
  await until('signing in', async () => await w.locator('.need .working').innerText({ timeout: 15000 }) === 'Sign in in your browser', 15000);
  await snap('welcome-signing-in');
  await w.click('.need .stop');
  await until('put off', () => w.locator('.need .run').filter({ hasText: 'Sign in' }).count());
  assert.equal(await w.locator('.where').isVisible(), true);

  // The small Ion plays by itself, says what this agent needs to hear, and moves on when a part is pressed.
  const typed = () => w.locator('.l-said span').first().textContent({ timeout: 6000 });
  await until('claude is asked with /ion', async () => await typed() === '/ion a tide clock');
  await until('a place is kept', () => w.locator('.t-screen .waiting').count());
  await until('the app lands', () => w.locator('.t-screen .tide').count(), 9000);
  assert.equal(await w.locator('.likeness.claude .mascot').count(), 1, 'it looks like Claude Code');
  await snap('welcome-tour');
  await w.locator('.one').filter({ hasText: 'Codex' }).click();
  await until('it looks like Codex', () => w.locator('.likeness.codex').count());
  await until('codex is asked with @Ion', async () => await typed() === '@Ion a tide clock');
  assert.match(await w.locator('.t-parts .on').textContent(), /@Ion a tide clock/);
  await w.locator('.t-parts button').filter({ hasText: 'needs you' }).click();
  await until('the small face asks', () => w.locator('.t-top .face.asking').count());
  assert.equal(await w.locator('.t-top span').textContent(), 'greenhouse', 'the one asking is in another project');
  await until('its question opens in the inbox', async () => /1\. Yes/.test(await w.locator('.t-inbox').textContent({ timeout: 6000 })));
  await until('answered', async () => !(await w.locator('.t-top .face.asking').count()));
  assert.equal(await w.locator('.t-top span').textContent(), 'greenhouse', 'without leaving the project');
  assert.equal(await w.locator('.t-parts .on').count(), 1);
  await w.locator('.one').filter({ hasText: 'Claude Code' }).click();

  await until('asked to sign in', async () => await w.locator('.need .run').textContent() === 'Sign in');
  assert.match(await w.locator('.one.on').innerText(), /Not signed in/);
  await snap('welcome-signin');
  assert.equal(fs.existsSync(path.join(bin, 'signed')), false);
  await w.click('.need .run');
  await until('ready', async () => await w.locator('.need').isHidden() && await w.locator('.where').isVisible(), 12000);
  await snap('welcome-ready');
  assert.match(await w.locator('.one.on').innerText(), /2\.1\.9/);

  // An agent that takes a plugin gets Ion's with it. The project need not wait for that.
  fs.writeFileSync(path.join(bin, 'online'), '');
  await w.locator('.one').filter({ hasText: 'Codex' }).click();
  await w.click('.need .run');
  await until('installing the plugin', async () => await w.locator('.need .working').innerText({ timeout: 15000 }) === 'Installing Ion plugin in Codex', 15000);
  assert.equal(await w.locator('.where').isVisible(), true);
  await snap('welcome-adding');
  await until('added', async () => await w.locator('.need .working').count() === 0 && fs.existsSync(path.join(bin, 'added')));
  // An older plugin is offered as an update.
  const codex = fs.readFileSync(path.join(bin, 'codex'), 'utf8');
  fs.writeFileSync(path.join(bin, 'codex'), codex.replace('"version":"1"', '"version":"0.9"'));
  await w.evaluate(() => window.host.call('agents:check'));
  await until('an update', async () => (await w.locator('.need').innerText()).split(/\n+/).join() === 'A newer Ion plugin is out,Update Ion plugin');
  fs.writeFileSync(path.join(bin, 'codex'), codex);
  await w.evaluate(() => window.host.call('agents:check'));
  await w.locator('.one').filter({ hasText: 'Claude Code' }).click();

  // The first project needs no more than Enter. A name cannot lead anywhere else.
  const name = w.locator('.where input');
  assert.equal(await name.inputValue(), 'default');
  assert.equal(await w.getByLabel('Name your project').inputValue(), 'default', 'and it says what that is');
  assert.doesNotMatch(await w.locator('.setup').innerText(), /[/~$]/, 'no path and no command');
  await name.fill('../out');
  await name.press('Enter');
  await until('refused', async () => /cannot have/.test(await w.locator('.where .said').textContent()));
  await name.fill('default');
  await name.press('Enter');
  await until('begun', async () => await w.locator('#where').textContent() === 'default');
  assert.equal(await w.locator('#welcome').count(), 0);
  assert.equal(await w.locator('.tile').count(), 1);
  const made = path.join(data, 'projects/default');
  assert.equal(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: made, encoding: 'utf8' }).trim(), fs.realpathSync(made), 'a git repository of its own');

  // Another one, from the row of projects: a name, or any folder.
  await w.click('#here');
  await w.locator('.card.plus').click();
  await until('asked for a name', async () => await w.locator('.where input').isVisible() && await w.locator('.where input').inputValue() === '');
  await wait(500); await snap('welcome-another');
  await w.locator('.where input').fill('green house');
  await w.locator('.where .run').click();
  await until('the second', async () => await w.locator('#where').textContent() === 'green house');
  await wait(700); await snap('begun');
  assert.deepEqual(errors, []);
});

test('getting started holds still for those who ask for less motion', async (t) => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  const list = path.join(bin, 'agents.json');
  fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho 2.1.9\n', { mode: 0o755 });
  fs.writeFileSync(list, JSON.stringify({ claude: { name: 'Claude Code', install: 'true' } }));
  const { app, w, errors } = await launch({ env: { ION_AGENTS: list, ION_DIR: '' }, expect: '#welcome .one' });
  t.after(() => app.close());
  await w.emulateMedia({ reducedMotion: 'reduce' });
  await w.reload();
  await w.locator('.t-screen .tide').waitFor();
  await wait(1500);
  assert.match(await w.locator('.t-parts .on').textContent(), /Ask for an app/);
  for (const part of ['Arrange', 'Switch', 'needs you', 'Ask']) await w.locator('.t-parts button').filter({ hasText: part }).click();
  await w.locator('.t-screen .tide').waitFor();
  assert.deepEqual(errors, []);
});

test('the small Ion stops what it was playing, even as an app takes shape', async (t) => {
  const { app, w } = await launch({ env: { ION_DIR: folder('tour') } });
  t.after(() => app.close());
  await w.emulateMedia({ reducedMotion: 'no-preference' }); // without motion it is a still picture
  const played = await w.evaluate(async () => {
    const { Tour } = await import('./welcome/tour.mjs');
    const { Forming } = await import('./tiles/forming.mjs');
    const tour = new Tour('claude', { claude: '/ion' });
    document.body.append(tour.el);
    tour.wait = (ms) => Tour.prototype.wait.call(tour, ms / 20);
    tour.parts[0].ms = 0;
    const parts = [];
    const { play } = tour;
    tour.play = (i) => { parts.push(i); return play.call(tour, i); };
    const { gather } = Forming.prototype;
    const gathering = new Promise((done, late) => {
      Forming.prototype.gather = function noted(d) { setTimeout(done, 20); return gather.call(this, d); };
      setTimeout(() => late(new Error('no app took shape')), 8000);
    });
    tour.show(true);
    await gathering;
    tour.show(false); // as when a project is opened
    await new Promise((done) => { setTimeout(done, 600); });
    tour.end();
    return parts;
  });
  assert.deepEqual(played, [0], 'nothing more is played once it is out of sight');
});
