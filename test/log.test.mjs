import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import logs from '../src/main/log.js';

const { about, log, logFile, openLog } = logs;
const fresh = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ionlog-'));
const said = () => fs.readFileSync(logFile(), 'utf8');

test('a line has its time, level and message', () => {
  log('info', 'before there is a log'); // nothing happens
  openLog(fresh());
  log('warn', `two\nlines in ${os.homedir()}/x`);
  assert.match(said(), /^\d{4}-\d\d-\d\dT[\d:.]+Z warn two \| lines in ~\/x\n$/);
});

test('past 1 MB the log starts afresh', () => {
  const dir = fresh();
  openLog(dir);
  fs.writeFileSync(logFile(), 'x'.repeat(1024 * 1024 + 1));
  log('info', 'next');
  assert.match(said(), /^\S+ info next\n$/);
  assert.equal(fs.statSync(path.join(dir, 'ion.old.log')).size, 1024 * 1024 + 1);
});

test('a log that cannot be written stops nothing', () => {
  openLog(path.join(fresh(), 'not', 'there'));
  log('error', 'lost');
});

test('an error is told by where it happened, never by the command that failed', () => {
  assert.match(about(new TypeError('x is not a function')), /^TypeError: x is not a function\n +at /);
  const e = new Error('Command failed: curl -H secret-key\nsecret-answer');
  assert.doesNotMatch(about(e), /secret/);
  assert.match(about(e), /a command failed\n +at /);
  assert.equal(about('text'), 'text');
});
