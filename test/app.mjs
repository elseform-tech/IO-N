// Drives the real window with a shell and a pretend Claude. Needs a display.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright-core';

// ION_APP tests a packaged build instead of the source.
const packaged = process.env.ION_APP;
const electronPath = packaged || createRequire(import.meta.url)('electron');
const root = path.join(import.meta.dirname, '..');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iontest-'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ionproj-'));
const shots = process.env.SHOTS;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
setTimeout(() => { console.error('timed out'); process.exit(1); }, 58_000).unref();

async function launch() {
  const app = await _electron.launch({ executablePath: electronPath, args: packaged ? [] : [root], env: { ...process.env, ION_DATA: data, ION_DIR: dir, ION_FIRST_TILE: 'shell' } });
  const w = await app.firstWindow();
  const errors = [];
  w.on('pageerror', (e) => { if (!/planned/.test(e.message)) errors.push(e.message); });
  await w.locator('.tile').first().waitFor();
  await wait(1500);
  const snap = async (n) => { if (shots) await w.screenshot({ path: path.join(shots, `${n}.png`) }); };
  return { app, w, errors, snap };
}
const until = async (what, fn, ms = 6000) => { const end = Date.now() + ms; for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`never happened: ${what}`); await wait(80); } };
const ok = (name) => console.log('ok', name);

let { app, w, errors, snap } = await launch();
try {
  // The shell is the user's, with Ion attached.
  const out = path.join(dir, 'env.txt');
  await w.keyboard.type(`echo "$ION_SOCKET $ION_TILE $(type claude | head -1)" > env.txt\n`);
  await until('shell ran', () => fs.existsSync(out) && fs.readFileSync(out, 'utf8').includes('function'));
  const [socketPath, tile] = fs.readFileSync(out, 'utf8').split(' ');
  const post = (url, body) => new Promise((done, fail) => {
    const r = http.request({ socketPath, path: url, method: 'POST' }, (res) => { let b = ''; res.on('data', (d) => { b += d; }).on('end', () => done(b && JSON.parse(b))); });
    r.on('error', fail).end(JSON.stringify(body));
  });
  const hook = (hook_event_name, more = {}) => post(`/hook?tile=${tile}`, { hook_event_name, session_id: 's1', ...more });
  const call = async (method, params = {}) => { const r = await post('/call', { method, tile, params: { dir, ...params } }); if (r.error) throw new Error(r.error); return r.result; };
  ok('shell');

  // /ion makes room at once, and the app lands in that place.
  await hook('SessionStart', { source: 'startup' });
  await hook('UserPromptSubmit', { prompt: '/ion a probe' });
  await until('forming tile', async () => await w.locator('.tile').count() === 2);
  await wait(1200); await snap('forming');
  const html = `<pre id=o>waiting</pre><pre id=s></pre><script>
    ion.onFeed('n', (d, e) => { o.textContent = e || JSON.stringify(d); });
    (async () => { const r = {};
      try { await fetch('https://example.com'); r.fetch = 'LEAK'; } catch { r.fetch = 'no'; }
      try { parent.document.body; r.parent = 'LEAK'; } catch { r.parent = 'no'; }
      try { localStorage.x = 1; r.store = 'LEAK'; } catch { r.store = 'no'; }
      r.host = typeof window.host; s.textContent = JSON.stringify(r); })();
    setTimeout(() => { throw new Error('planned'); }, 50);
  </script>`;
  const made = await call('create_ion_app', { title: 'Probe', html, glyph: 'M12 3a9 9 0 1 0 9 9M12 12l6-6', feeds: [{ id: 'n', command: ['/bin/sh', '-c', 'echo "{\\"n\\":$(date +%s)}"'], every: 5 }] });
  assert.match(made.feedApproval, /waiting/);
  assert.equal(await w.locator('.tile').count(), 2);
  await wait(850); await snap('gather');
  await wait(1400); await snap('gate');
  ok('forming becomes the app');

  // Nothing runs until the user presses run, and changed commands ask again.
  const frame = () => w.frames().find((f) => f.url().includes(made.id));
  assert.equal(await frame().locator('#o').textContent(), 'waiting');
  await w.click('.gate .run');
  await until('feed', async () => /"n":/.test(await frame().locator('#o').textContent()));
  assert.equal(await frame().locator('#s').textContent(), '{"fetch":"no","parent":"no","store":"no","host":"undefined"}');
  const [info] = await call('list_ion_apps');
  assert.match(info.recentErrors[0], /planned/);
  assert.match((await call('update_ion_app', { id: made.id, feeds: [{ id: 'n', command: ['whoami'], every: 5 }] })).feedApproval, /waiting/);
  await assert.rejects(call('update_ion_app', { id: made.id, glyph: '"><script>' }), /glyph/);
  ok('approval and sandbox');

  // Claude's state shows on its tile.
  await hook('PermissionRequest');
  await until('asking', () => w.locator('.edge.asking').count());
  await hook('Stop');
  await until('settled', async () => !(await w.locator('.edge.asking').count()));
  await hook('UserPromptSubmit', { prompt: '/ion never mind' });
  await until('second forming', async () => await w.locator('.tile').count() === 3);
  await hook('Stop');
  await until('forming let go', async () => await w.locator('.tile').count() === 2);
  ok('claude state');

  // The map: enlarge, drag one piece onto the far side of another, then close from it.
  await w.click('#new-shell');
  await wait(1800);
  const order = () => w.evaluate(() => [...document.querySelectorAll('.tile')].map((t) => t.getBoundingClientRect()).map((r) => Math.round(r.x)));
  const before = await order();
  await w.hover('#map');
  await w.locator('#map.open').waitFor();
  await wait(500); await snap('map');
  const piece = await w.locator('.piece').last().boundingBox();
  const first = await w.locator('.piece').first().boundingBox();
  await w.mouse.move(piece.x + piece.width / 2, piece.y + piece.height / 2);
  await w.mouse.down();
  await w.mouse.move(first.x + 20, first.y + first.height / 2, { steps: 8 });
  await wait(300); await snap('map-drag');
  await w.mouse.move(first.x + 4, first.y + first.height / 2, { steps: 3 });
  await w.mouse.up();
  await wait(500);
  assert.notDeepEqual(await order(), before);
  ok('map rearranges');
  await w.locator('#map .piece').filter({ has: w.locator('[aria-label="Probe"]') }).hover();
  await w.locator('#map .piece').filter({ has: w.locator('[aria-label="Probe"]') }).locator('.x').click();
  await until('app put away', async () => await w.locator('#shelf button').count() === 1);
  await w.mouse.move(300, 500);
  await wait(500); await snap('shelf');
  await w.click('#shelf button');
  await until('app back', async () => await w.locator('.tile').count() === 3);
  ok('put away and bring back');

  // Dragging a seam resizes, and cd recolours.
  const s = await w.locator('.seam').first().boundingBox();
  await w.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
  await w.mouse.down(); await w.mouse.move(s.x - 90, s.y + s.height / 2 - 0, { steps: 5 }); await w.mouse.up();
  await wait(400);
  await w.locator('.term').first().click();
  const hue = () => w.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--h'));
  const h1 = await hue();
  await w.keyboard.type('cd /usr\n');
  await until('new hue', async () => (await hue()) !== h1);
  await wait(900); await snap('hue');
  ok('seams and hue');

  // Everything returns after a restart.
  const count = await w.locator('.tile').count();
  await wait(700);
  await app.close();
  assert.deepEqual(errors, []);
  ({ app, w, errors, snap } = await launch());
  assert.equal(await w.locator('.tile').count(), count);
  ok('restart');
  assert.deepEqual(errors, []);
} catch (e) {
  console.error(e, errors); await snap('failure').catch(() => {}); process.exitCode = 1;
} finally {
  await app.close().catch(() => {});
  fs.rmSync(data, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true });
}
process.exit();
