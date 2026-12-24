// The first minutes with Ion on a computer that has no coding agent: both are installed with their real installers, up to
// where each asks to sign in, then a first project is made.
//   ION_APP=<its program> node test/release/first-run.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { log, open, until, wait } from './helper.mjs';

const { app, w, snap } = await open(process.env.ION_APP);
process.on('uncaughtException', async (e) => { console.error(e); await snap('failed'); console.error(log()); process.exit(1); });
const errors = [];
w.on('pageerror', (e) => errors.push(e.message));
const version = await app.evaluate(({ app: a }) => a.getVersion());
const one = (name) => w.locator('.one').filter({ hasText: name });

await until('getting started', () => w.locator('#welcome .one').first().isVisible());
assert.equal(await w.locator('#welcome .build').textContent(), `Ion ${version}`);
for (const name of ['Claude Code', 'Codex']) assert.match(await one(name).innerText(), /Not installed/, `${name} must not be here yet`);
assert.equal(await w.locator('.where').isVisible(), false, 'no project before there is an agent');
await wait(700); await snap('first');

for (const name of ['Claude Code', 'Codex']) {
  await one(name).click();
  await w.locator('.need .run').click();
  await until(`installing ${name}`, async () => (await w.locator('.need .working').innerText()).startsWith('Installing'));
  await snap('first');
  await until(`${name} asks to sign in`, async () => {
    if (await w.locator('.need .run').filter({ hasText: 'Try again' }).count()) { await snap('failed'); throw new Error(`${name} was not installed: ${await w.locator('.need .term').innerText()}`); }
    return await w.locator('.need .working').innerText() === 'Sign in in your browser';
  }, 240_000);
  await wait(3000);
  await w.locator('.need .details').click();
  await wait(500); await snap('first');
  await w.locator('.need .stop').click(); // no account here
  await until(`${name} is here, not signed in`, async () => /Not signed in/.test(await one(name).innerText()), 40_000);
  await snap('first');
}

await one('Claude Code').click();
await until('a name for the project', () => w.locator('.where input').isVisible());
await w.locator('.where input').press('Enter');
await until('the project is open', async () => await w.locator('#where').textContent() === 'default');
assert.ok(fs.existsSync(path.join(os.homedir(), 'ion/projects/default/.git')), 'with git');
const screen = () => w.locator('.tile .xterm-rows, .tile .xterm-accessibility').allInnerTexts().then((t) => t.join('\n'));
await until('Claude Code itself is running in it', () => app.evaluate((_e, home) => globalThis.process.getBuiltinModule('node:child_process').execFileSync('ps', ['-axo', 'args'], { encoding: 'utf8' }).split('\n').some((l) => l.includes('--mcp-config=') && l.includes('claude') && !l.includes('ps -axo') && home), os.homedir()), 30_000);
await wait(4000); await snap('first');
assert.doesNotMatch(await screen(), /command not found/);

await w.locator('#agents').click();
await until('versions of everything', async () => { const t = await w.locator('#status').innerText(); return t.includes(version) && (t.match(/\d+\.\d+\.\d+/g) ?? []).length >= 3; });
await wait(500); await snap('first');
await w.keyboard.press('Escape');

// What a shell in a tile sees: agents by name, and nothing of Ion's own packaging.
await w.locator('#new-shell').click();
await until('a second tile', async () => await w.locator('.tile').count() === 2);
await wait(2500);
const out = path.join(os.tmpdir(), 'ion-shell.txt');
await w.keyboard.type(`{ type claude codex; env; } > ${out} 2>&1; echo end >> ${out}\n`);
const said = await until('a shell answers', () => { const t = fs.readFileSync(out, 'utf8'); return t.endsWith('end\n') && t; });
assert.equal((said.match(/function/g) ?? []).length >= 2, true, said.split('\n').slice(0, 4).join('\n'));
assert.doesNotMatch(said, /^(PATH|LD_LIBRARY_PATH|XDG_DATA_DIRS)=.*\.mount_/m, 'nothing of the AppImage');

await w.evaluate(() => { window.host.call('quit'); }).catch(() => {});
await wait(4000);
const back = await open(process.env.ION_APP);
await until('the project is back after a restart', async () => await back.w.locator('#where').textContent() === 'default' && await back.w.locator('.tile').count() === 2);
await wait(3000); await back.snap('back');
assert.deepEqual(errors, []);
assert.doesNotMatch(log(), / error /, log());
await back.app.close();
console.log('done');
process.exit(0);
