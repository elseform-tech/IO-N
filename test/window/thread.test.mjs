import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';
import { pretend } from './pretend.mjs';

async function withApp(t, { agents = pretend(), dir = folder('harbour'), data } = {}) {
  const ion = await launch({ data, env: { ION_DIR: dir, ...agents.env } });
  t.after(() => ion.app.close().catch(() => {}));
  const { w } = ion;
  const { call } = await tileSocket(w, dir);
  const made = await call('create_ion_app', { title: 'Tide clock', html: '<p>tide</p>' });
  await w.locator('.change .ask').waitFor();
  const ask = async (text) => { await w.click('.change .ask'); await w.locator('.change .box > textarea').waitFor(); await w.keyboard.type(text); await w.keyboard.press('Enter'); };
  // While the app is replaced by its next version there is nothing to read.
  const shows = async () => w.frames().find((f) => f.url().includes(made.id))?.locator('p').textContent().catch(() => null);
  const choice = (name) => w.locator(`.change .to button[aria-label="${name}"]`);
  return { ...ion, ...agents, agents, dir, call, made, ask, shows, choice };
}
const says = (w) => w.locator('.change p').textContent();

test('an app has a thread of its own: out of sight, limited, and shown on the app when wanted', async (t) => {
  const { w, errors, snap, started, dir, made, ask, shows, choice } = await withApp(t);
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  assert.deepEqual(started(), [{ me: 'claude', ask: `About the Ion app ${made.id}: bigger`, old: null, cwd: fs.realpathSync(dir), thread: made.id, online: true, limited: true }]);
  assert.equal(await w.locator('.tile').count(), 2, 'it takes no room of its own');
  assert.equal(await w.locator('.change .box:not(.away)').count(), 0);
  await until('finished', async () => !(await w.locator('.change.working').count()));
  assert.equal(await w.locator('#brand .count').textContent(), '', 'what finished in plain sight does not call');

  // Its screen is there to write on, and Escape is the agent's.
  await w.click('.change .ask');
  await until('its screen', () => w.locator('.change .talk .xterm').isVisible());
  assert.equal(await w.locator('.change .box > textarea').isVisible(), false, 'there is one place to write');
  await w.keyboard.press('Escape');
  await w.keyboard.press('Backspace');
  assert.equal(await w.locator('.change .box.talking:not(.away)').count(), 1);
  await wait(300); await snap('thread-open');
  await w.keyboard.type('ask');
  await w.keyboard.press('Enter');
  await until('asking', () => w.locator('.change .face.asking').count());
  assert.equal(await choice('Codex').isDisabled(), false, 'offered from when it was opened');
  await w.click('.change .ask');
  assert.match(await says(w), /asking you something/);
  assert.equal(started().length, 1, 'all in one conversation');

  // The inbox has it too, and leads to it.
  assert.equal(await w.locator('#brand .count').textContent(), '1');
  await w.click('#brand');
  await w.locator('.letter').click();
  await w.click('.there');
  await until('there', () => w.locator('.change .talk .xterm').isVisible());
  assert.equal(await choice('Codex').isDisabled(), true, 'not while it is in the middle of something');
  assert.deepEqual(errors, []);
});

test('another agent can take over, each takes up its own conversation, and Ion remembers after a restart', async (t) => {
  const first = await withApp(t);
  const { w, started, ask, shows, choice, app, data, agents, dir, made } = first;
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  await until('finished', async () => !(await w.locator('.change.working').count()));
  await w.click('.change .ask');
  await choice('Codex').click();
  await w.keyboard.type('blue');
  await w.keyboard.press('Enter');
  await until('codex did', async () => await shows() === 'codex 2');
  assert.deepEqual([started()[1].me, started()[1].old, started()[1].limited], ['codex', null, true]);
  assert.match(started()[1].ask, /: blue\n\n\(Asked of another agent before this[\s\S]*\n- bigger\)$/);
  await until('finished', async () => !(await w.locator('.change.working').count()));
  await wait(600);
  await app.close();

  const { app: again, w: w2, errors } = await launch({ data, env: { ION_DIR: dir, ...agents.env } });
  t.after(() => again.close());
  await w2.locator('.change .ask').waitFor();
  assert.equal(started().length, 2, 'nothing starts by itself');
  await w2.click('.change .ask');
  assert.equal(await w2.locator('.change .to button').first().getAttribute('aria-label'), 'Codex', 'the one it was last with');
  await w2.locator('.change .to button[aria-label="Claude"]').click();
  await w2.keyboard.type('red');
  await w2.keyboard.press('Enter');
  await until('claude again', () => started().length === 3);
  assert.match(started()[2].old, /^claude-\d+$/);
  assert.match(started()[2].ask, /: red\n[\s\S]*\n- blue\)$/);
  assert.ok(made.id);
  assert.deepEqual([...first.errors, ...errors], []);
});

test('a conversation that is gone is begun anew, and an agent that cannot start says why', async (t) => {
  const { w, errors, bin, started, ask, shows, call, made } = await withApp(t);
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  await until('finished', async () => !(await w.locator('.change.working').count()));
  // Put away and opened again, the app has its thread still, but nothing runs meanwhile.
  await call('close_ion_app', { id: made.id });
  await until('gone', async () => !(await w.locator('.change').count()));
  await call('open_ion_app', { id: made.id });
  await w.locator('.change .ask').waitFor();
  fs.writeFileSync(path.join(bin, 'forgotten'), '');
  await ask('red');
  await until('changed again', async () => await shows() === 'claude 2');
  assert.deepEqual(started().map((s) => !!s.old), [false, true, false]);

  await until('finished', async () => !(await w.locator('.change.working').count()));
  await call('close_ion_app', { id: made.id });
  await until('gone', async () => !(await w.locator('.change').count()));
  await call('open_ion_app', { id: made.id });
  fs.writeFileSync(path.join(bin, 'broken'), '');
  await ask('green');
  await until('why', async () => /could not start: This needs bubblewrap/.test(await says(w)));
  await w.click('.change .ask');
  assert.equal(await w.locator('.change .box > textarea').inputValue(), 'green', 'what was written is not lost');
  assert.deepEqual(errors, []);
});

test('the main agent and the thread change one app at the same time, and neither is lost', async (t) => {
  const { w, errors, bin, ask, shows, call, made } = await withApp(t);
  await ask('add slowly');
  await until('at work', () => w.locator('.change.working').count());
  await wait(700); // it has read the app and is writing
  const now = await call('get_ion_app', { id: made.id });
  await call('update_ion_app', { id: made.id, based_on: now.version, html: '<p>tide main</p>' });
  await until('both', async () => await shows() === 'tide main claude');
  assert.match(fs.readFileSync(path.join(bin, 'refused.txt'), 'utf8'), /now version 2, and your change is based on 1/);
  await assert.rejects(call('update_ion_app', { id: made.id, based_on: 2, html: '<p>late</p>' }), /has changed/, 'and the other way round');
  assert.deepEqual(errors, []);
});

test('several apps are worked on at once, each by its own thread', async (t) => {
  const { w, errors, bin, dir, call, started, app } = await withApp(t);
  const others = [];
  for (const n of [2, 3, 4]) others.push(await call('create_ion_app', { title: `App ${n}`, html: '<p>new</p>' }));
  await until('all there', async () => await w.locator('.change .ask').count() === 4);
  const asks = w.locator('.change .ask');
  for (let i = 0; i < 4; i += 1) {
    await asks.nth(i).click();
    await w.locator('.change .box:not(.away) > textarea').waitFor();
    await w.keyboard.type(`hold ${i}`);
    await w.keyboard.press('Enter');
  }
  await until('all at work', async () => await w.locator('.change.working').count() === 4, 20000);
  fs.writeFileSync(path.join(bin, 'go'), '');
  await until('all finished', async () => !(await w.locator('.change:is(.working, .sent)').count()), 15000);
  const apps = await call('list_ion_apps');
  assert.equal(new Set(started().map((s) => s.thread)).size, 4);
  for (const a of apps) assert.equal((await call('get_ion_app', { id: a.id })).html, '<p>claude 1</p>', a.title);
  // One deleted while its thread works takes the thread with it, and the others carry on.
  const [gone, stays] = await Promise.all(others.slice(0, 2).map((a) => w.evaluate((id) => id, a.id)));
  const tileOf = (id) => w.locator('.tile', { has: w.locator(`iframe[src*="${id}"]`) });
  for (const id of [gone, stays]) {
    await tileOf(id).locator('.ask').click();
    await until('its screen', () => tileOf(id).locator('.talk .xterm').isVisible());
    await w.keyboard.type('slow again');
    await w.keyboard.press('Enter');
    await until('at work', () => tileOf(id).locator('.change.working').count());
    await tileOf(id).locator('.ask').click();
  }
  await w.evaluate((id) => window.host.call('app:delete', { id }), gone);
  await until('three left', async () => await w.locator('.change').count() === 3);
  await until('the other did it', async () => (await call('get_ion_app', { id: stays })).html === '<p>claude 2</p>');
  await assert.rejects(call('get_ion_app', { id: gone }), /No Ion app/);
  assert.ok(dir && app);
  assert.deepEqual(errors, []);
});

test('a thread that breaks off says so, and one app keeps one thread in two projects', async (t) => {
  const { w, errors, app, ask, shows, made, started, dir } = await withApp(t);
  await ask('crash');
  await until('said', async () => /stopped before it had finished/.test(await says(w)));
  await ask('bigger');
  await until('changed', async () => await shows() === 'claude 1');
  await until('finished', async () => !(await w.locator('.change.working').count()));
  assert.equal(started().length, 2);
  await w.click('.change .ask');
  await until('its screen', () => w.locator('.change .talk .xterm').isVisible());

  const two = folder('lantern');
  await app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), two);
  await until('away', async () => await w.locator('#where').textContent() === 'lantern');
  await w.evaluate(([id, project]) => window.host.call('app:open', { id, project, by: 'user' }), [made.id, fs.realpathSync(two)]).catch(() => {});
  await w.evaluate(([id, project]) => window.host.call('app:open', { id, project, by: 'user' }), [made.id, two]);
  const here = w.locator('.board:not([hidden]) .change');
  await here.locator('.ask').click();
  await until('it came along', () => here.locator('.talk .xterm').isVisible());
  await w.keyboard.type('redder');
  await w.keyboard.press('Enter');
  await until('at work or done', () => w.locator('.board:not([hidden]) .change').count());
  await wait(600);
  assert.equal(started().length, 2, 'the same conversation');
  await app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), dir);
  await until('back', async () => await w.locator('#where').textContent() === 'harbour');
  assert.equal(await w.locator('.board:not([hidden]) .change .box:not(.away)').count(), 0, 'no empty panel is left behind');
  assert.deepEqual(errors, []);
});

test('an agent in the project passes on what is for an app: a new one, or a change, and carries on', async (t) => {
  const { w, errors, made, started, passed, shows, call, snap, app, dir } = await withApp(t);
  await w.click('#new-codex');
  await until('an agent in the project', () => started().length === 1);
  await wait(500);
  const main = w.locator('.tile:has(> .fill.term)').last();
  const say = async (text) => { await main.click(); await w.keyboard.type(text); await w.keyboard.press('Enter'); };
  await say('/ion a buoy');
  await until('its own agent', () => started().length === 2);
  await wait(300); await snap('passed-on');
  assert.deepEqual([started()[1].me, started()[1].limited, started()[1].thread], ['codex', true, passed()[0].result.id], 'with the agent it was asked of');
  assert.match(started()[1].ask, /: a buoy$/);
  assert.equal(started()[1].online, false, 'an agent cannot get out to the internet through it');
  assert.equal(await w.evaluate(() => !document.activeElement.closest('.change')), true, 'the keyboard stays where the user is');
  await until('made', async () => (await call('get_ion_app', { id: passed()[0].result.id })).html === '<p>codex 1</p>');

  // A change goes the same way, keeps the agent the app was with.
  const tile = w.locator('.tile', { has: w.locator(`iframe[src*="${made.id}"]`) });
  await tile.locator('.ask').click();
  await tile.locator('.to button[aria-label="Claude"]').click();
  await w.keyboard.type('bigger');
  await w.keyboard.press('Enter');
  await until('changed', async () => await shows() === 'claude 1');
  await until('finished', async () => !(await w.locator('.change.working').count()));
  await say(`/ion ${made.id}: wait for me`);
  await until('taken up', () => started().length === 4);
  assert.deepEqual([started()[3].me, !!started()[3].old], ['claude', true]);
  await until('at work', () => w.locator('.change.working').count());
  await say(`/ion ${made.id}: red`);
  await until('refused', () => passed().length === 3);
  assert.match(passed()[2].error, /being worked on/);
  await say('/ion nothing-here: red');
  await until('unknown', () => passed().length === 4);
  assert.match(passed()[3].error, /No Ion app/);
  assert.equal(started().length, 4);

  // It is made just the same while the user is in another project.
  await say('/ion slow buoy');
  await app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), folder('lantern'));
  await until('away', async () => await w.locator('#where').textContent() === 'lantern');
  await until('passed', () => passed().length === 5);
  await until('made out of sight', async () => (await call('get_ion_app', { id: passed()[4].result.id })).html === '<p>codex 1</p>');
  assert.equal(started().find((s) => s.thread === passed()[4].result.id).cwd, fs.realpathSync(dir));
  assert.deepEqual(errors, []);
});
