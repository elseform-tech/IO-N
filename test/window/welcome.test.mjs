import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, until, wait } from './helper.mjs';

test('getting started: install an agent, choose a folder, begin', async (t) => {
  // Pretend agents and installers: one installs, one fails to at first.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  const list = path.join(bin, 'agents.json');
  const put = `printf '#!/bin/sh\\nexit 0\\n' > ${bin}/claude && chmod +x ${bin}/claude`;
  fs.writeFileSync(list, JSON.stringify({
    claude: { name: 'Claude Code', install: `echo fetching; sleep 1; ${put}; echo done` },
    codex: { name: 'Codex', install: 'echo no network; exit 7' },
  }));
  const dir = folder('greenhouse');
  const { app, w, errors, snap } = await launch({ env: { ION_AGENTS: list, ION_DIR: '' }, expect: '#welcome .one' });
  t.after(() => app.close());
  assert.equal(await w.locator('.tile').count(), 0, 'there is no default project');
  assert.deepEqual(await w.locator('.one').allTextContents(), ['Claude Code', 'Codex', 'Terminal']);
  await wait(600); await snap('welcome');

  // The small Ion plays by itself, says what this agent needs to hear, and moves on when a part is pressed.
  const typed = () => w.locator('.t-text .said').first().textContent();
  await until('claude is asked with /ion', async () => await typed() === '/ion a tide clock');
  await until('a place is kept', () => w.locator('.t-screen .waiting').count());
  await until('the app lands', () => w.locator('.t-screen .tide').count(), 9000);
  await w.locator('.one').filter({ hasText: 'Codex' }).click();
  await until('codex is asked in words', async () => await typed() === 'make an Ion app: a tide clock');
  assert.match(await w.locator('.t-parts .on').textContent(), /make an Ion app/);
  await w.locator('.t-parts button').filter({ hasText: 'Answer' }).click();
  await until('the small face asks', () => w.locator('.t-top .face.asking').count());
  assert.equal(await w.locator('.t-parts .on').count(), 1);

  await w.locator('.one').filter({ hasText: 'Codex' }).click();
  assert.equal(await w.locator('.need code').textContent(), 'echo no network; exit 7');
  assert.equal(await w.locator('.pick').isDisabled(), true);
  await w.click('.need .run');
  await until('failure is offered again', () => w.locator('[aria-label="Try again"]').count());
  await w.click('[aria-label="Try again"]');

  await w.locator('.one').filter({ hasText: 'Claude Code' }).click();
  await wait(300); await snap('welcome-install');
  await w.click('.need .run');
  await wait(900); await snap('welcome-installing');
  await until('installed', async () => !(await w.locator('.one.on.missing').count()) && !(await w.locator('.need .term').count()), 15000);
  assert.equal(await w.locator('.pick').isDisabled(), false);

  await w.locator('.one').filter({ hasText: 'Terminal' }).click();
  await app.evaluate(({ dialog }, d) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [d] }); }, dir);
  await w.click('.pick');
  await until('begun', async () => await w.locator('#where').textContent() === 'greenhouse');
  assert.equal(await w.locator('#welcome').count(), 0);
  assert.equal(await w.locator('.tile').count(), 1);
  await wait(700); await snap('begun');
  assert.deepEqual(errors, []);
});

test('getting started holds still for those who ask for less motion', async (t) => {
  const { app, w, errors } = await launch({ env: { ION_DIR: '' }, expect: '#welcome .one' });
  t.after(() => app.close());
  await w.emulateMedia({ reducedMotion: 'reduce' });
  await w.reload();
  await w.locator('.t-screen .tide').waitFor();
  await wait(1500);
  assert.match(await w.locator('.t-parts .on').textContent(), /Ask for an app/);
  for (const part of ['Arrange', 'Switch', 'Answer', 'Ask']) await w.locator('.t-parts button').filter({ hasText: part }).click();
  await w.locator('.t-screen .tide').waitFor();
  assert.deepEqual(errors, []);
});
