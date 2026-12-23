import assert from 'node:assert/strict';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

test('board: the map follows, seams, colour, restart', async (t) => {
  const dir = folder('board');
  let { app, w, errors, snap, data } = await launch({ env: { ION_DIR: dir } });
  t.after(() => app.close().catch(() => {}));
  const { call } = await tileSocket(w, dir);
  await call('create_ion_app', { title: 'Probe', html: '<p style="font-size:60px">probe' });
  await w.click('#new-shell');
  await until('three', async () => await w.locator('.tile').count() === 3);
  await wait(900);

  // The order of tiles left to right, in the window and in its picture.
  const names = (sel) => w.evaluate((s) => [...document.querySelectorAll(s)].map((e) => [e.getBoundingClientRect().x, e.getBoundingClientRect().width]).map(([x, width]) => [Math.round(x), Math.round(width)]), sel);
  const agree = async () => {
    const [tiles, pieces, k] = [await names('.board:not([hidden]) .tile'), await names('#map .piece'), await w.evaluate(() => document.querySelector('#map').clientWidth / document.querySelector('#stage').clientWidth)];
    const left = await w.evaluate(() => [document.querySelector('#stage').getBoundingClientRect().x, document.querySelector('#map').getBoundingClientRect().x]);
    const norm = (list, x0, f) => list.map(([x, width]) => [(x - x0) / f, width / f]).sort((a, b) => a[0] - b[0]).flat();
    return [norm(tiles, left[0], 1), norm(pieces, left[1], k)];
  };
  const lit = (canvas) => { const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; };

  const began = Date.now();
  await w.hover('#map');
  await w.locator('#map.open').waitFor();
  t.diagnostic(`map opened in ${Date.now() - began} ms`);
  await wait(500); await snap('map');
  for (const i of [0, 1, 2]) assert.ok(await w.locator('#map .piece canvas').nth(i).evaluate(lit) > 20, `piece ${i} is drawn`);
  const before = await names('.tile');
  // Told that the pointer left, when it only went on to a piece: the picture stays, or the drag would be lost.
  assert.ok(await w.evaluate(() => { const m = document.querySelector('#map'); m.dispatchEvent(new PointerEvent('pointerleave', { relatedTarget: m.querySelector('.piece button') })); return m.classList.contains('open'); }));
  const piece = await w.locator('#map .piece').last().boundingBox();
  const first = await w.locator('#map .piece').first().boundingBox();
  await w.mouse.move(piece.x + piece.width / 2, piece.y + piece.height / 2);
  await w.mouse.down();
  await w.mouse.move(first.x + 20, first.y + first.height / 2, { steps: 8 });
  await wait(300); await snap('map-drag');
  await w.mouse.move(first.x + 4, first.y + first.height / 2, { steps: 3 });
  await w.mouse.up();
  await wait(700);
  assert.notDeepEqual(await names('.tile'), before);
  const [tiles, pieces] = await agree();
  assert.ok(tiles.every((v, i) => Math.abs(v - pieces[i]) < 25), `the open map shows the new arrangement without a click: ${tiles} / ${pieces}`);
  await snap('map-after');
  // Typing shows up in the picture while it is open.
  const text = w.locator('#map .piece.on canvas');
  const was = await text.evaluate(lit);
  await w.keyboard.type('echo the picture is alive and keeps up');
  await until('picture keeps up', async () => await text.evaluate(lit) > was + 20, 2000);
  await w.keyboard.press('Control+u');
  await w.mouse.move(300, 500);
  await wait(400);

  // Dragging a seam resizes, and cd recolours.
  const s = await w.locator('.seam').first().boundingBox();
  await w.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
  await w.mouse.down(); await w.mouse.move(s.x - 90, s.y + s.height / 2 - 0, { steps: 5 }); await w.mouse.up();
  await wait(400);
  await w.locator('.term').first().click({ position: { x: 60, y: 200 } });
  const hue = () => w.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--h'));
  const h1 = await hue();
  await w.keyboard.type('cd /usr\n');
  await until('new hue', async () => (await hue()) !== h1);
  await wait(900); await snap('hue');
  // A program cannot pretend to be the shell.
  const h2 = await hue();
  await w.keyboard.type("printf '\\e]7;/tmp\\a\\e]7;x;/tmp\\a'; env | grep -c ION_KEY\n");
  await wait(900);
  assert.equal(await hue(), h2);

  const count = await w.locator('.tile').count();
  await wait(700);
  await app.close();
  assert.deepEqual(errors, []);
  ({ app, w, errors, snap } = await launch({ data, env: { ION_DIR: dir } }));
  assert.equal(await w.locator('.tile').count(), count);
  assert.deepEqual(errors, []);
});
