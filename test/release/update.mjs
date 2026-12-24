// A packaged Ion finds a newer one, fetches it while it is used, and becomes it.
//   ION_APP=<its program> NEXT=<folder with the newer build and its latest*.yml> node test/release/update.mjs
// QUIT=1 closes Ion instead of pressing Relaunch, which must leave it as it was.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { log, open, until, wait } from './helper.mjs';

const { ION_APP, NEXT, QUIT } = process.env;
const newer = '99.0.0';
// Slow enough to see how far it is.
const server = http.createServer(async (req, res) => {
  const file = path.join(NEXT, path.basename(new URL(req.url, 'http://x').pathname));
  if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setMaxListeners(0);
  res.writeHead(200, { 'content-length': fs.statSync(file).size });
  for await (const part of fs.createReadStream(file, { highWaterMark: 1 << 20 })) { if (!res.write(part)) await new Promise((r) => { res.once('drain', r); res.once('close', r); }); await wait(45); }
  res.end();
}).listen(0, '127.0.0.1');
await new Promise((r) => { server.once('listening', r); });
const env = { ION_UPDATES: `http://127.0.0.1:${server.address().port}/` };

const { app, w, snap } = await open(ION_APP, env);
const old = await app.evaluate(({ app: a }) => a.getVersion());
const failed = async () => { const it = await w.evaluate(() => window.host.call('ion')); if (it.phase === 'failed') { console.log(log().split('\n').slice(-12).join('\n')); process.exit(1); } return it; };
const chip = w.locator('#update');
const ready = async () => await chip.isVisible() && /^Relaunch to update/.test(await chip.getAttribute('aria-label'));
const seen = new Set();
// What was fetched before Ion was closed is still there, and need not come again.
await until('the download says how far it is, or is here already', async () => { await failed(); if (!await chip.isVisible()) return false; const t = await chip.textContent(); if (/^\d+%$/.test(t)) seen.add(t); return seen.size >= 3 || (!QUIT && await ready()); }, 60_000);
await snap(QUIT ? 'update-closed' : 'update-pressed');
await until('ready', async () => { await failed(); return ready(); }, 120_000);
await wait(500);
await snap(QUIT ? 'update-closed' : 'update-pressed');
console.log(`     ${old}, having shown ${[...seen].join(' ')}`);

const { pid } = app.process();
const gone = () => { try { process.kill(pid, 0); return false; } catch { return true; } };
if (QUIT) await w.evaluate(() => { window.host.call('quit'); }).catch(() => {});
else await chip.click({ timeout: 60_000 }).catch(() => {}); // it may end before it answers
await until('the old one has gone', gone, 90_000);
if (process.platform === 'darwin') {
  const plist = path.join(ION_APP, '../../Info.plist');
  const onDisk = () => execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', plist], { encoding: 'utf8' }).trim();
  if (!QUIT) await until('the app on disk is the new one', () => onDisk() === newer, 60_000);
  else { await wait(8000); assert.equal(onDisk(), old, 'closing Ion installs nothing'); }
}
if (QUIT) {
  const again = await open(ION_APP, env);
  assert.equal(await again.app.evaluate(({ app: a }) => a.getVersion()), old, 'closing Ion installs nothing');
  console.log('ok   closing it installed nothing');
  await again.app.close();
} else {
  await until('the new one started by itself', () => log().includes(`Ion ${newer} started`), 60_000);
  await wait(4000);
  assert.doesNotMatch(log().split(`Ion ${newer} started`).at(-1), / error /, log());
  assert.doesNotMatch(log().split(`Ion ${newer} started`).at(-1), /Ion stopped/, 'and stays');
}
console.log('done');
process.exit(0);
