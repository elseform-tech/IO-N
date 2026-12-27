import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

// A message box like the agents' own: a dim hint while it is empty, and Enter sends.
const BOX = `const fs = require('fs'); let text = '';
const draw = () => process.stdout.write('\\r\\x1b[K\\u276f ' + (text || '\\x1b[2mTry something\\x1b[0m   \u2801  \u2802') + '\\r\\x1b[' + (text.length + 2) + 'C');
process.stdin.setRawMode(true); process.stdin.on('data', (d) => { for (const c of d.toString()) {
  if (c === '\\x04') process.exit();
  if (c === '\\x1a') { process.kill(process.pid, 'SIGSTOP'); continue; }
  if (c === '\\x15') text = ''; else if (c === '\\r') { fs.appendFileSync(process.argv[2] || 'sent.txt', text + '\\n'); text = ''; } else text += c; } draw(); }); draw();`;

// Started by its name only where that matters: people's own shell files may lead `claude` to the real one.
async function withAgent(t, agent, byName) {
  const dir = folder('change');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  fs.writeFileSync(path.join(bin, 'box.js'), BOX);
  fs.writeFileSync(path.join(bin, 'codex'), `#!/bin/sh\nexec node ${bin}/box.js\n`, { mode: 0o755 });
  const ion = await launch({ env: { ION_DIR: dir } });
  t.after(() => ion.app.close());
  const { hook, call } = await tileSocket(ion.w, dir);
  await ion.w.keyboard.type(byName ? `export PATH=${bin}:$PATH; codex\n` : `node ${bin}/box.js\n`);
  await until('box', async () => { await ion.w.keyboard.type('hi\n'); await wait(400); return fs.existsSync(path.join(dir, 'sent.txt')); });
  const made = await call('create_ion_app', { title: 'Tide clock', html: '<p>tide</p>' });
  await ion.w.locator('.change .ask').waitFor();
  const sent = () => { try { return fs.readFileSync(path.join(dir, 'sent.txt'), 'utf8').trim().split('\n').filter((l) => !/^(hi)*$/.test(l)); } catch { return []; } };
  const write = async (text) => { await ion.w.click('.change .ask'); await ion.w.locator('.change .box > textarea').waitFor(); await ion.w.keyboard.type(text); };
  return { ...ion, dir, bin, sent, write, made, hook: (name, more) => hook(name, more, agent) };
}

for (const agent of ['claude', 'codex']) {
  test(`${agent}: a change is asked for on the app itself`, async (t) => {
    const { w, errors, snap, sent, write, made, hook } = await withAgent(t, agent);
    const line = (text) => `About the Ion app ${made.id}: ${text}`;
    await hook('SessionStart', { source: 'startup' });
    await wait(200);
    await snap(`change-face-${agent}`);
    assert.deepEqual([await w.locator('.change .wear').count(), await w.locator('#brand .wear').count()], [1, 0], 'it is told from Ion itself');

    await write('bigger text');
    assert.equal(await w.locator('.tile.aimed').count(), 1, 'the agent it goes to is pointed out');
    await wait(300); await snap(`change-box-${agent}`);
    assert.equal(await w.locator('.fill:has(iframe)').evaluate((f) => f.scrollHeight - f.clientHeight), 0, 'the app cannot slip out of place');
    await w.keyboard.press('Enter');
    await until('sent', () => sent().length === 1);
    assert.deepEqual(sent(), [line('bigger text')]);
    assert.equal(await w.locator('.change .box:not(.away), .tile.aimed').count(), 0);
    await hook('UserPromptSubmit', { prompt: 'x' });
    await until('at work', () => w.locator('.change .face.working').count());

    // While it works, the next one waits, and can be taken back and changed.
    await write('red');
    await w.keyboard.press('Enter');
    await until('held', async () => /Waiting for \w+ to finish/.test(await w.locator('.change p').textContent()));
    await wait(300); await snap(`change-held-${agent}`);
    await write('der');
    assert.equal(await w.locator('.change .box > textarea').inputValue(), 'redder');
    await w.keyboard.press('Enter');
    await hook('PermissionRequest', { tool_name: 'Bash' });
    await until('asking', async () => /your answer/.test(await w.locator('.change p').textContent()));
    await wait(600);
    assert.equal(sent().length, 1, 'a question is never answered with it');
    await hook('PostToolUse');
    await hook('Stop');
    await until('the next', () => sent().length === 2);
    assert.equal(sent()[1], line('redder'));
    await hook('UserPromptSubmit', { prompt: 'x' });
    await hook('Stop');

    // A draft in the agent's own box is left alone.
    await w.locator('.tile:has(.term)').click();
    await w.keyboard.type('mine');
    await write('taller');
    await w.keyboard.press('Enter');
    await until('box', async () => /message box to be empty/.test(await w.locator('.change p').textContent()));
    await wait(600);
    assert.equal(sent().length, 2);
    await w.locator('.tile:has(.term)').click();
    await w.keyboard.press('Control+u');
    await until('then', () => sent().length === 3);
    assert.equal(sent()[2], line('taller'));
    assert.deepEqual(errors, []);
  });
}

test('without its hooks an agent gets the text, and Enter is the user\'s', async (t) => {
  const { w, errors, sent, write, app } = await withAgent(t, 'codex', true);
  await w.locator('.tile:has(iframe)').click();
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('change'));
  await w.locator('.change .box > textarea').waitFor();
  await w.keyboard.type('wider');
  await w.keyboard.press('Escape');
  assert.equal(await w.locator('.change .box:not(.away)').count(), 0);
  await write('!');
  await w.keyboard.press('Enter');
  await until('typed', async () => /Press Enter in Codex/.test(await w.locator('.change p').textContent()));
  await wait(400);
  assert.deepEqual(sent(), []);
  await w.click('.change .ask');
  await w.keyboard.press('Enter');
  await until('sent', () => sent().length === 1);
  assert.match(sent()[0], /: wider!$/);
  // Once the agent has ended, the shell under it gets nothing.
  await w.keyboard.press('Control+d');
  await wait(600);
  await w.click('.change .ask');
  assert.equal(await w.locator('.tile.aimed').count(), 0);
  await w.keyboard.press('Escape');
  // Nor while the agent is only suspended, though it has not ended.
  await w.locator('.tile:has(.term)').click();
  await w.keyboard.type('codex\n');
  await wait(1500);
  await w.click('.change .ask');
  assert.equal(await w.locator('.tile.aimed').count(), 1, 'it is back');
  await w.keyboard.press('Escape');
  await w.locator('.tile:has(.term)').click();
  await w.keyboard.press('Control+z');
  await wait(800);
  await w.click('.change .ask');
  assert.equal(await w.locator('.tile.aimed').count(), 0, 'its shell is in front');
  assert.deepEqual(errors, []);
});

for (const other of ['codex', 'claude']) {
  test(`with Claude and ${other} side by side, only the one chosen gets it`, async (t) => {
    const { w, errors, snap, sent, write, hook, dir, bin } = await withAgent(t, 'claude');
    await hook('SessionStart', { source: 'startup' });
    fs.rmSync(path.join(dir, 'env.txt'));
    await w.click('#new-shell');
    await until('a second terminal', async () => await w.locator('.tile:has(.term)').count() === 2);
    const second = await tileSocket(w, dir);
    await w.keyboard.type(`node ${bin}/box.js second.txt\n`);
    const got = () => { try { return fs.readFileSync(path.join(dir, 'second.txt'), 'utf8').trim().split('\n').filter((l) => !/^(hi)*$/.test(l)); } catch { return []; } };
    await until('second box', async () => { await w.keyboard.type('hi\n'); await wait(400); return fs.existsSync(path.join(dir, 'second.txt')); });
    await second.hook('SessionStart', { source: 'startup', session_id: 's2' }, other);
    await wait(200);

    // The one that made the app comes first, though the other was used last.
    const names = other === 'codex' ? ['Claude, in its tile', 'Codex, in its tile'] : ['Claude 1, in its tile', 'Claude 2, in its tile'];
    await write('one');
    assert.deepEqual(await w.locator('.change .to button:not(.go)').evaluateAll((all) => all.map((b) => b.title)), names);
    const aimed = () => w.locator('.tile:has(.term)').evaluateAll((all) => all.map((x) => x.classList.contains('aimed')));
    assert.deepEqual(await aimed(), [true, false]);
    await w.locator(`.change .to button[title="${names[1]}"]`).click();
    assert.deepEqual(await aimed(), [false, true]);
    await wait(300); await snap(`change-two-${other}`);
    await w.keyboard.press('Enter');
    await until('second got it', () => got().length === 1);
    assert.deepEqual(sent(), []);
    await second.hook('UserPromptSubmit', { prompt: 'x', session_id: 's2' }, other);
    await until('at work', () => w.locator('.change .face.working').count());

    // While that one works, the other is free and gets the next at once.
    await write('two');
    await w.keyboard.press('Enter');
    await until('first got it', () => sent().length === 1);
    assert.match(sent()[0], /: two$/);
    assert.equal(got().length, 1);
    assert.deepEqual(errors, []);
  });
}
