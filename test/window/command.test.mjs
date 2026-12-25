import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { again, folder, launch, until } from './helper.mjs';

test('ion <folder>: opens it at the start, and in the window that is there', async (t) => {
  const [one, two] = ['harbour', 'lantern'].map(folder);
  let { app, w, errors, data } = await launch({ env: { ION_DIR: one } });
  t.after(() => app.close().catch(() => {}));
  const where = () => w.locator('#where').textContent();
  assert.equal(await where(), 'harbour');
  await again(data, `--folder=${two}`);
  await until('it is open', async () => await where() === 'lantern');
  await again(data, `--folder=${one}`);
  await until('back to the one that was open', async () => await where() === 'harbour');
  await again(data);
  await again(data, '--folder=/nowhere/at/all');
  assert.equal(await where(), 'harbour');
  assert.equal((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows())).length, 1);
  assert.deepEqual(errors, []);
  await app.close();

  ({ app, w, errors } = await launch({ data, args: [`--folder=${two}`], env: { ION_DIR: '' }, expect: '.board:not([hidden]) .tile' }));
  await until('the folder it was started for', async () => await where() === 'lantern');
  assert.deepEqual(errors, []);
});

test('ion <folder> before the first setup offers it as the folder', async (t) => {
  const dir = folder('orchard');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho 2.1.9\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'agents.json'), JSON.stringify({ claude: { name: 'Claude Code', install: 'true' } }));
  const { app, w, errors } = await launch({ args: [`--folder=${dir}`], expect: '#welcome', env: { ION_DIR: '', ION_AGENTS: path.join(bin, 'agents.json') } });
  t.after(() => app.close());
  await until('welcome', async () => await w.locator('#welcome').count() === 1);
  await w.locator('.known').first().click();
  await until('its project', async () => await w.locator('#where').textContent() === 'orchard');
  assert.deepEqual(errors, []);
});

test('with every agent removed since, whatever needs one leads to installing it', async (t) => {
  const [one, two] = ['harbour', 'lantern'].map(folder);
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iontest-'));
  fs.writeFileSync(path.join(data, 'state.json'), JSON.stringify({ agent: 'claude', now: 'p', projects: [{ id: 'p', dir: one, tree: { id: 't-1' }, focus: 't-1' }], terms: { 't-1': { dir: one, agent: null } } }));
  const { app, w, errors } = await launch({ data, env: { ION_DIR: '' }, expect: '#welcome .one' });
  t.after(() => app.close());
  const menu = (channel, what) => app.evaluate(({ BrowserWindow }, [c, x]) => BrowserWindow.getAllWindows()[0].webContents.send(c, x), [channel, what]);
  const asked = () => until('asked to install', async () => await w.locator('#welcome .need .run').textContent() === 'Install Claude Code');
  await asked();
  for (const [channel, what] of [['do', 'agent'], ['project', { dir: two }]]) {
    await w.click('#welcome .leave');
    await until('back in the project', async () => await w.locator('#welcome').count() === 0);
    // News of the agents may come before Getting Started has asked for them itself.
    await app.evaluate(({ BrowserWindow }, all) => { for (const [c, x] of all) BrowserWindow.getAllWindows()[0].webContents.send(c, x); }, [[channel, what], ['agents', [{ id: 'claude', installed: false }]]]);
    await asked();
  }
  assert.equal(await w.locator('.tile').count(), 1, 'nothing was started that is not there');
  await w.click('#welcome .leave');
  await menu('do', 'shell');
  await until('a plain terminal still opens', async () => await w.locator('.tile').count() === 2);
  assert.deepEqual(errors, []);
});
