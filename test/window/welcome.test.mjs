import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, until, wait } from './helper.mjs';

test('getting started: install an agent, choose a folder, begin', async (t) => {
  // Pretend agents and installers: one is there, one installs, one fails to.
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  const list = path.join(bin, 'agents.json');
  const put = `printf '#!/bin/sh\\nexit 0\\n' > ${bin}/claude && chmod +x ${bin}/claude`;
  fs.writeFileSync(list, JSON.stringify({
    claude: { name: 'Claude Code', install: `echo fetching; sleep 1; ${put}; echo done` },
    codex: { name: 'Codex', install: 'echo no network; exit 7' },
    opencode: { name: 'OpenCode', install: 'true' },
  }));
  fs.writeFileSync(path.join(bin, 'opencode'), '#!/bin/sh\necho pretend opencode\nsleep 60\n', { mode: 0o755 });
  const dir = folder('greenhouse');
  const { app, w, errors, snap } = await launch({ env: { ION_AGENTS: list, ION_DIR: '' }, expect: '#welcome .one' });
  t.after(() => app.close());
  assert.equal(await w.locator('.tile').count(), 0, 'there is no default project');
  await w.locator('[aria-pressed="true"]').filter({ hasText: 'OpenCode' }).waitFor(); // the one already here is chosen
  await wait(600); await snap('welcome');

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
