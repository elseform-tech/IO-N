import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

const feeds = [{ id: 'f', command: ['/bin/sh', '-c', 'basename "$PWD"'], every: 3600 }];
const html = '<output id=o>none</output><script>ion.onFeed("f", (d) => { o.textContent = d.trim(); });</script>';
const goTo = async (app, w, dir) => {
  await app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), dir);
  await until('there', async () => await w.locator('#where').textContent() === path.basename(dir));
  await wait(700);
};
const here = (w, s) => w.locator(`.board:not([hidden]) ${s}`);
const pressApp = async (w, name) => { await w.click('#apps'); await w.locator(`#drawer [aria-label="${name}"]`).click(); };

test('an app opens in the project on show, works on its folder, and can go back a version', async (t) => {
  const [one, two] = ['harbour', 'lantern'].map(folder);
  let { app, w, errors, snap, data } = await launch({ env: { ION_DIR: one } });
  t.after(() => app.close().catch(() => {}));
  const first = await tileSocket(w, one);
  const made = await first.call('create_ion_app', { title: 'Where', html, feeds });
  await here(w, '.gate .run').click();
  const says = () => w.locator('.board:not([hidden]) iframe[title="Where"]').contentFrame().locator('#o').textContent();
  await until('first folder', async () => await says() === 'harbour');
  const tied = await first.call('create_ion_app', { title: 'Release', html: '<p>harbour', only_here: true });
  assert.equal(tied.belongsTo, one);
  assert.match((await first.call('create_ion_app', { title: 'Loose', html: '<p>harbour' })).portability, /"harbour"/);

  // Pressing it elsewhere stays there, and asks for the new folder.
  await goTo(app, w, two);
  await pressApp(w, 'Where');
  await here(w, '.gate .dir').waitFor();
  assert.equal(await w.locator('#where').textContent(), 'lantern');
  assert.match(await here(w, '.gate .dir').textContent(), /lantern$/);
  await wait(500); await snap('anywhere-gate');
  await here(w, '.gate .run').click();
  await until('second folder', async () => await says() === 'lantern');
  assert.equal(await w.locator('iframe[title="Where"]').count(), 2);
  await pressApp(w, 'Where');
  await wait(300);
  assert.equal(await here(w, 'iframe').count(), 1, 'pressed again, it is only focused');

  // A change reaches both; closing one leaves the other.
  await first.call('update_ion_app', { id: made.id, html: html.replace('<output', '<b>new</b><output') });
  const both = () => Promise.all(w.frames().filter((f) => f.url().includes(made.id)).map((f) => f.locator('b').count().catch(() => 0)));
  await until('both changed', async () => (await both()).join() === '1,1');
  await first.call('close_ion_app', { id: made.id });
  await until('one left', async () => await w.locator('iframe[title="Where"]').count() === 1);
  await until('still going', async () => await says() === 'lantern');

  // Back to the earlier version, from the apps.
  await w.click('#apps');
  const box = () => w.locator('#drawer .app').filter({ has: w.locator('[aria-label="Where"]') });
  await box().hover();
  await wait(300); await snap('anywhere-drawer');
  await box().locator('.back').click();
  await until('versions', async () => await w.locator('#drawer .version').count() === 2);
  await wait(200); await snap('anywhere-versions');
  await w.locator('#drawer .version:not(.now)').click();
  await until('went back', async () => (await both()).join() === '0');
  await until('it can be undone', async () => await w.locator('#drawer .version:not(.now):not([disabled])').count() === 1);
  await w.locator('#drawer .version.now').click();
  assert.equal(await w.locator('#drawer .app').count(), 3);
  await w.keyboard.press('Escape');

  // An app about one project takes you to it.
  await pressApp(w, 'Release');
  await until('taken there', async () => await w.locator('#where').textContent() === 'harbour');
  await pressApp(w, 'Where');
  await until('both again', async () => await w.locator('iframe[title="Where"]').count() === 2);
  await until('no need to ask', async () => await says() === 'harbour');
  await wait(500);
  await app.close();

  // Both return after a restart, each on its own folder.
  ({ app, w, errors } = await launch({ data, env: { ION_DIR: '' } }));
  await until('back', async () => await says() === 'harbour');
  await goTo(app, w, two);
  await until('there too', async () => await says() === 'lantern');
  await pressApp(w, 'Where');
  await w.click('#apps');
  await box().hover();
  await w.locator('#drawer [aria-label="Delete Where for good"]').click();
  await w.locator('#drawer [aria-label="Yes, delete Where for good"]').click();
  await until('gone from both', async () => await w.locator('iframe[title="Where"]').count() === 0);
  assert.deepEqual(errors, []);
});

test('a board saved before apps could be shared comes back as it was', async (t) => {
  const dir = folder('harbour');
  let { app, w, errors, data } = await launch({ env: { ION_DIR: dir } });
  t.after(() => app.close().catch(() => {}));
  const made = await (await tileSocket(w, dir)).call('create_ion_app', { title: 'Where', html, feeds });
  await here(w, '.gate .run').click();
  await wait(800);
  await app.close();
  const file = path.join(data, 'state.json');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replaceAll(/@p-[\w-]+/g, ''));
  const manifest = path.join(data, 'apps', made.id, 'manifest.json');
  const { title, feeds: f, access } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  fs.writeFileSync(manifest, JSON.stringify({ title, dir, feeds: f, access, held: false }));

  ({ app, w, errors } = await launch({ data, env: { ION_DIR: '' } }));
  await until('running', async () => await w.frameLocator('iframe[title="Where"]').locator('#o').textContent() === 'harbour');
  assert.equal(await w.locator('.tile').count(), 2);
  assert.deepEqual(errors, []);
});
