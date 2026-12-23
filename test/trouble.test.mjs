import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const { why } = createRequire(import.meta.url)('../src/main/trouble.js');

test('a command that gives nothing is explained in words', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iontrouble-'));
  const of = (command, cwd = dir, timeout = 5000) => new Promise((done) => { execFile(command[0], command.slice(1), { cwd, timeout }, (e, out, err) => done(why(e, out, err, command, cwd))); });
  const env = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = path.dirname(dir);
  assert.equal(await of(['git', 'grep', '--untracked', '-Ic', '']), 'This folder is not kept in git');
  if (env === undefined) delete process.env.GIT_CEILING_DIRECTORIES; else process.env.GIT_CEILING_DIRECTORIES = env;
  assert.equal(await of(['/nowhere/rg', 'x']), 'rg is not installed');
  assert.equal(await of(['ls'], path.join(dir, 'gone')), 'This folder is gone');
  assert.equal(await of(['cat', 'nothing.txt']), 'Something it needs is not in this folder');
  assert.equal(await of(['sleep', '5'], dir, 100), 'sleep took too long');
  assert.equal(await of(['/bin/sh', '-c', 'exit 1']), 'sh found nothing here');
  assert.equal(await of(['/bin/sh', '-c', 'echo odd >&2; exit 3']), 'sh did not work here');
});
