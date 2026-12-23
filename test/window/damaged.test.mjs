import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { launch } from './helper.mjs';

test('a damaged layout is kept, and Ion starts at the beginning', async (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'iontest-'));
  const file = path.join(data, 'state.json');
  fs.writeFileSync(file, '{"projects":[{"id":');
  const { app, w, errors } = await launch({ data, env: { ION_DIR: '' }, expect: '#welcome .one' });
  t.after(() => app.close().catch(() => {}));
  assert.equal(fs.readFileSync(`${file}.damaged`, 'utf8'), '{"projects":[{"id":');
  const log = () => fs.readFileSync(path.join(data, 'ion.log'), 'utf8');
  assert.match(log(), / info Ion .* started/);
  assert.match(log(), / warn state\.json could not be read/);
  assert.ok(await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.at(-1).submenu.items.some((i) => i.label === 'Show Log')));
  // A mistake in Ion's own page is written down.
  await w.evaluate(() => { setTimeout(() => { throw new Error('planned'); }); });
  await w.waitForTimeout(300);
  assert.match(log(), / error window: .*planned/);
  await app.close();
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).projects, []);
  assert.match(log(), / info Ion stopped/);
  assert.deepEqual(errors, []);
});
