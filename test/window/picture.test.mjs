import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until } from './helper.mjs';
import { pretend } from './pretend.mjs';

const HTML = `<style>body { background: #000 } p { margin: 0; height: 50vh; background: rgb(0, 0, 255) }</style><p id="p">x</p><script>
  const seen = {}, show = () => { p.textContent = JSON.stringify(seen, ['feed', 'kept', 'site', 'ok', '0', '1']); if (seen.feed && seen.site && seen.kept) ion.trouble(p.textContent); };
  ion.onFeed('names', (d, e) => { seen.feed = d ?? e; if (d === 'made up') p.style.background = 'rgb(0, 255, 0)'; show(); });
  ion.fetch('http://localhost:9/a').then((r) => r.json()).then((d) => { seen.site = d; show(); }, (e) => { seen.site = e.message; show(); });
  ion.load('note').then((v) => { seen.kept = v ?? 'none'; show(); });
</script>`;

test('the agent of an app sees a copy of it: its own made-up data, never the user\'s, and nothing the tile notices', async (t) => {
  const dir = folder('harbour');
  const agents = pretend();
  const { app, w, errors } = await launch({ env: { ION_DIR: dir, ...agents.env } });
  t.after(() => app.close());
  const { call } = await tileSocket(w, dir);
  const { id } = await call('create_ion_app', { title: 'Names', glyph: 'M4 12h16', html: HTML, feeds: [{ id: 'names', command: ['echo', 'private'], every: 3600 }], access: [{ host: 'localhost:9' }] });
  await assert.rejects(call('look_at_ion_app', { id }), /own thread/);
  const looked = () => { try { return fs.readFileSync(path.join(agents.bin, 'looked.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  const look = async (what, many = what.length) => {
    const before = looked().length;
    fs.writeFileSync(path.join(agents.bin, 'look.json'), JSON.stringify(what));
    await w.click('.change .ask');
    await until('somewhere to write', () => w.locator('.change .box:not(.away)').count());
    await w.keyboard.type('look');
    await w.keyboard.press('Enter');
    await until('looked', () => looked().length === before + many, 25000);
    await w.keyboard.press('Escape');
    return looked().slice(before);
  };
  // The size of a picture and the colour of a point in it.
  const at = (image, x, y) => w.evaluate(async ([data, px, py]) => {
    const i = new Image(); i.src = `data:image/jpeg;base64,${data}`; await i.decode();
    const c = document.createElement('canvas'); [c.width, c.height] = [i.width, i.height];
    const g = c.getContext('2d'); g.drawImage(i, 0, 0);
    return { ratio: i.width / i.height, colour: [...g.getImageData(px * i.width, py * i.height, 1, 1).data].slice(0, 3).map((n) => Math.round(n / 128) * 128) };
  }, [image, x, y]);

  await w.locator('.gate .run').click();
  const shown = () => w.frames().find((f) => f.url().includes(id)).locator('#p').textContent().catch(() => '');
  await until('the tile has what the command gave', async () => /private.*site/.test(await shown()));
  const first = await shown();

  const [made, bare] = await look([
    { width: 400, height: 200, feeds: [{ id: 'names', data: 'made up' }], sites: [{ url: 'http://localhost:9/', body: { ok: '</script>' } }], saved: { note: [1, 2] } },
    { width: 9999, height: 200 },
  ]);
  const { image, wrong } = made.result;
  assert.deepEqual(JSON.parse(wrong[0].replace('ion.trouble: ', '')), { feed: 'made up', site: { ok: '</script>' }, kept: [1, 2] });
  assert.deepEqual(await at(image, 0.5, 0.4), { ratio: 2, colour: [0, 256, 0] });
  assert.deepEqual((await at(image, 0.5, 0.9)).colour, [0, 0, 0]);
  assert.equal((await at(bare.result.image, 0.5, 0.4)).ratio, 8, 'no larger than a screen');
  assert.doesNotMatch(JSON.stringify([made.result.wrong, bare.result.wrong]), /private/);
  assert.equal(await shown(), first, 'the tile was left alone');
  assert.equal((await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)), 1, 'the copy is gone');
  assert.deepEqual(errors, []);
});

test('a copy that hangs says so, and holds up neither Ion nor the next look', async (t) => {
  const dir = folder('harbour');
  const agents = pretend();
  const { app, w } = await launch({ env: { ION_DIR: dir, ...agents.env } });
  t.after(() => app.close());
  const { call } = await tileSocket(w, dir);
  // It hangs only in the copy, where the made-up feed arrives.
  await call('create_ion_app', { title: 'Stuck', glyph: 'M4 12h16', html: '<p>x</p><script>ion.onFeed("go", () => { for (;;); })</script>' });
  fs.writeFileSync(path.join(agents.bin, 'look.json'), JSON.stringify([{ feeds: [{ id: 'go', data: 1 }] }, {}]));
  await w.click('.change .ask');
  await w.keyboard.type('look');
  await w.keyboard.press('Enter');
  const file = path.join(agents.bin, 'looked.txt');
  const lines = () => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  let slowest = 0;
  await until('both', async () => { const s = Date.now(); await w.evaluate(() => new Promise((r) => { requestAnimationFrame(r); })); slowest = Math.max(slowest, Date.now() - s); return lines().length === 2; }, 25000);
  assert.match(lines()[0].error, /endless loop/);
  assert.ok(lines()[1].result.image.length > 100);
  assert.ok(slowest < 1500, `the window went on (${slowest} ms)`);
});
