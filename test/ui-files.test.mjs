import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import files from '../src/main/ui-files.js';

test('the window is given only its own files', () => {
  for (const name of ['/', '/style.css', '/main.mjs', '/tiles/terminal.mjs', '/panels/map.mjs', '/welcome/tour.mjs', '/vendor/xterm.mjs', '/vendor/400.woff2']) {
    assert.ok(fs.existsSync(files.uiFile(name) ?? ''), name);
  }
  for (const name of ['/../main/main.js', '/%2e%2e/main/main.js', '/tiles/../../main/main.js', '/tiles/%2e%2e/main.mjs', '/tiles%2fterminal.mjs', '/other/x.mjs', '/tiles/x/y.mjs', '/tiles/', '/tiles', '/vendor/other.mjs', '/vendor/constructor', '/none.mjs']) {
    assert.equal(files.uiFile(name), null, name);
  }
});
