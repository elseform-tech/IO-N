import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

test('agents: versions, an update by hand, a failure, one that is missing', async (t) => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  const feed = (v) => `data:application/json,{"latest":"${v}"}`;
  const list = path.join(bin, 'agents.json');
  fs.writeFileSync(list, JSON.stringify({
    claude: { name: 'Claude Code', install: 'true', update: ['update'], login: ['auth', 'status'], feed: feed('2.1.10') },
    codex: { name: 'Codex', install: 'true', plugin: { id: 'ion@ion', version: '1.0.0', files: 'codex', list: ['list'], add: [['put', '{files}'], ['add']] } },
  }));
  // The first update fails, the second works.
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh
cd ${bin}
case "$1" in
  --version) echo "$(cat v 2>/dev/null || echo 2.1.9) (Claude Code)" ;;
  auth) echo '{"loggedIn": false}' ;;
  update) echo ran >> ran; sleep 1; if [ -f tried ]; then echo 2.1.10 > v; else touch tried; echo "no space left"; exit 1; fi ;;
esac
`, { mode: 0o755 });
  const dir = folder('agents');
  const { app, w, errors, snap, data } = await launch({ env: { ION_AGENTS: list, ION_DIR: dir } });
  t.after(() => app.close());
  const { hook } = await tileSocket(w, dir);
  await hook('SessionStart', { source: 'startup' });
  const claude = w.locator('.agent').filter({ hasText: 'Claude Code' });
  const says = async (text) => (await claude.textContent()).includes(text);

  await until('the icon lights up by itself', () => w.locator('#agents.news').count(), 12000);
  assert.equal(fs.existsSync(path.join(bin, 'ran')), false, 'looking never updates');
  await w.click('#agents');
  await until('version and status', async () => await says('2.1.9') && await says('2.1.10 is out\nNot signed in\n1 running'));
  await wait(400); await snap('agents');

  await w.click('[aria-label="Update Claude Code"]');
  await until('updating', () => says('Updating'));
  await snap('agents-updating');
  await until('says why it failed', () => says('no space left'));
  await snap('agents-failed');
  await w.click('[aria-label="Update Claude Code"]');
  await until('updated', async () => await says('2.1.10') && await says('Restart running tiles to use it'));
  await wait(200); await snap('agents-updated');
  assert.equal(await w.locator('#agents.news').count(), 0);
  assert.equal(fs.readFileSync(path.join(bin, 'ran'), 'utf8'), 'ran\nran\n');

  await w.keyboard.press('Escape');
  // Each agent has its own button, and one that is not installed leads to setting it up.
  await w.click('#new-claude');
  await until('a claude tile', async () => await w.locator('.tile').count() === 2);
  await w.click('#new-codex');
  await w.locator('#welcome [aria-pressed="true"]').filter({ hasText: 'Codex' }).waitFor();
  await w.click('#welcome .leave');
  fs.writeFileSync(path.join(bin, 'codex'), `#!/bin/sh
cd ${bin}
case "$1" in
  --version) echo 0.1.0 ;;
  list) if [ -f added ]; then echo '{"installed":[{"pluginId":"ion@ion","version":"1.0.0","enabled":true}]}'; else echo '{"installed":[]}'; fi ;;
  put) echo "$2" >> put ;;
  add) if [ -f once ]; then touch added; else touch once; echo "disk full"; exit 1; fi ;;
esac
`, { mode: 0o755 });
  await w.click('#agents');
  await until('codex noticed', () => w.locator('.agent').filter({ hasText: '0.1.0' }).count());
  // Codex lists only installed plugins under @, so Ion offers to add itself. It never does so unasked.
  await w.click('[aria-label="Add @Ion to Codex"]');
  await until('says why it was not added', () => w.locator('.agent.failed').filter({ hasText: 'disk full' }).count());
  await w.click('[aria-label="Add @Ion to Codex"]');
  await until('added', async () => !(await w.locator('[aria-label="Add @Ion to Codex"]').count()) && !(await w.locator('.agent.busy').count()));
  const files = fs.readFileSync(path.join(bin, 'put'), 'utf8').trim().split('\n').at(-1);
  assert.ok(files.startsWith(data), 'its files are kept with Ion\'s data');
  assert.equal(JSON.parse(fs.readFileSync(path.join(files, 'plugins/ion/.codex-plugin/plugin.json'), 'utf8')).name, 'ion');
  await w.keyboard.press('Escape');
  await w.click('#new-codex');
  await until('a codex tile', async () => await w.locator('.tile').count() === 3);
  assert.equal(await w.evaluate(() => window.host.call('init').then((s) => s.agent)), 'codex', 'Cmd+N now repeats Codex');
  fs.rmSync(path.join(bin, 'codex'));
  assert.equal(await w.locator('#status[open]').count(), 0);
  await w.click('#agents');
  await until('codex gone', () => w.locator('[aria-label="Install Codex"]').count());
  await w.click('[aria-label="Install Codex"]');
  await w.locator('#welcome [aria-pressed="true"]').filter({ hasText: 'Codex' }).waitFor();
  assert.deepEqual(errors, []);
});
