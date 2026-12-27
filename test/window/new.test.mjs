import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, until, wait } from './helper.mjs';
import { pretend } from './pretend.mjs';

async function begin(t, { agents = pretend(), dir = folder('harbour'), data } = {}) {
  const ion = await launch({ data, env: { ION_DIR: dir, ...agents.env } });
  t.after(() => ion.app.close().catch(() => {}));
  const { w } = ion;
  const text = w.locator('.change.new .box > textarea');
  const make = async () => { await w.click('#apps'); await w.click('#drawer .make'); await text.waitFor(); };
  const kept = () => fs.readdirSync(path.join(ion.data, 'apps'));
  const shows = async () => w.frames().find((f) => f.url().startsWith('ion-app:'))?.locator('p').textContent().catch(() => null);
  return { ...ion, ...agents, agents, dir, text, make, kept, shows };
}

test('a new app: Ion asks what it is to be, makes room while it is made, and steps aside', async (t) => {
  const { w, errors, snap, text, make, shows, started, kept } = await begin(t);
  await make();
  await until('ready to type', () => text.evaluate((e) => e === document.activeElement));
  await wait(500); await snap('new-ask');
  const [face, tile] = await Promise.all([w.locator('.change.new .face').boundingBox(), w.locator('.tile:has(.change)').boundingBox()]);
  assert.ok(face.width > 60 && Math.abs(face.x + face.width / 2 - tile.x - tile.width / 2) < 4, 'Ion is in the middle');
  assert.ok(await w.locator('.change.new').evaluate((e) => e.scrollHeight <= e.clientHeight), 'with nothing below it to scroll to');
  await w.keyboard.press('Escape');
  assert.equal(await text.isVisible(), true, 'there is nothing behind it to go back to');
  await w.click('.ideas button');
  assert.equal(await text.inputValue(), 'A tide clock');
  await w.keyboard.type(', slowly');
  await w.keyboard.press('Enter');
  await until('on its way', async () => await w.locator('.waiting p').textContent().catch(() => '') === 'A tide clock, slowly');
  await wait(700); await snap('new-forming');
  await until('there', async () => await shows() === 'claude 1');
  await until('nothing before it', async () => !(await w.locator('.waiting, .change.new, .change .box:not(.away), .fill > canvas').count()));
  assert.ok((await w.locator('.change .face').boundingBox()).width < 30, 'Ion is in the corner');
  await wait(600); await snap('new-there');
  assert.equal(started().length, 1);
  assert.equal(kept().length, 1);
  await w.click('#apps');
  assert.deepEqual(await w.locator('#drawer .face-of span').allTextContents(), ['Tide clock']);
  assert.equal(await w.locator('#drawer .back').count(), 0, 'nothing is not an earlier version');
  await wait(400); await snap('new-drawer');
  assert.deepEqual(errors, []);
});

test('a new app nobody described leaves nothing behind, and one left open still asks after a restart', async (t) => {
  const first = await begin(t);
  await first.make();
  assert.equal(first.kept().length, 1);
  await first.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('do', 'close'));
  await until('gone', () => first.kept().length === 0);
  await first.make();
  await first.w.keyboard.press('Escape');
  await first.w.click('#apps');
  assert.equal(await first.w.locator('#drawer .app').count(), 0, 'it is not listed as an app yet');
  await wait(600);
  await first.app.close();
  const again = await begin(t, first);
  await again.text.waitFor();
  await again.text.fill('bigger');
  await again.text.press('Enter');
  await until('made', async () => await again.shows() === 'claude 1');
  assert.deepEqual([...first.errors, ...again.errors], []);
});

test('an agent that asks back is heard, and one that breaks off leaves what was written', async (t) => {
  const { w, errors, text, make, shows, started } = await begin(t);
  await make();
  await w.keyboard.type('chat');
  await w.keyboard.press('Enter');
  await until('its words', () => w.locator('.change .talk .xterm').isVisible());
  assert.equal(await w.locator('.waiting.paused').count(), 1);
  await w.click('.change .talk');
  await w.keyboard.type('bigger');
  await w.keyboard.press('Enter');
  await until('made', async () => await shows() === 'claude 1');
  await until('in sight', async () => !(await w.locator('.waiting, .change .box:not(.away)').count()));

  await make();
  await w.keyboard.type('crash');
  await w.keyboard.press('Enter');
  await until('asked again', async () => await text.isVisible() && /stopped before/.test(await w.locator('.change.new p').textContent()));
  assert.equal(await text.inputValue(), 'crash');
  assert.equal(started().length, 2);
  assert.deepEqual(errors, []);
});
