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
  await app.evaluate(({ BrowserWindow }) => { const c = BrowserWindow.getAllWindows()[0].webContents; const real = c.capturePage.bind(c); globalThis.took = []; c.capturePage = async (...y) => { const at = Date.now(); const r = await real(...y); globalThis.took.push([at, Date.now() - at]); return r; }; });
  await w.evaluate(() => { const { decode } = Image.prototype; window.pics = []; Image.prototype.decode = async function d() { await decode.call(this); const c = document.createElement('canvas'); c.width = c.height = 1; const p = c.getContext('2d'); p.drawImage(this, this.width / 2, this.height / 2, 1, 1, 0, 0, 1, 1); window.pics.push([Date.now(), p.getImageData(0, 0, 1, 1).data[1]]); }; });
  const made = Date.now();
  let left;
  const tell = async (how) => console.log(`PROBE ${how} left ${left - made} asked/took ${JSON.stringify((await app.evaluate(() => globalThis.took)).map(([x, ms]) => [x - made, ms]))} arrived/green ${JSON.stringify((await w.evaluate(() => window.pics)).map(([x, g]) => [x - made, g]))}`);
  await call('create_ion_app', { title: 'Tide', html: '<body style="background:var(--light)">' });
  await wait(1600); // long enough for its picture to be taken
  left = Date.now();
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
  assert.equal(await w.locator('.wordmark').count(), 0);
  assert.deepEqual(await w.locator('#switcher strong').allTextContents(), ['orchard', 'lantern', 'harbour']);
  assert.equal(await w.locator('.card.front strong').textContent(), 'lantern');
  await ctrl.tab();
  await wait(450); await snap('switcher-2');
  // The app in a project out of sight shows as a picture: this one is filled with a single bright colour.
  const look = () => w.locator('.card.front canvas').nth(1).evaluate((c) => Math.min(...[[0.1, 0.5], [0.5, 0.2], [0.9, 0.8]].map(([x, y]) => c.getContext('2d').getImageData(c.width * x, c.height * y, 1, 1).data[1])));
  try { await until('picture', async () => await look() > 150); await tell('ok'); } catch (e) { await tell('FAILED'); throw e; }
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

  // Numbers follow the order projects were opened in, whatever was used last, and the menu names them.
  const menu = () => app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((i) => i.label === 'Project').submenu.items.filter((i) => /\d$/.test(i.accelerator ?? '')).map((i) => i.label));
  await until('menu', async () => (await menu()).join() === 'harbour,lantern,orchard');
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.find((i) => i.label === 'Project').submenu.items.find((i) => i.label === 'lantern').click());
  await until('jumped', async () => await where() === 'lantern'); await settled();
  await w.click('#projects');
  await wait(450); await snap('switcher-title');
  const title = w.locator('.card.front strong');
  assert.equal(await title.textContent(), 'lantern');
  const [a, b] = [await title.boundingBox(), await w.locator('.card.front').boundingBox()];
  assert.ok(a.y > b.y && a.y + a.height < b.y + b.height, 'the title is on the preview');
  assert.match(await w.locator('.card.front kbd').textContent(), /2$/);
  assert.deepEqual(await w.locator('#names button').allTextContents(), ['⌘1harbour', '⌘2lantern', '⌘3orchard'].map((x) => (process.platform === 'darwin' ? x : x.replace('⌘', 'Ctrl ⇧ '))));
  await w.keyboard.press('3');
  await until('by number', async () => await where() === 'orchard'); await settled();

  // The brand is clear of the Mac's window buttons, which no page screenshot shows.
  if (process.platform === 'darwin') {
    const free = await w.evaluate(() => navigator.windowControlsOverlay.getTitlebarAreaRect().x);
    t.diagnostic(`window buttons end at ${free}, brand starts at ${(await w.locator('#brand').boundingBox()).x}`);
    assert.ok(free > 60 && (await w.locator('#brand').boundingBox()).x >= free);
  }
  assert.deepEqual(errors, []);
});
