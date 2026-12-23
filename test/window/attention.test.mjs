import assert from 'node:assert/strict';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

test('projects: attention, closing, restart', async (t) => {
  const [one, two, three] = ['harbour', 'lantern', 'orchard'].map(folder);
  let { app, w, errors, snap, data, ctrl } = await launch({ env: { ION_DIR: one } });
  t.after(() => app.close().catch(() => {}));
  const where = () => w.locator('#where').textContent();
  const project = (dir) => app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), dir);
  const settled = () => until('settled', async () => !(await w.locator('#switcher').count()));
  const { hook, call } = await tileSocket(w, one);
  await call('create_ion_app', { title: 'Tide', html: '<body style="background:var(--light)">' });
  for (const [dir, name] of [[two, 'lantern'], [three, 'orchard'], [one, 'harbour']]) {
    await project(dir);
    await until(name, async () => await where() === name);
    await wait(500);
  }

  // An agent in a project out of sight asks; the face shows it and takes you there.
  await hook('SessionStart', { source: 'startup' });
  await project(two);
  await until('away', async () => await where() === 'lantern');
  await hook('UserPromptSubmit', { prompt: 'fix the pier' });
  await until('face works', () => w.locator('#brand .face.working').count());
  await snap('face-working');
  await hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm -r pier' } });
  await until('face asks', () => w.locator('#brand .face.asking').count());
  await wait(300); await snap('face-asking');
  await call('create_ion_app', { title: 'Made elsewhere', html: '<p>hi' });
  assert.equal(await w.locator('.board:not([hidden]) .tile').count(), 1, 'an app lands in the project that asked for it');
  // The face opens the inbox, which says what is wanted and leads there.
  assert.equal(await w.locator('#brand .count').textContent(), '1');
  await w.click('#brand');
  assert.match(await w.locator('.letter').innerText(), /harbour[\s\S]*Wants to run rm -r pier/);
  await wait(400); await snap('inbox');
  await w.keyboard.press('Enter');
  await w.click('.there');
  await until('taken there', async () => await where() === 'harbour');
  assert.equal(await w.locator('.board:not([hidden]) .tile').count(), 3);
  await hook('Stop');

  // Close one from the row: two presses.
  await w.click('#projects');
  await wait(500);
  const card = w.locator('.card').filter({ has: w.locator('[aria-label="Close lantern"]') });
  await w.keyboard.press('ArrowRight');
  await until('in front', async () => /front/.test(await card.getAttribute('class')));
  await wait(400);
  await card.hover();
  await card.locator('.x').click();
  assert.equal(await card.locator('strong').textContent(), 'Close project?');
  await snap('switcher-armed');
  await card.locator('.x').click();
  await until('closed', async () => await w.locator('.board').count() === 2);
  await wait(400);
  await w.keyboard.press('Escape');
  await settled();

  // Both come back after a restart, and the one out of sight waits to start.
  await wait(700);
  await app.close();
  assert.deepEqual(errors, []);
  ({ app, w, errors, snap, ctrl } = await launch({ data }));
  assert.equal(await w.locator('#where').textContent(), 'harbour');
  assert.equal(await w.locator('.board').count(), 2);
  assert.equal(await w.locator('.tile').count(), 3);
  await ctrl.tab(); await wait(400); await snap('switcher-asleep'); await ctrl.release();
  await until('landed', async () => !(await w.locator('#switcher').count()));
  assert.equal(await w.locator('#where').textContent(), 'orchard');
  assert.equal(await w.locator('.board:not([hidden]) .tile').count(), 1);

  // Closing the last tile of the last project returns to the way in.
  const close = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('do', 'close'));
  for (let i = 0; i < 4; i++) { await close(); await wait(250); }
  await w.locator('#welcome').waitFor();
  assert.deepEqual(errors, []);
});
