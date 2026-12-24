// For trying a packaged Ion the way a new user meets it. These install real programs and leave them there, so they are for
// computers that are thrown away afterwards: .github/workflows/release.yml runs them.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { _electron } from 'playwright-core';

export const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
export async function until(what, fn, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    const got = await Promise.resolve().then(fn).catch(() => null);
    if (got) { console.log(`ok   ${what}`); return got; }
    if (Date.now() > end) throw new Error(`never happened: ${what}`);
    await wait(200);
  }
}
export const dataDir = process.env.ION_DATA || path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config', 'ion-workspace');
export const log = () => { try { return fs.readFileSync(path.join(dataDir, 'ion.log'), 'utf8'); } catch { return ''; } };

export async function open(program, env = {}) {
  const app = await _electron.launch({ executablePath: program, args: [], env: { ...process.env, ...env }, timeout: 60_000 });
  const w = await app.firstWindow();
  w.setDefaultTimeout(10_000);
  let shot = 0;
  const snap = async (name) => { if (process.env.SHOTS) await w.screenshot({ path: path.join(process.env.SHOTS, `${name}-${shot += 1}.png`) }).catch(() => {}); };
  return { app, w, snap };
}
