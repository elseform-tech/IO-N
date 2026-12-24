// Opened from the dmg itself, Ion cannot update, says so, and moves to Applications when asked.
//   ION_APP=<its program on the mounted dmg> node test/release/move.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { log, open, until, wait } from './helper.mjs';

const { app, w, snap } = await open(process.env.ION_APP);
const chip = w.locator('#update');
await until('it asks to be moved', async () => await chip.isVisible() && /Move Ion to Applications/.test(await chip.getAttribute('aria-label')));
await wait(500); await snap('move');
await chip.click({ timeout: 90_000 }).catch(() => {}); // Ion cannot answer while it copies itself, and then it ends
await until('it is in Applications', () => fs.existsSync('/Applications/Ion.app/Contents/MacOS/Ion'), 120_000);
await until('and opened from there', () => execFileSync('ps', ['-axo', 'args'], { encoding: 'utf8' }).split('\n').some((l) => l.startsWith('/Applications/Ion.app/Contents/MacOS/Ion')) && log().split(' started:').length > 2, 120_000);
void app;
process.exit(0);
