import assert from 'node:assert/strict';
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
  const { app, w, errors } = await launch({ args: [`--folder=${dir}`], expect: '#welcome', env: { ION_DIR: '' } });
  t.after(() => app.close());
  await until('welcome', async () => await w.locator('#welcome').count() === 1);
  await w.locator('.one').last().click(); // a plain terminal, as no agent is installed here
  await w.locator('.known').first().click();
  await until('its project', async () => await w.locator('#where').textContent() === 'orchard');
  assert.deepEqual(errors, []);
});
