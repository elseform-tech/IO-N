import assert from 'node:assert/strict';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';
import { pretend } from './pretend.mjs';

test('Ion on an app is the one place to ask: it opens by key or press, keeps a draft, and never moves the app', async (t) => {
  const dir = folder('change');
  const { env, started } = pretend();
  const { app, w, errors, snap } = await launch({ env: { ION_DIR: dir, ...env } });
  t.after(() => app.close());
  const { call } = await tileSocket(w, dir);
  await w.click('#new-claude');
  await until('an agent in the project', () => started().length === 1);
  await call('create_ion_app', { title: 'Tide clock', html: '<p>tide</p>' });
  await w.locator('.change .ask').waitFor();
  assert.deepEqual([await w.locator('.change .wear').count(), await w.locator('#brand .wear').count()], [1, 0], 'it is told from Ion itself');

  await w.frameLocator('.tile iframe').locator('p').waitFor(); // an app that is still loading does not take the keyboard
  await w.locator('.tile:has(iframe)').click();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('change'));
  const text = w.locator('.change .box > textarea');
  await text.waitFor();
  assert.deepEqual(await w.locator('.change .to button:not(.go)').evaluateAll((all) => all.map((b) => b.title)), ['Claude', 'Codex'], 'the agent in the project is no other choice');
  await w.keyboard.type('wider');
  await wait(300); await snap('change-box');
  assert.equal(await w.locator('.fill:has(iframe)').evaluate((f) => f.scrollHeight - f.clientHeight), 0, 'the app cannot slip out of place');
  await w.keyboard.press('Escape');
  assert.equal(await w.locator('.change .box:not(.away)').count(), 0);
  await w.click('.change .ask');
  assert.equal(await text.inputValue(), 'wider');
  await w.keyboard.type('!');
  await w.keyboard.press('Enter');
  await until('its own thread', () => started().length === 2);
  assert.match(started()[1].ask, /: wider!$/);
  assert.ok(started()[1].thread && !started()[0].thread);
  assert.deepEqual(errors, []);
});

test('Ion stands on every app in plain sight, and one that broke is mended by pressing it', async (t) => {
  const dir = folder('broken');
  const { env, started } = pretend();
  const { app, w, errors, snap } = await launch({ env: { ION_DIR: dir, ...env } });
  t.after(() => app.close());
  const { call } = await tileSocket(w, dir);
  const glyph = 'M4 12h16M12 4v16';
  await call('create_ion_app', { title: 'Light', glyph, html: '<style>body { background: #fff }</style><p>x</p>' });
  await call('create_ion_app', { title: 'Asks', glyph, html: '<p>x</p>', feeds: [{ id: 'n', command: ['git', 'log'], every: 60 }] });
  const { id } = await call('create_ion_app', { title: 'Broken', glyph, html: '<script>throw new Error("planned")</script>' });
  const tile = w.locator('.tile', { has: w.locator(`iframe[src*="${id}"]`) });
  await until('it says so', async () => /Press Ion to fix/.test(await tile.locator('.change p').textContent()));
  await w.mouse.move(5, 5);
  await wait(400); await snap('ion-on-apps');
  const seen = await w.locator('.change .ask').evaluateAll((all) => all.map((a) => {
    const r = a.getBoundingClientRect();
    return [getComputedStyle(a).opacity, a.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))];
  }));
  assert.deepEqual(seen, [['1', true], ['1', true], ['1', true]], 'whether it is light, waits to be allowed, or broke');
  assert.equal(await w.locator('.change .face.hurt').count(), 1);

  await tile.locator('.ask').click();
  const text = tile.locator('.box > textarea');
  assert.equal(await text.inputValue(), 'Fix what is wrong with this app');
  await w.keyboard.type('Start over');
  assert.equal(await text.inputValue(), 'Start over', 'writing something else replaces it');
  await text.fill('');
  await w.keyboard.press('Escape');
  await tile.locator('.ask').click();
  await w.keyboard.press('Enter');
  await until('its agent', () => started().length === 1);
  assert.match(started()[0].ask, /: Fix what is wrong with this app$/);
  await until('mended', async () => !(await w.locator('.change .face.hurt').count()) && !(await tile.locator('.change p').textContent()));
  assert.deepEqual(errors, []);
});
