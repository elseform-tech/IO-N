import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { folder, launch, until, wait } from './helper.mjs';

// Asks whether the terminal tells more keys apart, as agents do, then notes down exactly what it is sent.
const EAR = `const fs = require('fs'); process.stdin.setRawMode(true); fs.writeFileSync('heard.txt', ''); process.stdout.write('\\x1b[?u');
process.stdin.on('data', (d) => { fs.appendFileSync('heard.txt', d); if (d.includes(4)) process.exit(); });`;

// Claude sends what is queued with Ctrl+Enter. Codex does not know that key: there Enter itself sends at once.
for (const [agent, ctrl] of [['claude', '\x1b[13;5u'], ['codex', '\r']]) {
  test(`${agent}: Enter held with Shift or Ctrl arrives as such, and the shell still gets a plain Enter`, async (t) => {
    const dir = folder('keys');
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
    fs.writeFileSync(path.join(bin, 'ear.js'), EAR);
    fs.writeFileSync(path.join(bin, agent), `#!/bin/sh\nexec "${process.execPath}" ${bin}/ear.js\n`, { mode: 0o755 });
    // An empty ZDOTDIR, so that nothing in the user's own shell files can start the real one.
    const { app, w, errors } = await launch({ env: { ION_DIR: dir, ZDOTDIR: fs.mkdtempSync(path.join(os.tmpdir(), 'ionrc-')), SHELL: '/bin/zsh' } });
    t.after(() => app.close());
    const file = path.join(dir, 'heard.txt');
    const heard = () => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };
    await w.keyboard.type(`export PATH=${bin}:$PATH; ${agent}`);
    await w.keyboard.press('Shift+Enter'); // no agent yet
    await until('it was answered, so that it names the right keys', () => heard() === '\x1b[?0u');
    await wait(300);
    for (const key of ['a', 'Shift+Enter', 'b', 'Control+Enter', 'c', 'Enter']) await w.keyboard.press(key);
    await until('all of it came', () => heard().endsWith('c\r'));
    assert.equal(heard(), `\x1b[?0ua\x1b[13;2ub${ctrl}c\r`);

    await w.keyboard.press('Control+d');
    await wait(500);
    await w.keyboard.type('echo back > back.txt');
    await w.keyboard.press('Control+Enter');
    await until('the shell ran it', () => fs.existsSync(path.join(dir, 'back.txt')));
    fs.rmSync(file);
    await w.keyboard.type(`"${process.execPath}" ${bin}/ear.js\n`);
    await until('another program started', () => heard() === '');
    await wait(500);
    assert.equal(heard(), '', 'only agents are told so, as only they get these keys');
    assert.deepEqual(errors, []);
  });
}
