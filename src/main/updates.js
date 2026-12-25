// Keeping Ion itself up to date: looks for a newer version, fetches it in the background, and puts it in place only when
// the user presses Relaunch, never by itself. Stable versions follow stable ones and nightly ones nightly.
const EVERY = 6 * 3600_000;
const FRESH = 10 * 60_000;
// electron-updater makes a random id for each copy and sends it whenever it looks. This is sent in its place.
const NOBODY = { 'x-user-staging-id': '00000000-0000-0000-0000-000000000000' };

/** Why this copy cannot replace itself, or null. */
function stuck({ packaged, platform, exec, env, kind }) {
  if (!packaged) return 'source';
  // macOS runs an app that was opened where it was downloaded from a copy that cannot be changed.
  if (platform === 'darwin') return /\/AppTranslocation\/|^\/Volumes\//.test(exec) ? 'place' : null;
  return env.APPIMAGE || kind ? null : 'source';
}

/** An error from the network or the updater, in a few plain words. */
function plainly(e) {
  const said = String(e?.message ?? e);
  if (/No published versions/.test(said)) return 'There is no release yet';
  if (/ERR_INTERNET|ERR_NAME_NOT|ERR_NETWORK|ERR_CONNECTION|ERR_TIMED_OUT|ENOTFOUND|ECONN|ETIMEDOUT/.test(said)) return 'Could not reach GitHub';
  if (/ENOSPC/.test(said)) return 'There is no space left for the update';
  if (/EACCES|EPERM|EROFS|read-only/i.test(said)) return 'Ion may not change its own files where it is now';
  if (/signature|sha512|checksum|code object/i.test(said)) return 'The update was not what it should be, so it was not used';
  return 'The update did not work. Help > Show Log says why';
}

class Updates {
  /**
   * updater: electron-updater's. system: on a Mac, the updater of the system, which checks who signed an update and then
   * puts it in place as Ion ends. Once it has one it cannot be stopped, so it is told only after the press. why: from stuck().
   */
  constructor({ updater, system = null, version, why = null, onChange = () => {}, log = () => {} }) {
    Object.assign(this, { updater, system, log, onChange, asked: 0, wanted: false });
    this.state = { version, why, phase: 'idle', next: null, percent: 0, failed: null };
    if (why) return;
    const first = (m) => `update: ${String(m).split('\n')[0].slice(0, 300)}`; // what follows is its own stack
    updater.logger = { info() {}, debug() {}, warn: (m) => log('warn', first(m)), error: (m) => log('warn', first(m)) };
    updater.on('update-available', ({ version: next }) => this.set({ phase: 'downloading', next, percent: 0, failed: null }));
    updater.on('update-not-available', () => this.set({ phase: 'current', next: null, failed: null }));
    updater.on('download-progress', ({ percent }) => {
      const now = Math.min(99, Math.floor(percent)); // all of it is only there once it has been checked
      if (this.state.phase === 'downloading' && now !== this.state.percent) this.set({ percent: now });
    });
    updater.autoInstallOnAppQuit = false;
    updater.requestHeaders = NOBODY;
    updater.on('update-downloaded', () => this.set({ phase: 'ready', percent: 100, failed: null }));
    updater.on('error', (e) => {
      this.broken = true;
      if (this.state.phase !== 'ready') this.set({ phase: 'failed', failed: plainly(e) });
    });
  }

  set(more) { Object.assign(this.state, more); this.onChange(this.state); }

  /** Looks now, unless it has only just looked. What is found is fetched at once. */
  async check(again = false) {
    const { why, phase } = this.state;
    if (why || phase === 'checking' || phase === 'downloading' || phase === 'ready' || phase === 'placing') return this.state;
    if (!again && Date.now() - this.asked < FRESH) return this.state;
    this.asked = Date.now();
    this.set({ phase: 'checking', failed: null });
    // Its answer arrives as events; a failure comes that way too.
    try { await this.updater.checkForUpdates(); } catch (e) { if (this.state.phase === 'checking') this.set({ phase: 'failed', failed: plainly(e) }); }
    return this.state;
  }

  /** From now on, by itself. */
  start() {
    if (this.state.why) return;
    this.check();
    this.timer = setInterval(() => this.check(true), EVERY);
    this.timer.unref?.();
  }

  /** The user pressed Relaunch. quit: ends Ion, which then calls install(). An update the system refuses leaves Ion open. */
  relaunch(quit) {
    if (this.state.phase !== 'ready') return;
    const go = () => { if (this.state.phase === 'placing') { this.wanted = true; quit(); } };
    this.set({ phase: 'placing' });
    if (!this.system) { go(); return; }
    this.system.once('update-downloaded', go);
    this.system.checkForUpdates();
  }

  /** The last thing Ion does before it ends. False if the update could not be put in place. */
  install() {
    this.broken = false;
    try { this.updater.quitAndInstall(); } catch (e) { this.broken = true; this.log('error', `update: ${e.message}`); }
    return !this.broken;
  }
}

/** For an AppImage: what it adds to the environment is for Ion only. The user's shells would find its libraries before their own. */
function withoutAppImage(env) {
  const inside = env.APPDIR;
  if (!inside) return env;
  for (const k of ['PATH', 'LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']) {
    if (env[k] === undefined) continue;
    const left = env[k].split(':').filter((d) => d && d !== inside && !d.startsWith(`${inside}/`));
    if (left.length) env[k] = left.join(':'); else delete env[k];
  }
  return env;
}

module.exports = { Updates, plainly, stuck, withoutAppImage };
