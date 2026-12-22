import assert from 'node:assert/strict';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

test('projects: switch and land', async (t) => {
  const [one, two, three] = ['harbour', 'lantern', 'orchard'].map(folder);
  const { app, w, errors, snap, ctrl } = await launch({ env: { ION_DIR: one } });
  t.after(() => app.close().catch(() => {}));
  const where = () => w.locator('#where').textContent();
  const project = (dir) => app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), dir);
  const settled = () => until('settled', async () => !(await w.locator('#switcher').count()));
  // The first terminal runs `claude` or a shell as the default agent; here it is always a shell.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('agent', { id: 'shell' }));

  const { call } = await tileSocket(w, one);
  await call('create_ion_app', { title: 'Tide', html: '<body style="background:var(--light)">' });
  await wait(1600); // long enough for its picture to be taken
  await project(two);
  await until('second', async () => await where() === 'lantern');
  await wait(900);
  await w.keyboard.type('echo hello from lantern\n');
  await project(three);
  await until('third', async () => await where() === 'orchard');
  await wait(900);
  assert.equal(await w.locator('.board:not([hidden])').count(), 1);

  // Hold Ctrl, tap Tab: a row of projects, latest first. Let go to land.
  await ctrl.tab();
  await w.locator('#switcher .card').first().waitFor();
  await wait(500); await snap('switcher');
  assert.deepEqual(await w.locator('#switcher strong').allTextContents(), ['orchard', 'lantern', 'harbour']);
  assert.equal(await w.locator('.card.front strong').textContent(), 'lantern');
  await ctrl.tab();
  await wait(450); await snap('switcher-2');
  // The app in a project out of sight shows as a picture: this one is filled with a single bright colour.
  const seen = await w.locator('.card.front canvas').nth(1).evaluate((c) => Math.min(...[[0.1, 0.5], [0.5, 0.2], [0.9, 0.8]].map(([x, y]) => c.getContext('2d').getImageData(c.width * x, c.height * y, 1, 1).data[1])));
  assert.ok(seen > 150, `the app's picture is there (${seen})`);
  await ctrl.release();
  await wait(110); await snap('landing');
  await settled();
  assert.equal(await where(), 'harbour');
  await w.keyboard.type('echo landed > landed.txt\n'); // the keyboard goes with it
  const fs = await import('node:fs');
  await until('typed in the right project', () => fs.existsSync(`${one}/landed.txt`));

  // A quick tap goes back and forth between the last two.
  await ctrl.tab(); await ctrl.release();
  await until('back', async () => await where() === 'orchard'); await settled();
  await ctrl.tab(); await ctrl.release();
  await until('and forth', async () => await where() === 'harbour'); await settled();
  await ctrl.tab(); await w.locator('.card').first().waitFor(); await w.keyboard.press('Escape'); await ctrl.release(); await settled();
  assert.equal(await where(), 'harbour');
  assert.deepEqual(errors, []);
});
