import assert from 'node:assert/strict';
import test from 'node:test';
import { folder, launch, until, wait } from './helper.mjs';

test('quitting with no terminal at all', async () => {
  const { app } = await launch({ env: { ION_DIR: '' }, expect: '#welcome .one' });
  const child = app.process();
  const ended = new Promise((done) => { child.on('exit', (code, signal) => done({ code, signal })); });
  await app.close();
  assert.deepEqual(await ended, { code: 0, signal: null });
});

test('quitting waits for the terminals, and not for long', async () => {
  const { app, w } = await launch({ env: { ION_DIR: folder('quit') } });
  // One that will not be told to go, and several that end just as Ion does.
  await w.keyboard.type("trap '' HUP TERM; sleep 60 & sleep 60\n");
  for (let i = 2; i <= 6; i += 1) { await w.click('#new-shell'); await until('tile', async () => await w.locator('.tile').count() === i); }
  await wait(1200);
  const child = app.process();
  const ended = new Promise((done) => { child.on('exit', (code, signal) => done({ code, signal })); });
  const began = Date.now();
  await app.close();
  assert.deepEqual(await ended, { code: 0, signal: null }, 'it did not crash');
  assert.ok(Date.now() - began < 5000, `it took ${Date.now() - began} ms`);
});
