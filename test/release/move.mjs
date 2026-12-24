// Opened from the dmg itself, Ion cannot update, says so, and moves to Applications when asked.
//   ION_APP=<its program on the mounted dmg> node test/release/move.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { log, open, until, wait } from './helper.mjs';

const { app, w, snap } = await open(process.env.ION_APP);
const chip = w.locator('#update');
await until('it asks to be moved', async () => await chip.textContent() === 'Move to Applications' && await chip.isVisible());
await wait(500); await snap('move');
await chip.click();
await until('it is in Applications', () => fs.existsSync('/Applications/Ion.app/Contents/MacOS/Ion'), 60_000);
await until('and opened from there', () => execFileSync('ps', ['-axo', 'args'], { encoding: 'utf8' }).split('\n').some((l) => l.startsWith('/Applications/Ion.app/Contents/MacOS/Ion')) && log().split(' started:').length > 2, 60_000);
void app;
process.exit(0);
