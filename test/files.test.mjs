import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import files from '../src/main/files.js';

const { read, write } = files;
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ionfiles-'));

test('what is written is read back, and no temporary file is left', () => {
  const dir = fresh();
  const file = path.join(dir, 'a.json');
  assert.equal(read(file), null, 'nothing there yet');
  write(file, '{"a":1}');
  write(file, '{"a":2}');
  assert.deepEqual(read(file), { a: 2 });
  assert.deepEqual(fs.readdirSync(dir), ['a.json']);
});

test('a damaged file is kept, and read as nothing', () => {
  const file = path.join(fresh(), 'a.json');
  fs.writeFileSync(file, '{"a":');
  assert.equal(read(file), null);
  assert.equal(fs.existsSync(file), false);
  assert.equal(fs.readFileSync(`${file}.damaged`, 'utf8'), '{"a":');
});

test('a second damaged file replaces the first', () => {
  const file = path.join(fresh(), 'a.json');
  for (const text of ['{1', '{2']) { fs.writeFileSync(file, text); assert.equal(read(file), null); }
  assert.equal(fs.readFileSync(`${file}.damaged`, 'utf8'), '{2');
});

test('a write that fails leaves the old file', () => {
  const dir = fresh();
  const file = path.join(dir, 'a.json');
  write(file, '{"a":1}');
  fs.chmodSync(dir, 0o500);
  try { assert.throws(() => write(file, '{"a":2}')); } finally { fs.chmodSync(dir, 0o700); }
  assert.deepEqual(read(file), { a: 1 });
  assert.deepEqual(fs.readdirSync(dir), ['a.json']);
});

test('a private file stays private', () => {
  const file = path.join(fresh(), 'keys.json');
  const mode = () => fs.statSync(file).mode & 0o777;
  write(file, '{}', { mode: 0o600 });
  assert.equal(mode(), 0o600);
  write(file, '{"a":1}');
  assert.equal(mode(), 0o600);
});
