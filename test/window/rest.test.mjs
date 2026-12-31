// The agent of an app is ended when nobody has looked for a while, and its conversation is there again when it is wanted.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { until, wait } from './helper.mjs';
import { opened, withApp } from './pretend.mjs';

const says = (w) => w.locator('.change p').textContent();

for (const agent of ['Claude', 'Codex']) {
  test(`${agent} rests when nobody looks, and pressing Ion goes on with the same conversation`, async (t) => {
    const { w, errors, snap, started, shows, choice } = await withApp(t, { clock: true });
    const me = agent.toLowerCase();
    const press = () => w.click('.change .ask');
    const running = () => w.locator('.change .talk .screen').count();
    await press();
    await choice(agent).click();
    await w.keyboard.type('bigger');
    await w.keyboard.press('Enter');
    await until('changed', async () => await shows() === `${me} 1`);
    await until('finished', async () => !(await w.locator('.change:is(.working, .sent)').count()));

    await w.clock.fastForward('09:00');
    await wait(300);
    assert.equal(await running(), 1, 'not yet');
    await press();
    await opened(w);
    await w.clock.fastForward('30:00');
    await wait(300);
    assert.equal(await running(), 1, 'never while it is on show');
    await press();
    await w.clock.fastForward('11:00');
    await until('at rest', async () => !(await running()));

    await press();
    await opened(w);
    assert.equal(await w.locator('.change .box > textarea').isVisible(), false);
    await until('ready', async () => await w.locator('.change .to span').textContent() === agent);
    await wait(300); await snap(`thread-back-${me}`);
    assert.equal(started().length, 2);
    assert.deepEqual([started()[1].me, started()[1].ask, started()[1].limited], [me, null, true]);
    assert.ok(started()[1].old.startsWith(`${me}-`));
    await w.keyboard.type('redder');
    await w.keyboard.press('Enter');
    await until('changed again', async () => await shows() === `${me} 2`);
    await until('finished again', async () => !(await w.locator('.change.working').count()));
    assert.equal(started().length, 2, 'all in one conversation');

    // Opened only to look, it rests too, though an agent may have reported nothing.
    await press();
    await w.clock.fastForward('11:00');
    await until('at rest again', async () => !(await running()));
    await press();
    await until('ready again', async () => await w.locator('.change .to span').textContent() === agent);
    await press();
    await w.clock.fastForward('11:00');
    await until('at rest after a look', async () => !(await running()));
    assert.equal(await says(w), '');
    assert.deepEqual(errors, []);
  });
}

test('a conversation that cannot be opened again leaves the box to write in, and says why', async (t) => {
  const { w, errors, bin, started, ask, shows } = await withApp(t, { clock: true });
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  await until('finished', async () => !(await w.locator('.change.working').count()));
  await w.clock.fastForward('11:00');
  await until('at rest', async () => !(await w.locator('.change .talk .screen').count()));
  fs.writeFileSync(path.join(bin, 'forgotten'), '');
  await w.click('.change .ask');
  await w.locator('.change .box:not(.away) > textarea').waitFor();
  assert.match(await w.locator('.change .to span').textContent(), /could not be opened: No conversation found/);
  await w.keyboard.type('red');
  await w.keyboard.press('Enter');
  await until('changed again', async () => await shows() === 'claude 2');
  assert.equal(started().at(-1).old, null);
  assert.deepEqual(errors, []);
});
