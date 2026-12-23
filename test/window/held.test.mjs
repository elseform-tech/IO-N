import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

// `wakes`: whether the project itself was woken by the agent. Otherwise the app only opened, held, where the agent is.
for (const [how, wakeUp, wakes] of [
  ['opening the app', async ({ call }, id) => call('open_ion_app', { id }), false],
  ['leaving out its tile', async ({ anonymous }, id) => anonymous('open_ion_app', { id }), false],
  ['closing the last tile', async ({ call }, id, w) => { await call('list_ion_apps', {}); await w.keyboard.type('exit\n'); }, true],
]) test(`an agent cannot start approved commands by waking a project: ${how}`, async (t) => {
  const [one, two] = ['harbour', 'lantern'].map(folder);
  const ran = () => { try { return fs.readFileSync(path.join(one, 'ran'), 'utf8').length; } catch { return 0; } };
  const feeds = [{ id: 'f', command: ['/bin/sh', '-c', 'printf x >> ran'], every: 3600 }];
  let { app, w, data } = await launch({ env: { ION_DIR: one } });
  t.after(() => app.close().catch(() => {}));
  const first = await tileSocket(w, one);
  const made = await first.call('create_ion_app', { title: 'Probe', html: '<p>probe', feeds });
  await w.click('.gate .run');
  await until('ran once', () => ran() === 1);
  await app.evaluate(({ BrowserWindow }, dir) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir }), two);
  await until('away', async () => await w.locator('#where').textContent() === 'lantern');
  await wait(900);
  await app.close();

  let errors;
  ({ app, w, errors } = await launch({ data, env: { ION_DIR: '' } }));
  assert.equal(await w.locator('#where').textContent(), 'lantern');
  await wakeUp(await tileSocket(w, two), made.id, w);
  await wait(1500);
  assert.equal(ran(), 1);
  if (!wakes) {
    await w.locator('.board:not([hidden]) .gate .run').waitFor();
    assert.equal(fs.existsSync(path.join(two, 'ran')), false, 'nor in the folder it was opened in');
  }
  await w.keyboard.press('Control+u');
  await app.evaluate(({ BrowserWindow }, dir) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir }), one);
  await until('back', async () => await w.locator('#where').textContent() === 'harbour');
  await wait(800);
  if (wakes) {
    assert.equal(ran(), 1, 'visiting the project does not lift it either');
    await w.click('.board:not([hidden]) .gate .run');
  }
  await until('the user can', () => ran() === 2);
  assert.deepEqual(errors, []);
});
