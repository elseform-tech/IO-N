import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const APP = (u) => `<style>p,output{display:block}</style><output id="o">nothing yet</output><button id="b">ask</button><img id="i"><p id="d"></p><script>
const o = document.getElementById('o');
async function ask(q) { try { const r = await ion.fetch('${u}/tide?q=' + q); const d = await r.json(); o.textContent = r.status + ' ' + d.tide; await ion.save('last', d); } catch (e) { const last = await ion.load('last'); o.textContent = 'offline ' + (last ? last.tide : 'none') + ' ' + e.message; } }
b.onclick = async () => { await ask('pressed'); const p = await ion.fetch('${u}/send', { method: 'POST', body: { a: 1 } }).then((r) => r.status, (e) => e.message); d.textContent = p; i.src = URL.createObjectURL(await (await ion.fetch('${u}/pic')).blob()); };
ask('start'); fetch('${u}/around').then(() => { d.textContent = 'GOT OUT'; }, () => {});
</script>`;

test('an app goes online once allowed, with a key it never sees, and works offline after', async (t) => {
  const seen = [];
  const s = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url} ${req.headers['x-key'] ?? ''}`);
    if (req.url === '/pic') { res.writeHead(200, { 'content-type': 'image/png' }).end(PIXEL); return; }
    res.writeHead(req.headers['x-key'] === 'sesame' ? 200 : 401, { 'content-type': 'application/json' }).end('{"tide":3}');
  });
  await new Promise((done) => { s.listen(0, '127.0.0.1', done); });
  t.after(() => { s.closeAllConnections(); s.close(); });
  const host = `localhost:${s.address().port}`;
  const dir = folder('online');
  const { app, w, errors, snap, data } = await launch({ env: { ION_DIR: dir } });
  t.after(() => app.close());
  const { call } = await tileSocket(w, dir);
  const made = await call('create_ion_app', { title: 'Tide', html: APP(`http://${host}`), access: [{ host, send: true, key: { name: 'X-Key', from: 'https://example.com/keys' } }] });
  assert.match(made.approval, /waiting/);
  await w.locator('.gate').waitFor();
  assert.match(await w.locator('.gate').innerText(), new RegExp(`${host}[\\s\\S]*reads and sends`));
  await wait(700); await snap('online-gate');
  await w.click('.gate .run');
  assert.equal(await w.locator('.gate input:focus').count(), 1, 'it needs a key first');
  assert.deepEqual(seen, [], 'nothing has left');

  const field = w.locator('.gate input');
  await field.fill('wrong');
  await w.keyboard.press('Enter');
  await until('refused', async () => await field.count() && await field.getAttribute('placeholder') === 'That key was not accepted');
  await snap('online-refused');
  await field.fill('sesame');
  await w.keyboard.press('Enter');
  const frame = w.frameLocator('.tile iframe');
  await until('it asked by itself', async () => await frame.locator('#o').textContent() === '200 3');
  await frame.locator('#b').click();
  await until('a press sends', async () => await frame.locator('#d').textContent() === '200');
  await until('a picture', () => frame.locator('#i').evaluate((i) => i.naturalWidth === 1));
  assert.ok(seen.includes('GET /tide?q=pressed sesame') && seen.includes('POST /send sesame'));
  assert.ok(!seen.some((x) => x.includes('around')), 'there is no other way out');
  const known = JSON.stringify([await call('list_ion_apps'), await call('get_ion_app', { id: made.id })]);
  assert.ok(!known.includes('sesame'), 'the agent is not told the key');
  assert.ok(!fs.readFileSync(path.join(data, 'keys.json'), 'utf8').includes('sesame'));

  // An app cannot move its own frame to another app's code.
  const other = await call('create_ion_app', { title: 'Other', html: '<output id="o">other</output>' });
  const others = () => w.frames().filter((f) => f.url().includes(other.id)).length;
  await until('both', () => others() === 1); // its own frame, which can take a while to load
  const mine = w.frames().find((f) => f.url().includes(made.id));
  await mine.evaluate((to) => { location.href = to; }, `ion-app://${other.id}/`).catch(() => {});
  await wait(500);
  assert.equal(others(), 1);
  await call('close_ion_app', { id: other.id });

  // The connection goes, and the app is opened again.
  s.closeAllConnections();
  await new Promise((done) => { s.close(done); });
  await call('close_ion_app', { id: made.id });
  await until('put away', async () => await w.locator('.tile').count() === 1);
  await w.click('#apps');
  await w.locator('#drawer .face-of').filter({ hasText: 'Tide' }).click();
  await until('what it last knew', async () => /^offline 3 Could not reach/.test(await frame.locator('#o').textContent()));
  assert.deepEqual(errors, []);
});
