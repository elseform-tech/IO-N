import assert from 'node:assert/strict';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';
import { pretend } from './pretend.mjs';

test('Ion on an app is the one place to ask: it opens by key or press, keeps a draft, and never moves the app', async (t) => {
  const dir = folder('change');
  const { env, started } = pretend();
  const { app, w, errors, snap } = await launch({ env: { ION_DIR: dir, ...env } });
  t.after(() => app.close());
  const { call } = await tileSocket(w, dir);
  await w.click('#new-claude');
  await until('an agent in the project', () => started().length === 1);
  await call('create_ion_app', { title: 'Tide clock', html: '<p>tide</p>' });
  await w.locator('.change .ask').waitFor();
  assert.deepEqual([await w.locator('.change .wear').count(), await w.locator('#brand .wear').count()], [1, 0], 'it is told from Ion itself');

  await w.locator('.tile:has(iframe)').click();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('change'));
  const text = w.locator('.change .box > textarea');
  await text.waitFor();
  assert.deepEqual(await w.locator('.change .to button:not(.go)').evaluateAll((all) => all.map((b) => b.title)), ['Claude', 'Codex'], 'the agent in the project is no other choice');
  await w.keyboard.type('wider');
  await wait(300); await snap('change-box');
  assert.equal(await w.locator('.fill:has(iframe)').evaluate((f) => f.scrollHeight - f.clientHeight), 0, 'the app cannot slip out of place');
  await w.keyboard.press('Escape');
  assert.equal(await w.locator('.change .box:not(.away)').count(), 0);
  await w.click('.change .ask');
  assert.equal(await text.inputValue(), 'wider');
  await w.keyboard.type('!');
  await w.keyboard.press('Enter');
  await until('its own thread', () => started().length === 2);
  assert.match(started()[1].ask, /: wider!$/);
  assert.ok(started()[1].thread && !started()[0].thread);
  assert.deepEqual(errors, []);
});
