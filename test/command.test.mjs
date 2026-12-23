// The ion command, with a pretend Ion.app so that nothing is opened.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import terminals from '../src/main/terminals.js';

const root = path.join(import.meta.dirname, '..');
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ioncmd-')));
const bundle = path.join(base, 'My Apps/Ion.app');
const app = path.join(bundle, 'Contents/Resources/app');
for (const d of [path.join(bundle, 'Contents/MacOS'), path.join(app, 'src/shell'), path.join(base, 'bin'), path.join(base, 'a "folder" $HOME')]) fs.mkdirSync(d, { recursive: true });
fs.copyFileSync(path.join(root, 'package.json'), path.join(app, 'package.json'));
fs.copyFileSync(path.join(root, 'src/shell/ion'), path.join(app, 'src/shell/ion'));
fs.writeFileSync(path.join(base, 'bin/open'), '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
fs.symlinkSync(path.join(app, 'src/shell/ion'), path.join(base, 'bin/real'));
fs.symlinkSync('real', path.join(base, 'bin/ion'));
const ion = (...args) => {
  const { status, stdout, stderr } = spawnSync(path.join(base, 'bin/ion'), args, { cwd: base, encoding: 'utf8', env: { ...process.env, PATH: `${base}/bin:${process.env.PATH}` } });
  return { status, out: stdout.trimEnd().split('\n'), stderr };
};

test('a folder is opened by its full path, whatever is in its name', () => {
  assert.deepEqual(ion('a "folder" $HOME').out, ['-n', '-a', bundle, '--args', `--folder=${base}/a "folder" $HOME`]);
  assert.equal(ion('.').out.at(-1), `--folder=${base}`);
  assert.deepEqual(ion().out, ['-n', '-a', bundle, '--args']);
});

test('what it cannot do it says, and opens nothing', () => {
  const none = ion('nowhere');
  assert.deepEqual([none.status, none.out, none.stderr], [1, [''], 'ion: there is no folder nowhere\n']);
  assert.equal(ion('package.json').status, 1);
  assert.equal(ion('--folder=/').status, 2);
  assert.equal(ion('a', 'b').status, 2);
  assert.match(ion('--help').out.join(), /ion <folder>/);
  assert.equal(ion('--version').out[0], JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
});

test('Ion takes only a folder that is there', () => {
  assert.equal(terminals.folderIn(['Ion', '--other', `--folder=${base}`]), base);
  for (const argv of [['Ion', base], ['Ion', '--folder=.'], ['Ion', '--folder='], ['Ion', '--folder=/nowhere/at/all'], []]) assert.equal(terminals.folderIn(argv), null);
});
