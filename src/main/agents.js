// The coding agents Ion can start: which are installed, how they are doing, and how to install or update them.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { log: note } = require('./log.js');

/** People can keep Claude Code on its slower "stable" channel; then that is the version to compare with. */
function claudeChannel() {
  try { return JSON.parse(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'), 'utf8')).autoUpdatesChannel; } catch { return null; }
}

// Everything Ion needs to know about each agent. docs/agents.md explains the fields and what else an agent needs,
// and test/agents.test.mjs fails for one that is incomplete.
const AGENTS = {
  claude: {
    name: 'Claude Code', short: 'Claude', account: 'Claude',
    install: 'curl -fsSL https://claude.ai/install.sh | bash', signin: 'claude auth login', login: ['auth', 'status'], update: ['update'],
    feed: 'https://registry.npmjs.org/-/package/@anthropic-ai/claude-code/dist-tags', channel: claudeChannel,
    resume: (session) => `claude --resume ${session}`,
  },
  codex: {
    name: 'Codex', short: 'Codex', account: 'ChatGPT',
    install: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh', signin: 'codex login', login: ['login', 'status'], update: ['update'],
    feed: 'https://registry.npmjs.org/@openai/codex/latest',
    resume: (session) => `codex resume ${session}`,
    ask: '@Ion', // how it is asked for an app, where that is not /ion
    // Its @ list shows only installed plugins, so Ion's is installed with Codex's own commands, when the user asks for it.
    plugin: { id: 'ion@ion', version: '1.1.0', files: 'codex', list: ['plugin', 'list', '--json'], add: [['plugin', 'marketplace', 'add', '{files}'], ['plugin', 'add', 'ion@ion']] },
    slash: 'space', // it refuses commands it does not know, so Ion sends /ion with a space before it
    interrupts: true, // it reports being interrupted; for the others Ion has to work it out
    note: 'Codex asks once to trust Ion’s hooks. They tell Ion when it needs you.',
  },
};
/** The part the window needs. */
const face = ([id, a]) => ({ id, name: a.name, short: a.short ?? a.name, account: a.account ?? a.name, slash: a.slash, note: a.note, ask: a.ask ?? '/ion' });
// Tests point this at pretend agents, so nothing real is ever installed or updated by them.
if (process.env.ION_AGENTS) {
  for (const [id, a] of Object.entries(JSON.parse(fs.readFileSync(process.env.ION_AGENTS, 'utf8')))) {
    const { short, account, resume, slash, interrupts, note, ask } = AGENTS[id] ?? {}; // what an agent is stays; what would run is replaced
    AGENTS[id] = { short, account, resume, slash, interrupts, note, ask, ...a };
  }
}

// Installers use these before a new shell has picked them up.
const USUAL = ['.local/bin', '.claude/local'].map((d) => path.join(os.homedir(), d));
const FRESH = 10 * 60_000;

/** Whether version a is newer than version b. */
function newer(a, b) {
  const [x, y] = [a, b].map((v) => (v || '').split('.').map(Number));
  for (let i = 0; i < 3; i += 1) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

class Agents {
  constructor(shell, onChange = () => {}, dataDir = os.tmpdir()) {
    Object.assign(this, { shell, onChange, dataDir, about: {} }); // about: id -> what was last found out
    this.refresh();
  }

  /** Apps opened from the desktop get a bare PATH, so ask the user's shell for the real one. */
  refresh() {
    this.env = new Promise((resolve) => {
      const child = execFile(this.shell, ['-ilc', 'printf "<ion>%s</ion>" "$PATH"'], { timeout: 6000 }, (_err, out) => {
        const found = /<ion>(.*)<\/ion>/s.exec(out || '')?.[1];
        resolve({ ...process.env, PATH: found || process.env.PATH });
      });
      child.stdin?.end();
    });
    return this.env;
  }

  /** Every folder an agent may be in, including where an installer has only just put it. */
  async dirs() {
    const { PATH } = await this.env;
    return process.env.ION_AGENTS ? [path.dirname(process.env.ION_AGENTS)] : [...PATH.split(path.delimiter), ...USUAL];
  }

  async find(id) {
    return (await this.dirs()).map((d) => path.join(d, id)).find((f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } });
  }

  async list() {
    return Promise.all(Object.entries(AGENTS).map(async ([id, a]) => ({ id, name: a.name, install: a.install, signin: a.signin, adds: a.plugin && [id, ...a.plugin.add.at(-1)].join(' '), installed: !!(await this.find(id)) })));
  }

  async ask(file, args) {
    const env = await this.env;
    return new Promise((resolve) => { execFile(file, args, { env, timeout: 15_000 }, (_err, out, err) => resolve(`${out}${err}`)).stdin?.end(); });
  }

  async version(file) { return /\d+\.\d+\.\d+/.exec(await this.ask(file, ['--version']))?.[0] ?? null; }

  /** Whether Ion is in the agent's own list: null if it has none, or it could not be read. */
  async listed(file, plugin) {
    if (!plugin) return null;
    try {
      const said = await this.ask(file, plugin.list) || await this.ask(file, plugin.list); // Codex sometimes stalls, once
      const all = JSON.parse(said.slice(said.indexOf('{'), said.lastIndexOf('}') + 1)).installed;
      return all.some((p) => p.pluginId === plugin.id && p.enabled && p.version === plugin.version);
    } catch { return null; }
  }

  /** The commands that put Ion in the agent's own list. Its files are kept in Ion's data folder, as the app itself may be moved. */
  steps(id) {
    const { plugin } = AGENTS[id];
    const files = path.join(this.dataDir, `${id}-plugin`);
    fs.rmSync(files, { recursive: true, force: true });
    fs.cpSync(path.join(__dirname, '../agent', plugin.files), files, { recursive: true });
    return plugin.add.map((args) => args.map((x) => (x === '{files}' ? files : x)));
  }

  /** The same for a shell, to follow an install in the user's sight: each command is printed before it runs. */
  adding(id) {
    if (!Object.hasOwn(AGENTS, id) || !AGENTS[id].plugin) return '';
    const quote = (s) => (/^[\w@./:=-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);
    return this.steps(id).map((args) => [id, ...args].map(quote).join(' ')).map((c) => `printf '\\n$ %s\\n' ${quote(c)}\n${c} || exit`).join('\n');
  }

  /** Puts Ion in the agent's own list, for one that was here already. */
  async add(id) {
    const plugin = Object.hasOwn(AGENTS, id) && AGENTS[id].plugin;
    const it = this.about[id] ??= {};
    if (!plugin || it.adding) return;
    Object.assign(it, { adding: true, notAdded: null });
    this.report();
    try {
      const file = await this.find(id);
      let said = '';
      for (const args of this.steps(id)) said = await this.ask(file, args);
      it.listed = await this.listed(file, plugin);
      if (!it.listed) note('warn', `Adding Ion to ${id} failed`);
      if (!it.listed) it.notAdded = (said.trim().split('\n').at(-1) || 'It gave no reason').slice(0, 200);
    } catch (e) { it.notAdded = e.message; note('warn', `Adding Ion to ${id} failed: ${e.code ?? e.name}`); } finally {
      it.adding = false;
      this.report();
    }
  }

  /** Looks at every agent. Nothing is changed, and the request for the newest version says nothing about the user. */
  async check() {
    await Promise.all(Object.entries(AGENTS).map(async ([id, a]) => {
      const it = this.about[id] ??= {};
      const file = await this.find(id);
      it.installed = !!file;
      if (!file || it.updating) return;
      const [version, login, listed] = await Promise.all([
        this.version(file),
        a.login ? this.ask(file, a.login) : '',
        this.listed(file, a.plugin),
        a.feed && Date.now() - (it.asked ?? 0) > FRESH ? this.newest(id, a.feed, it) : null,
      ]);
      if (it.updating) return; // it began meanwhile, and will report for itself
      it.version = version;
      if (!it.adding) it.listed = listed;
      it.signedOut = /not logged in|"loggedIn":\s*false/i.test(login);
    }));
    return this.report();
  }

  async newest(id, feed, it) {
    try {
      const res = await fetch(feed, { signal: AbortSignal.timeout(8000) });
      const said = await res.json();
      const found = said[AGENTS[id].channel?.() || 'latest'] ?? said.latest ?? said.version;
      if (!/^\d+\.\d+\.\d+$/.test(found)) return;
      Object.assign(it, { latest: found, asked: Date.now() });
    } catch { /* offline: what was known before still stands */ }
  }

  /** Runs the agent's own updater. It carries on if Ion is closed, as half an update could leave no agent at all. */
  async update(id) {
    if (!Object.hasOwn(AGENTS, id)) throw new Error('unknown agent');
    const it = this.about[id] ??= {};
    if (it.updating) return;
    Object.assign(it, { updating: true, failed: null });
    this.report();
    const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ion-update-')), 'log');
    try {
      const file = await this.find(id);
      const env = { ...await this.env, CODEX_NON_INTERACTIVE: '1' };
      const out = fs.openSync(log, 'w');
      const code = await new Promise((resolve) => {
        const child = spawn(file, AGENTS[id].update, { env, cwd: os.homedir(), detached: true, stdio: ['ignore', out, out] });
        child.on('error', () => resolve(-1)).on('exit', resolve);
        child.unref();
      });
      fs.closeSync(out);
      it.version = await this.version(await this.find(id) ?? file);
      if (code !== 0 || !it.version) {
        const said = fs.readFileSync(log, 'utf8').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean);
        note('warn', `Updating ${id} failed (${code})`);
        it.failed = (said.at(-1) ?? 'The update did not finish').slice(0, 200);
      } else it.passed = it.latest; // if it is still behind, its own updater has nothing newer yet, so stop offering
    } catch (e) { it.failed = e.message; note('warn', `Updating ${id} failed: ${e.code ?? e.name}`); } finally {
      it.updating = false;
      fs.rmSync(path.dirname(log), { recursive: true, force: true });
      this.report();
    }
  }

  report() {
    const all = Object.entries(AGENTS).map(([id, a]) => {
      const { installed, version, latest, updating, failed, signedOut, passed, listed, adding, notAdded } = this.about[id] ?? {};
      return { id, name: a.name, installed, version, latest, updating, failed, signedOut, adding, notAdded, canAdd: !!installed && listed === false, behind: !!version && !!a.update && newer(latest, version) && passed !== latest };
    });
    this.onChange(all);
    return all;
  }
}

module.exports = { Agents, AGENTS, face, newer };
