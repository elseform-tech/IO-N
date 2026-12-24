import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, tileSocket, until, wait } from './helper.mjs';

// Behaves like Codex's message box: it refuses commands it does not know, unless a space comes first.
const BOX = `const fs = require('fs'); let text = '', at = 0;
const draw = () => process.stdout.write('\\r\\x1b[K\\u203a ' + text + '\\r\\x1b[' + (at + 2) + 'C');
process.stdin.setRawMode(true); process.stdin.on('data', (d) => { for (const c of d.toString()) {
  if (c === '\\x04') process.exit();
  if (c === '\\x01') at = 0;
  else if (c === '\\r') { fs.appendFileSync('sent.txt', (text.startsWith('/') ? 'refused ' : 'sent ') + text.trim() + '\\n'); text = ''; at = 0; }
  else { text = text.slice(0, at) + c + text.slice(at); at++; } } draw(); }); draw();`;

for (const agent of ['claude', 'codex']) {
  test(`${agent}: the inbox and notifications`, async (t) => {
    const [one, two] = ['harbour', 'lantern'].map(folder);
    const { app, w, errors, snap, front } = await launch({ env: { ION_DIR: one } });
    t.after(() => app.close());
    const { hook: post } = await tileSocket(w, one);
    const hook = (name, more) => post(name, more, agent);
    const notices = () => app.evaluate(() => globalThis.notices.map((n) => [n.title, n.body]));
    const name = agent === 'claude' ? 'Claude' : 'Codex';

    await w.click('#brand');
    await until('empty', async () => /Nothing is waiting/.test(await w.locator('#inbox').innerText()));
    await w.keyboard.press('Escape');

    await hook('SessionStart', { source: 'startup' });
    await hook('UserPromptSubmit', { prompt: 'mend the pier' });
    await app.evaluate(({ BrowserWindow }, dir) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir }), two);
    await until('away', async () => await w.locator('#where').textContent() === 'lantern');
    await hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm -r pier' } });
    await until('counted', async () => await w.locator('#brand.urgent .count').textContent() === '1');
    assert.deepEqual(await notices(), [], 'none while Ion is in front');
    await hook('PostToolUse');
    await until('nothing left', async () => !(await w.locator('#brand.waiting-for-you').count()));

    // With Ion behind other windows it calls, and pressing the call goes there.
    await front(false);
    await hook('Stop', { last_assistant_message: 'The pier is **mended**.\nDetails follow.' });
    await until('called', async () => (await notices()).length === 1);
    assert.deepEqual(await notices(), [[`${name} has finished in harbour`, 'The pier is mended.']]);
    await front(true);
    await w.click('#brand');
    assert.match(await w.locator('.letter.done').innerText(), /harbour[\s\S]*The pier is mended\./);
    await wait(300); await snap(`inbox-${agent}`);
    await w.click('.bell');
    assert.match(await w.locator('.bell').innerText(), /off/);
    await w.keyboard.press('Escape');
    await app.evaluate(() => { globalThis.notices[0].emit('click'); });
    await until('taken there', async () => await w.locator('#where').textContent() === 'harbour');
    await until('read', async () => !(await w.locator('#brand.waiting-for-you').count()));

    await front(false);
    await hook('UserPromptSubmit', { prompt: 'and the light' });
    await hook('PermissionRequest', { tool_name: 'Bash' });
    await wait(300);
    assert.equal((await notices()).length, 1, 'the bell is off');
    assert.deepEqual(errors, []);
  });
}

test('/ion reaches an agent that refuses commands it does not know', async (t) => {
  const dir = folder('box');
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  fs.writeFileSync(path.join(bin, 'box.js'), BOX);
  fs.writeFileSync(path.join(bin, 'codex'), `#!/bin/sh\nexec node ${bin}/box.js\n`, { mode: 0o755 });
  const { app, w, errors } = await launch({ env: { ION_DIR: dir } });
  t.after(() => app.close());
  await tileSocket(w, dir);
  await w.keyboard.type(`export PATH=${bin}:$PATH; codex\n`);
  await until('box', async () => { await w.keyboard.type('hi\n'); await wait(400); return fs.existsSync(path.join(dir, 'sent.txt')); });
  const sent = () => fs.readFileSync(path.join(dir, 'sent.txt'), 'utf8').trim().split('\n').filter((l) => !/\bhi$/.test(l));
  for (const [i, line] of ['/ion a tide clock', '/model', '/ionic', 'see /ion here', '/ion'].entries()) {
    await w.keyboard.type(line, { delay: 5 });
    await wait(150);
    await w.keyboard.press('Enter');
    await until(line, () => sent().length === i + 1);
    await wait(150);
  }
  // Typing on without a pause must not get into the message before it.
  await w.keyboard.type('/ion a lamp');
  await wait(150);
  await w.keyboard.press('Enter');
  await w.keyboard.type('next');
  await wait(400);
  await w.keyboard.press('Enter');
  await until('both', () => sent().length === 7);
  assert.deepEqual(sent().splice(5), ['sent /ion a lamp', 'sent next']);
  assert.deepEqual(sent().slice(0, 5), ['sent /ion a tide clock', 'refused /model', 'refused /ionic', 'sent see /ion here', 'sent /ion']);
  assert.equal(await w.locator('.ion-hint').count(), 0, 'nothing of Ion is drawn over the agent');
  assert.deepEqual(errors, []);
});

test('one inbox for every project and both agents', async (t) => {
  const [one, two, three] = ['harbour', 'lantern', 'orchard'].map(folder);
  const { app, w, errors, snap } = await launch({ env: { ION_DIR: one } });
  t.after(() => app.close());
  const go = async (dir) => {
    await app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), dir);
    await until(dir, async () => await w.locator('#where').textContent() === path.basename(dir));
  };
  const a = await tileSocket(w, one);
  await go(two);
  const b = await tileSocket(w, two);
  await go(three);
  await a.hook('UserPromptSubmit', { prompt: 'mend the pier' }, 'claude');
  await b.hook('UserPromptSubmit', { prompt: 'trim the wick' }, 'codex');
  await a.hook('Stop', { last_assistant_message: 'The pier is mended.' }, 'claude');
  await b.hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'rm wick' } }, 'codex');
  await until('two', async () => await w.locator('#brand.urgent .count').textContent() === '2');
  await w.click('#brand');
  const letters = await w.locator('.letter').allInnerTexts();
  assert.equal(letters.length, 2);
  assert.match(letters[0], /lantern[\s\S]*Wants to run rm wick/, 'questions come first');
  assert.match(letters[1], /harbour[\s\S]*The pier is mended/);
  await wait(300); await snap('inbox-projects');
  // Reading one leaves you where you are, and it is then off the list.
  await w.locator('.letter').nth(1).click();
  await w.locator('.peek').waitFor();
  await w.keyboard.press('Escape');
  await until('one left', async () => await w.locator('#brand .count').textContent() === '1');
  assert.equal(await w.locator('#inbox[open]').count(), 1, 'Escape goes back to the list first');
  assert.equal(await w.locator('#where').textContent(), 'orchard');
  // A question stays until it is answered.
  await w.locator('.letter').click();
  await w.click('.there');
  await until('lantern', async () => await w.locator('#where').textContent() === 'lantern');
  assert.equal(await w.locator('#inbox[open]').count(), 0);
  assert.equal(await w.locator('#brand .count').textContent(), '1');
  await b.hook('PostToolUse', {}, 'codex');
  await until('none', async () => await w.locator('#brand .count').textContent() === '');
  assert.deepEqual(errors, []);
});

test('agents are answered from the inbox, one after another, without leaving the project', async (t) => {
  const dirs = ['harbour', 'lantern', 'orchard'].map(folder);
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
  fs.writeFileSync(path.join(bin, 'box.js'), BOX);
  fs.writeFileSync(path.join(bin, 'odd'), 'rm 文件夹文件夹文件夹 && rm TAIL\nrm a\u202eb\n');
  const { app, w, errors, snap } = await launch({ env: { ION_DIR: dirs[0] } });
  t.after(() => app.close());
  const sent = (dir) => { try { return fs.readFileSync(path.join(dir, 'sent.txt'), 'utf8').trim().split('\n').filter((l) => !/\bhi$/.test(l)); } catch { return []; } };
  const hooks = [];
  for (const dir of dirs) {
    if (dir !== dirs[0]) await app.evaluate(({ BrowserWindow }, d) => BrowserWindow.getAllWindows()[0].webContents.send('project', { dir: d }), dir);
    await until(dir, async () => await w.locator('#where').textContent() === path.basename(dir));
    hooks.push((await tileSocket(w, dir)).hook);
    if (dir === dirs[2]) break;
    await w.keyboard.type(`clear; echo "May I mend ${path.basename(dir)}?"; cat ${bin}/odd; node ${bin}/box.js\n`);
    await until('box', async () => { await w.keyboard.type('hi\n'); await wait(400); return fs.existsSync(path.join(dir, 'sent.txt')); });
  }
  for (const hook of hooks.slice(0, 2)) {
    await hook('UserPromptSubmit', { prompt: 'mend' });
    await hook('PermissionRequest', { tool_name: 'Bash', tool_input: { command: 'mend' } });
  }
  await until('two', async () => await w.locator('#brand .count').textContent() === '2');
  await w.click('#brand');
  await w.keyboard.press('Enter');
  await w.keyboard.press('Enter'); // pressed twice: the second must not answer
  await until('its own screen', async () => /May I mend harbour\?/.test(await w.locator('.peek').innerText()));
  await wait(500); await snap('answering');
  assert.deepEqual(sent(dirs[0]), []);
  assert.match(await w.locator('.peek').innerText(), /rm 文件夹文件夹文件夹 && rm TAIL/, 'wide characters do not cost the end of a line');
  assert.match(await w.locator('.peek').innerText(), /rm a\ufffd/, 'a character that would reorder the line is shown');
  await w.keyboard.type('yes', { delay: 20 });
  await until('shown as it is typed', async () => /yes/.test(await w.locator('.peek').innerText()));
  await w.keyboard.press('Shift+Enter');
  await w.keyboard.type('sir', { delay: 20 });
  await w.keyboard.press('Enter');
  await until('answered', () => sent(dirs[0]).length === 1);
  assert.deepEqual(sent(dirs[0]), ['sent yes\x1b[13;2usir'], 'Enter with Shift is told apart, as in the tile');
  await hooks[0]('PostToolUse');
  await until('back at the list', async () => !(await w.locator('.peek').count()) && await w.locator('.letter').count() === 1);
  // Typing on, Enter included, neither opens nor answers the next one.
  await w.keyboard.type('no');
  await w.keyboard.press('Enter');
  await w.keyboard.type('yes', { delay: 100 });
  await w.keyboard.press('Enter');
  await wait(200);
  assert.equal(await w.locator('.peek').count(), 0);
  assert.deepEqual(sent(dirs[1]), []);
  await wait(800);
  await w.keyboard.press('Enter');
  for (let i = 0; i < 6; i += 1) { await w.keyboard.press('x'); await wait(100); }
  await w.keyboard.press('Enter');
  await wait(200);
  assert.deepEqual(sent(dirs[1]), [], 'nor does a burst that began before it could be read');
  await until('the next', async () => /May I mend lantern\?/.test(await w.locator('.peek').innerText()));
  await wait(400);
  await w.keyboard.type('no', { delay: 20 });
  await w.keyboard.press('Enter');
  await until('answered too', () => sent(dirs[1]).length === 1);
  await hooks[1]('PostToolUse');
  await until('empty', async () => /Nothing is waiting/.test(await w.locator('#inbox').innerText()));
  assert.equal(await w.locator('#where').textContent(), 'orchard');
  assert.deepEqual(sent(dirs[0]), ['sent yes\x1b[13;2usir']);
  assert.deepEqual(errors, []);
});
