import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as fc from 'fast-check';
import projects from '../src/main/projects.js';

const { openNamed, wrongName } = projects;
const fresh = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ionnamed-')));

test('a project by name is a folder with git, and one that is there is opened as it is', async () => {
  const home = path.join(fresh(), 'ion/projects');
  const { dir, git } = await openNamed(' tide clock ', process.env, home);
  assert.deepEqual([dir, git], [path.join(home, 'tide clock'), true]);
  assert.ok(fs.existsSync(path.join(dir, '.git/HEAD')));

  const own = path.join(home, 'own');
  fs.mkdirSync(own);
  fs.writeFileSync(path.join(own, 'a.txt'), 'mine');
  await openNamed('own', process.env, home);
  assert.deepEqual(fs.readdirSync(own), ['a.txt'], 'nothing is added to what the user has');
  fs.writeFileSync(path.join(home, 'file'), '');
  await assert.rejects(openNamed('file', process.env, home), /a file with that name/);
});

test('without git the project is still made, and it is said; git from around Ion is not mixed in', async () => {
  const home = fresh();
  assert.equal((await openNamed('a', { PATH: '/nowhere' }, home)).git, false);
  assert.equal((await openNamed('a', { ...process.env, GIT_DIR: path.join(home, 'other') }, home)).git, true, 'and is tried again');
  assert.equal(fs.existsSync(path.join(home, 'other')), false);
});

test('no name leads out of the home for projects', () => {
  for (const bad of ['', ' ', '..', '.x', '-x', 'a/b', 'a\\b', 'a:b', 'a\nb', 'x'.repeat(101), null, {}]) assert.ok(wrongName(bad), String(bad));
  fc.assert(fc.property(fc.oneof(fc.string(), fc.string({ unit: fc.constantFrom('.', '/', ' ', 'a', '\\', '-') })), (name) => {
    if (!wrongName(name)) assert.equal(path.dirname(path.join('/home/projects', name.trim())), '/home/projects');
  }));
});
