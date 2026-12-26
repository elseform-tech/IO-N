import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

test('the waiting tile outlives Escape', async (t) => {
  const dir = folder('pause');
  const { app, w, errors, snap } = await launch({ env: { ION_DIR: dir } });
  t.after(() => app.close());
  const { hook, call } = await tileSocket(w, dir);
  const transcript = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(transcript, '{"text":"[Request interrupted by user]"}\n'); // an old one, which must not count
  const say = (name, more) => hook(name, { transcript_path: transcript, ...more });
  const waiting = () => w.locator('.waiting').count();
  const paused = () => w.locator('.waiting.paused').count();
  const clock = () => w.locator('.waiting time').textContent();
  await say('SessionStart', { source: 'startup' });

  // Escape while Claude's screen keeps moving: it is still at work, and so is the tile.
  await w.keyboard.type('for i in $(seq 60); do echo $i; sleep 0.1; done\n');
  await say('UserPromptSubmit', { prompt: '/ion a lighthouse' });
  await call('prepare_ion_app', { ask: 'a lighthouse' });
  await until('waiting', waiting);
  await w.keyboard.press('Escape');
  await wait(3500);
  assert.equal(await waiting(), 1);
  assert.equal(await paused(), 0);
  await wait(3000);

  // Claude notes a real interruption: the tile rests, keeps its place, and its clock stops.
  await w.keyboard.press('Escape');
  fs.appendFileSync(transcript, '{"text":"[Request interrupted by user]"}\n');
  await until('paused', paused, 1500);
  const at = await clock();
  await wait(1300); await snap('paused');
  assert.equal(await clock(), at);
  await say('PostToolUse'); // a late report from before the interruption
  await wait(200);
  assert.equal(await paused(), 1);

  // The next thing said wakes the same tile, and the app lands there.
  await say('UserPromptSubmit', { prompt: 'make it blue' });
  await until('awake', async () => !(await paused()));
  assert.equal(await w.locator('.waiting p').textContent(), 'a lighthouse');
  await until('clock goes on', async () => await clock() !== at);
  await call('create_ion_app', { title: 'Lighthouse', html: '<p>light' });
  await until('landed', async () => !(await waiting()));
  assert.equal(await w.locator('.tile').count(), 2);
  await say('Stop');
  await w.keyboard.press('Control+c'); // a slow computer may still be counting, and its screen must fall still below

  // Once it has landed, ordinary prompts make no room. A screen that falls still also counts as stopped.
  await say('UserPromptSubmit', { prompt: 'thanks' });
  await wait(300);
  assert.equal(await waiting(), 0);
  await say('UserPromptSubmit', { prompt: '/ion a buoy' });
  await call('prepare_ion_app', { ask: 'a buoy' });
  await until('waiting again', waiting);
  await w.keyboard.press('Escape');
  await until('still', paused, 4500);
  await w.click('.waiting .x');
  await until('put away', async () => !(await waiting()));
  assert.equal(await w.locator('.tile').count(), 2);
  await say('UserPromptSubmit', { prompt: 'something else' });
  await wait(300);
  assert.equal(await waiting(), 0, 'a tile put away stays away');
  assert.deepEqual(errors, []);
});
