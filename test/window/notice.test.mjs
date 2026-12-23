import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

test('an app that ignores what went wrong still cannot hide it', async (t) => {
  const dir = folder('harbour');
  const { app, w, errors, snap } = await launch({ env: { ION_DIR: dir } });
  t.after(() => app.close());
  const { call } = await tileSocket(w, dir);
  const feed = (id, file) => ({ id, command: ['cat', file], every: 5 });
  const html = '<p>picture</p><script>ion.onFeed("a", () => {});</script>';
  const glyph = 'M4 18V6l8 8 8-8v12';

  // Nothing at all to show: the whole tile says so, until it works.
  const one = await call('create_ion_app', { title: 'One', glyph, html, feeds: [feed('a', 'a.txt')] });
  await w.locator('.gate').waitFor();
  assert.equal(await w.locator('.notice').count(), 0, 'not while it waits to be allowed');
  await w.click('.gate .run');
  await w.locator('.notice.whole').waitFor();
  assert.match(await w.locator('.notice.whole').innerText(), /^Something it needs is not in this folder\s+cat: a\.txt: No such file/);
  await wait(1500); await snap('notice-whole');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'here');
  await until('mended', async () => await w.locator('.notice').count() === 0);
  await call('close_ion_app', { id: one.id });

  // A part is missing: one line, below the app rather than over it, which can be hidden.
  const two = await call('create_ion_app', { title: 'Two', glyph, html, feeds: [feed('a', 'a.txt'), feed('b', 'b.txt')] });
  await w.click('.gate .run');
  await w.locator('.notice.line').waitFor();
  await wait(500); await snap('notice-line');
  const [frame, line] = await Promise.all([w.locator('.tile iframe').boundingBox(), w.locator('.notice.line').boundingBox()]);
  assert.ok(frame.y + frame.height <= line.y + 1);
  await w.click('.notice.line button');
  await wait(5500);
  assert.equal(await w.locator('.notice').count(), 0, 'and stays hidden while nothing new is wrong');
  await call('close_ion_app', { id: two.id });

  // Code that breaks before it draws, code that breaks after, and what the app itself says.
  const three = await call('create_ion_app', { title: 'Three', glyph, html: '<script>throw new Error("planned")</script>' });
  await w.locator('.notice.whole').waitFor();
  assert.match(await w.locator('.notice.whole').innerText(), /Something in this app broke\s+.*planned/);
  const how = async () => (await call('list_ion_apps')).find((a) => a.id === three.id);
  await until('the agent hears that it is blank', async () => (await how()).blank);
  await call('update_ion_app', { id: three.id, html: '<p>drawn</p><script>setTimeout(() => { throw new Error("planned") })</script>' });
  await w.locator('.notice.line').waitFor();
  assert.equal(await w.locator('.notice.whole:not(.mended)').count(), 0);
  assert.equal((await how()).blank, undefined);
  await call('update_ion_app', { id: three.id, html: '<p>drawn</p><script>ion.trouble("No recipes <b>here"); setTimeout(() => ion.trouble(null), 1500)</script>' });
  await until('its own words', async () => (await w.locator('.notice.line p').allTextContents()).join() === 'No recipes <b>here');
  assert.equal((await how()).trouble, 'No recipes <b>here');
  await until('taken back', async () => await w.locator('.notice').count() === 0);
  await until('for the agent too', async () => !(await how()).trouble);

  // An agent undoes its change, by number, and can undo that.
  const { version, earlierVersions } = await call('get_ion_app', { id: three.id });
  assert.deepEqual([version, earlierVersions.map((v) => v.version)], [3, [2, 1]]);
  assert.match((await call('get_ion_app', { id: three.id, version: 2 })).html, /setTimeout\(\(\) => \{ throw/);
  await call('revert_ion_app', { id: three.id, version: 2 });
  await w.locator('.notice.line').waitFor();
  assert.deepEqual((await call('get_ion_app', { id: three.id })).earlierVersions.map((v) => v.version), [3, 1]);
  assert.deepEqual(errors, []);
});
