import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

test('apps: waiting tile, approval, sandbox, agent state, drawer, deletion', async (t) => {
  const dir = folder('apps');
  const { app, w, errors, snap, data } = await launch({ env: { ION_DIR: dir } });
  t.after(() => app.close());
  const { hook, call } = await tileSocket(w, dir);

  // Asking about apps makes no room. The agent does when it starts on a new one, and the app lands in that place.
  await hook('SessionStart', { source: 'startup' });
  await hook('UserPromptSubmit', { prompt: '/ion list my apps' });
  await call('list_ion_apps');
  await wait(300);
  assert.equal(await w.locator('.tile').count(), 1);
  await hook('UserPromptSubmit', { prompt: '/ion a probe' });
  await call('prepare_ion_app', { ask: 'a probe' });
  await until('forming tile', async () => await w.locator('.tile').count() === 2);
  assert.equal(await w.locator('.waiting p').textContent(), 'a probe');
  await until('clock runs', async () => (await w.locator('.waiting time').textContent()) !== '0:00');
  await snap('forming');
  const html = `<pre id=o>waiting</pre><pre id=s></pre><script>
    ion.onFeed('n', (d, e) => { o.textContent = e || JSON.stringify(d); });
    (async () => { const r = {};
      try { await fetch('https://example.com'); r.fetch = 'LEAK'; } catch { r.fetch = 'no'; }
      try { parent.document.body; r.parent = 'LEAK'; } catch { r.parent = 'no'; }
      try { localStorage.x = 1; r.store = 'LEAK'; } catch { r.store = 'no'; }
      r.host = typeof window.host; s.textContent = JSON.stringify(r); })();
    setTimeout(() => { throw new Error('planned'); }, 50);
  </script>`;
  const made = await call('create_ion_app', { title: 'Probe', html, glyph: 'M12 3a9 9 0 1 0 9 9M12 12l6-6', feeds: [{ id: 'n', command: ['/bin/sh', '-c', 'echo "{\\"n\\":$(date +%s)}"'], every: 5 }] });
  assert.match(made.approval, /waiting/);
  assert.equal(await w.locator('.tile').count(), 2);
  await wait(850); await snap('gather');
  await wait(1400); await snap('gate');

  // Nothing runs until the user presses run, and changed commands ask again.
  const frame = () => w.frames().find((f) => f.url().includes(made.id));
  assert.equal(await frame().locator('#o').textContent(), 'waiting');
  await w.click('.gate .run');
  await until('feed', async () => /"n":/.test(await frame().locator('#o').textContent()));
  assert.equal(await frame().locator('#s').textContent(), '{"fetch":"no","parent":"no","store":"no","host":"undefined"}');
  const [info] = await call('list_ion_apps');
  assert.match(info.recentErrors[0], /planned/);
  assert.match((await call('update_ion_app', { id: made.id, feeds: [{ id: 'n', command: ['whoami'], every: 5 }] })).approval, /waiting/);
  await assert.rejects(call('update_ion_app', { id: made.id, glyph: '"><script>' }), /glyph/);

  // Claude's state shows on its tile.
  await hook('PermissionRequest');
  await until('asking', () => w.locator('.edge.asking').count());
  await hook('Stop');
  await until('settled', async () => !(await w.locator('.edge.asking').count()));
  await hook('UserPromptSubmit', { prompt: '/ion make the probe say more' });
  await call('update_ion_app', { id: made.id, title: 'Probe' });
  await wait(300);
  assert.equal(await w.locator('.tile').count(), 2, 'a change to an app needs no room');
  await call('prepare_ion_app', { ask: 'the weather' });
  await until('second forming', async () => await w.locator('.tile').count() === 3);
  await hook('Stop');
  await until('forming let go', async () => await w.locator('.tile').count() === 2);


  // One icon holds every app by name; deleting takes two presses and leaves nothing on disk.
  const files = () => fs.readdirSync(path.join(data, 'apps'));
  const approvals = () => JSON.parse(fs.readFileSync(path.join(data, 'approvals.json'), 'utf8'));
  const tide = await call('create_ion_app', { title: 'Tide clock', html: '<p>tide', glyph: 'M3 12h18M12 3v18' });
  await call('create_ion_app', { title: 'Build watcher', html: '<p>build' });
  await call('close_ion_app', { id: made.id });
  await until('put away', async () => await w.locator('.tile').count() === 3);
  await w.click('#apps');
  await until('drawer', async () => await w.locator('#drawer .app').count() === 3);
  assert.deepEqual(await w.locator('#drawer .face-of span').allTextContents(), ['Build watcher', 'Probe', 'Tide clock']);
  assert.equal(await w.locator('#drawer .app.shown').count(), 2);
  await wait(400); await snap('drawer');
  await w.keyboard.type('pro');
  assert.deepEqual(await w.locator('#drawer .face-of span').allTextContents(), ['Probe']);
  await w.click('#drawer .face-of');
  await until('app back', async () => await w.locator('.tile').count() === 4);

  // Approve it again, so there is an approval to clean up.
  await w.click('.gate .run');
  await until('approved', () => approvals().length === 2);
  await w.click('#apps');
  const probe = w.locator('#drawer .app').filter({ has: w.locator('[aria-label="Probe"]') });
  await probe.hover();
  await probe.locator('.x:not(.back)').click();
  await wait(300); await snap('drawer-armed');
  assert.equal(files().length, 3, 'one press deletes nothing');
  // An agent changing an app meanwhile does not undo the first press.
  await call('update_ion_app', { id: tide.id, html: '<p>tide, again' });
  await wait(200);
  await probe.locator('.x:not(.back)').click();
  await until('deleted', () => files().length === 2);
  assert.ok(!files().some((f) => f === made.id));
  assert.equal(fs.existsSync(path.join(data, 'trash')), false);
  await until('its tile went too', async () => await w.locator('.tile').count() === 3);
  assert.deepEqual(await w.locator('#drawer .face-of span').allTextContents(), ['Build watcher', 'Tide clock']);
  await wait(120); await snap('drawer-gone');
  await w.keyboard.press('Escape');
  assert.deepEqual(errors, []);
});
