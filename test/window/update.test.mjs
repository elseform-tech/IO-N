import assert from 'node:assert/strict';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

test('ion: its version, a download that says how far it is, and relaunching', async (t) => {
  const dir = folder('update');
  const { app, w, errors, snap } = await launch({ env: { ION_DIR: dir } });
  t.after(() => app.close());
  const version = await app.evaluate(({ app: a }) => a.getVersion());
  const chip = w.locator('#update');
  const row = w.locator('.agent.ion');
  const tell = (state) => app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0].webContents.send('ion', s), { version, why: null, failed: null, ...state });
  // What the main process is asked to do is noted down, as there is nothing to relaunch into here.
  await app.evaluate(({ ipcMain }) => { globalThis.asked = 0; ipcMain.removeHandler('ion:relaunch'); ipcMain.handle('ion:relaunch', () => { globalThis.asked += 1; }); ipcMain.removeHandler('ion'); ipcMain.handle('ion', () => globalThis.ionState); });
  const relaunched = () => app.evaluate(() => globalThis.asked);
  const now = async (state) => { await app.evaluate((_e, s) => { globalThis.ionState = s; }, { version, why: null, failed: null, ...state }); await tell(state); };

  assert.equal(await chip.isVisible(), false, 'nothing to say, so nothing is there');
  await now({ phase: 'current' });
  await w.click('#agents');
  await until('version', async () => (await row.innerText()).includes(version) && (await row.innerText()).includes('Up to date'));
  await wait(400); await snap('update-current');

  await now({ phase: 'downloading', next: '9.9.9', percent: 43 });
  await until('how far', async () => await chip.textContent() === '43%');
  assert.match(await row.innerText(), /Downloading 9\.9\.9, 43%/);
  await wait(200); await snap('update-downloading');
  await now({ phase: 'failed', failed: 'Could not reach GitHub' });
  await until('why it failed', async () => /Could not reach GitHub/.test(await row.innerText()));
  assert.equal(await chip.isVisible(), false);
  await w.keyboard.press('Escape');

  await now({ phase: 'ready', next: '9.9.9', percent: 100 });
  await until('ready', async () => /^Relaunch to update/.test(await chip.getAttribute('aria-label')));
  const size = await chip.boundingBox();
  const other = await w.locator('#agents').boundingBox();
  assert.deepEqual([size.width, size.height], [other.width, other.height], 'as small as the icons beside it');
  await wait(200); await snap('update-ready');
  // With an agent at work it is asked twice; otherwise one press is enough.
  const { hook } = await tileSocket(w, dir);
  await hook('SessionStart', { source: 'startup' });
  await hook('UserPromptSubmit', { prompt: 'hello' });
  await until('at work', () => w.locator('.edge.working').count());
  await chip.click();
  await until('asked twice', async () => await chip.textContent() === 'Interrupt an agent?');
  await snap('update-busy');
  assert.equal(await relaunched(), 0);
  await chip.click();
  await until('relaunched', async () => await relaunched() === 1);
  await hook('Stop', {});
  await until('done', async () => !(await w.locator('.edge.working').count()));
  await chip.click();
  await until('one press', async () => await relaunched() === 2);

  await now({ why: 'place', phase: 'idle' });
  await until('where it cannot update', async () => /Move Ion to Applications/.test(await chip.getAttribute('aria-label')));
  await app.evaluate(({ ipcMain }) => { ipcMain.removeHandler('ion:move'); ipcMain.handle('ion:move', () => new Promise((done) => { setTimeout(done, 700, false); })); });
  await chip.click();
  await until('it says so while moving', async () => await chip.getAttribute('aria-label') === 'Moving Ion');
  await until('and offers it again if it was not moved', async () => /Move Ion to Applications/.test(await chip.getAttribute('aria-label')));

  // Getting Started shows the version too, and an update is not hidden there.
  await now({ phase: 'ready', next: '9.9.9', percent: 100 });
  await w.click('#here');
  await w.locator('.card.plus').click();
  await until('getting started', async () => await w.locator('#welcome .build').textContent() === `Ion ${version}`);
  assert.equal(await chip.isVisible(), true);
  assert.equal(await w.locator('#agents').isVisible(), false);
  await wait(600); await snap('update-welcome');
  assert.deepEqual(errors, []);
});
