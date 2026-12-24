// Ion's own updates, with a pretend updater.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import updates from '../src/main/updates.js';

const { Updates, plainly, stuck, withoutAppImage } = updates;
function make({ found, ...more } = {}) {
  const updater = Object.assign(new EventEmitter(), { looked: 0, installs: 0, async checkForUpdates() { this.looked += 1; await found?.(this); }, quitAndInstall() { this.installs += 1; } });
  const placed = new EventEmitter();
  const seen = [];
  const logged = [];
  const it = new Updates({ updater, placed, version: '1.0.0', onChange: (s) => seen.push({ ...s }), log: (...l) => logged.push(l), ...more });
  return { it, updater, placed, seen, logged };
}

test('a newer version is fetched by itself, says how far it is, and is ready only once it has been checked', async () => {
  const { it, updater, placed, seen } = make({ found: (u) => u.emit('update-available', { version: '1.1.0' }) });
  await it.check();
  for (const percent of [0.4, 41.2, 41.9, 100]) updater.emit('download-progress', { percent });
  assert.deepEqual(seen.map((s) => [s.phase, s.percent]), [['checking', 0], ['downloading', 0], ['downloading', 41], ['downloading', 99]]);
  updater.emit('update-downloaded', {});
  assert.equal(it.state.phase, 'downloading', 'the system has not looked at it yet');
  placed.emit('update-downloaded', {});
  assert.deepEqual([it.state.phase, it.state.next, it.state.percent], ['ready', '1.1.0', 100]);
  await it.check(true);
  assert.equal(updater.looked, 1, 'what is ready is not looked for again');
  updater.emit('error', new Error('late'));
  assert.equal(it.state.phase, 'ready');
});

test('nothing newer, and not asking again at once', async () => {
  const { it, updater } = make({ found: (u) => u.emit('update-not-available', {}) });
  await it.check();
  await it.check();
  assert.deepEqual([it.state.phase, updater.looked], ['current', 1]);
  await it.check(true);
  assert.equal(updater.looked, 2);
});

test('a failure is said in plain words, and the next look can still work', async () => {
  let bad = new Error('net::ERR_INTERNET_DISCONNECTED');
  const { it, updater, logged } = make({ found: () => { if (bad) throw bad; } });
  await it.check();
  assert.deepEqual([it.state.phase, it.state.failed], ['failed', 'Could not reach GitHub']);
  bad = null;
  await it.check(true);
  assert.equal(it.state.failed, null);
  updater.emit('error', new Error('Code signature at URL did not pass validation'));
  assert.match(it.state.failed, /not what it should be/);
  updater.logger.error('x\n    at y');
  updater.logger.warn('y');
  updater.logger.info('z');
  updater.logger.debug('z');
  assert.deepEqual(logged, [['warn', 'update: x'], ['warn', 'update: y']]);
  assert.match(plainly('ENOSPC'), /space/);
  assert.match(plainly(new Error('No published versions on GitHub')), /no release yet/);
  assert.match(plainly(new Error('EACCES: permission denied')), /may not change/);
  assert.match(plainly(new Error('?')), /Show Log/);
});

test('putting it in place says whether that worked', () => {
  const { it, updater } = make();
  assert.equal(it.install(), true);
  updater.quitAndInstall = () => updater.emit('error', new Error('no password'));
  assert.equal(it.install(), false);
  updater.quitAndInstall = () => { throw new Error('no file'); };
  assert.equal(it.install(), false);
});

test('it looks by itself, but never where it cannot replace itself', async () => {
  const { it, updater } = make();
  it.start();
  clearInterval(it.timer);
  assert.equal(updater.looked, 1);
  const still = make({ why: 'source' });
  still.it.start();
  assert.equal((await still.it.check(true)).why, 'source');
  assert.equal(still.updater.looked, 0);
});

test('where a copy cannot replace itself', () => {
  const at = (more) => stuck({ packaged: true, platform: 'darwin', exec: '/Applications/Ion.app/Contents/MacOS/Ion', env: {}, kind: false, ...more });
  assert.equal(at(), null);
  assert.equal(at({ packaged: false }), 'source');
  assert.equal(at({ exec: '/Volumes/Ion 1.0.0/Ion.app/Contents/MacOS/Ion' }), 'place');
  assert.equal(at({ exec: '/private/var/folders/x/T/AppTranslocation/1/d/Ion.app/Contents/MacOS/Ion' }), 'place');
  assert.equal(at({ platform: 'linux' }), 'source');
  assert.equal(at({ platform: 'linux', kind: true }), null);
  assert.equal(at({ platform: 'linux', env: { APPIMAGE: '/home/me/Ion.AppImage' } }), null);
});

test('shells do not get what an AppImage adds for itself', () => {
  const d = '/tmp/.mount_Ion';
  assert.deepEqual(withoutAppImage({ APPDIR: d, APPIMAGE: '/i', PATH: `${d}:${d}/usr/sbin:/usr/bin:/bin`, LD_LIBRARY_PATH: `${d}/usr/lib`, XDG_DATA_DIRS: `${d}/usr/share/::/usr/share` }),
    { APPDIR: d, APPIMAGE: '/i', PATH: '/usr/bin:/bin', XDG_DATA_DIRS: '/usr/share' });
  assert.deepEqual(withoutAppImage({ PATH: '/bin' }), { PATH: '/bin' });
});
