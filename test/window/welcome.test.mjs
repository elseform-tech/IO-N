import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { launch, until, wait } from './helper.mjs';

test('getting started: install an agent, name a project, begin', async (t) => {
  // Pretend agents and installers: one installs, one fails to at first.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  const list = path.join(bin, 'agents.json');
  // Once installed, this one is signed out until its sign-in command has run.
  fs.writeFileSync(path.join(bin, 'fresh'), `#!/bin/sh
case "$1" in --version) echo 2.1.9 ;; auth) [ -f ${bin}/signed ] && echo '{"loggedIn": true}' || echo '{"loggedIn": false}' ;; esac
`, { mode: 0o755 });
  const put = `cp ${bin}/fresh ${bin}/claude`;
  fs.writeFileSync(list, JSON.stringify({
    claude: { name: 'Claude Code', install: `echo fetching; sleep 1; ${put}; echo done`, login: ['auth', 'status'], signin: `echo opening browser; sleep 1; touch ${bin}/signed` },
    codex: { name: 'Codex', install: 'echo no network; exit 7' },
  }));
  const { app, w, errors, snap, data } = await launch({ env: { ION_AGENTS: list, ION_DIR: '' }, expect: '#welcome .one' });
  t.after(() => app.close());
  assert.equal(await w.locator('.tile').count(), 0, 'there is no default project');
  assert.deepEqual(await w.locator('.one').allInnerTexts().then((all) => all.map((x) => x.replace(/\s*\n\s*/g, ', '))), ['Claude Code, Not installed', 'Codex, Not installed']);
  // With no agent there is one thing to do, and nothing else to read.
  assert.equal(await w.locator('.need .run').textContent(), 'Install Claude Code');
  assert.match(await w.locator('.need code').textContent(), /^echo fetching/);
  assert.equal(await w.locator('.need p').count(), 0);
  for (const later of ['.tour', '.where']) assert.equal(await w.locator(later).isVisible(), false, later);
  await wait(600); await snap('welcome');

  await w.locator('.one').filter({ hasText: 'Codex' }).click();
  assert.equal(await w.locator('.need code').textContent(), 'echo no network; exit 7');
  await w.click('.need .run');
  await until('failure is offered again', () => w.locator('.need .run').filter({ hasText: 'Try again' }).count());
  await snap('welcome-failed');
  await w.click('.need .run');

  await w.locator('.one').filter({ hasText: 'Claude Code' }).click();
  await wait(300); await snap('welcome-install');
  await w.click('.need .run');
  await wait(900); await snap('welcome-installing');
  assert.match(await w.locator('.need code').textContent(), /^echo fetching/, 'the command stays in sight while it runs');
  await until('installed', async () => await w.locator('.need .run').textContent({ timeout: 15000 }) === 'Continue', 15000);
  assert.equal(await w.locator('.need .term').count(), 1, 'what it said stays until it has been read');
  await snap('welcome-installed');
  await w.click('.need .run');
  assert.equal(await w.locator('.need .term').count(), 0);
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

  // Installed is not yet usable: signing in is the next step, and can be put off.
  await until('asked to sign in', async () => await w.locator('.need .run').textContent() === 'Sign in');
  assert.match(await w.locator('.one.on').innerText(), /Not signed in/);
  await snap('welcome-signin');
  await w.click('.need .run');
  await w.click('.need .stop');
  await until('put off', () => w.locator('.need .run').filter({ hasText: 'Sign in' }).count());
  assert.equal(fs.existsSync(path.join(bin, 'signed')), false);
  await w.click('.need .run');
  await until('ready', async () => await w.locator('.need').isHidden() && await w.locator('.where').isVisible(), 12000);
  await snap('welcome-ready');
  assert.match(await w.locator('.one.on').innerText(), /2\.1\.9/);

  // The first project needs no more than Enter. A name cannot lead anywhere else.
  const name = w.locator('.where input');
  assert.equal(await name.inputValue(), 'default');
  const [edge, start] = [await w.evaluate(() => innerWidth), await w.locator('.where .run').boundingBox()];
  assert.ok(start.x + start.width < edge, 'however long the path is');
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
