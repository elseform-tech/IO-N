// Shells, and what the agent is doing inside each of them.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pty = require('node-pty');
const { AGENTS } = require('./agents.js');
const { log } = require('./log.js');

const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return 0; } };
function readFrom(file, start) {
  const length = sizeOf(file) - start;
  if (length <= 0) return '';
  const part = Buffer.alloc(Math.min(length, 1 << 20));
  const f = fs.openSync(file, 'r');
  try { fs.readSync(f, part, 0, part.length, start + length - part.length); } finally { fs.closeSync(f); }
  return part.toString('utf8');
}
const shellDir = path.join(__dirname, '../shell');

// Ion may be opened from inside an agent, which marks everything it starts as part of its own session. With those marks
// Claude in a tile would, for one, keep no history of prompts. What people set themselves, such as CLAUDE_CONFIG_DIR, stays.
const OUTER = [
  'CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_EFFORT', 'AI_AGENT',
  ...['ENTRYPOINT', 'EXECPATH', 'SESSION_ID', 'SESSION_ATTENDED', 'CHILD_SESSION', 'CHILD_NOTES_DIR', 'SSE_PORT', 'MESSAGING_SOCKET', 'MESSAGING_TOKEN', 'STARTER_READS_FOLDER_SETTINGS'].map((k) => `CLAUDE_CODE_${k}`),
  ...['THREAD_ID', 'SESSION_ID', 'CI', 'SANDBOX', 'SANDBOX_NETWORK_DISABLED'].map((k) => `CODEX_${k}`),
  'ELECTRON_RUN_AS_NODE', 'INIT_CWD',
];

/** A session's id becomes part of a command, and anything in a tile can report one, so it must not read as an option. */
const isSession = (id) => typeof id === 'string' && /^[a-z0-9][\w-]*$/i.test(id);
/** What a tile runs first: its agent, back in the conversation it had. */
function opening(agent, session) {
  return (isSession(session) && AGENTS[agent]?.resume?.(session)) || agent;
}

/** One line on what an agent wants, or on what it said when it finished. */
function noteOf(e) {
  const i = e.tool_input ?? {};
  const said = i.questions?.[0]?.question ?? (e.tool_name === 'ExitPlanMode' ? 'Has a plan for you to read' : null)
    ?? (i.command ? `Wants to run ${[i.command].flat().join(' ')}` : i.file_path ? `Wants to change ${path.basename(String(i.file_path))}` : e.tool_name ? `Wants to use ${e.tool_name}` : null)
    ?? e.last_assistant_message ?? e.message ?? '';
  const lines = String(said).replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '\ufffd').split('\n'); // these reorder or hide text
  // A command is given as it is, every line of it. Anything else is prose: its first line, without the markup.
  const line = i.command ? lines.map((l) => l.trim()).filter(Boolean).join(' \u23ce ') : lines.map((l) => l.replace(/^[#>*\-\s]+|[*`]/g, '').trim()).find(Boolean) ?? '';
  return line.length > 160 ? `${line.slice(0, 159)}\u2026` : line;
}

/** Installers are fetched with curl, which a new Linux may not have. In a pipe nobody would hear that it is missing. */
const withCurl = (command) => (command.startsWith('curl ') ? `command -v curl >/dev/null || { echo "This needs curl. Install it first, for example with: sudo apt install curl"; exit 1; }; ${command}` : command);

function pickShell() {
  const known = (s) => ['zsh', 'bash'].includes(path.basename(s || ''));
  if (known(process.env.SHELL)) return process.env.SHELL;
  return ['/bin/zsh', '/usr/bin/zsh', '/bin/bash', '/usr/bin/bash'].find((s) => fs.existsSync(s));
}

class Terminals {
  constructor({ send, env, limited, changed }) {
    this.send = send;
    this.env = env; // variables the shell files use to attach Ion to claude
    this.limited = limited; // the settings of an agent that may not change the folder it is in
    this.changed = changed;
    this.running = new Map(); // every shell not yet ended, closed or not -> what to do when it has
    this.all = new Map(); // id -> { pty, dir, agent, session, state, interrupted }
    this.shell = pickShell();
  }

  /** What an app's own thread adds: the app it is about, and what the user asks, given as the agent starts. It ends with its agent. */
  thread(env, first, { thread, ask, cwd }) {
    if (!thread || !first) return first;
    Object.assign(env, { ION_THREAD: thread, ION_ASK: String(ask ?? '').trim().replace(/^-+/, ''), ION_SETTINGS: this.limited(cwd) });
    return `${first}${env.ION_ASK ? ' "$ION_ASK"' : ''}; exit`;
  }

  /** install: an agent to install or, by task, to sign in to. */
  start({ id, dir, agent, session, install, task, thread, project, ask, PATH, key, cols, rows }) {
    const cwd = isDir(dir) ? dir : os.homedir();
    const env = { ...process.env, ...this.env, ION_TILE: id, ION_KEY: key, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'ion' };
    for (const k of OUTER) delete env[k];
    // The agent runs first when asked for, then the same tile carries on as a normal shell.
    const known = Object.hasOwn(AGENTS, agent ?? '') ? agent : null;
    const first = this.thread(env, opening(known, session), { thread, ask, cwd });
    let args;
    if (install) {
      if (!Object.hasOwn(AGENTS, install)) throw new Error('unknown agent');
      args = ['-lc', withCurl(AGENTS[install][task === 'signin' ? 'signin' : 'install'])]; // only ever a command from our own list
      env.PATH = PATH;
    } else if (path.basename(this.shell) === 'zsh') {
      Object.assign(env, { ZDOTDIR: shellDir, ION_SHELL_DIR: shellDir, ION_USER_ZDOTDIR: process.env.ZDOTDIR || os.homedir() });
      args = first ? ['-lic', `${first}; ION_KEY="$_ion_key" ZDOTDIR="$ION_SHELL_DIR" exec "$0" -li`, this.shell] : ['-li'];
    } else {
      const rc = path.join(shellDir, 'bashrc');
      env.ION_RC = rc;
      args = ['--rcfile', rc, '-i'];
      if (first) env.ION_FIRST = first;
    }
    const p = pty.spawn(this.shell, args, { name: 'xterm-256color', cols, rows, cwd, env });
    const t = { pty: p, dir: cwd, agent: known, session: session || null, thread: thread || null, project: project ?? null, state: null };
    this.all.set(id, t);
    p.onData((data) => { t.heard = Date.now(); this.send('term:data', { id, data }); });
    this.running.set(p, null);
    p.onExit(({ exitCode }) => {
      const then = this.running.get(p);
      this.running.delete(p);
      then?.();
      clearInterval(t.doubting);
      if (install && exitCode) log('warn', `${task === 'signin' ? 'Signing in to' : 'Installing'} ${install} failed (${exitCode})`);
      if (this.all.get(id) !== t) return;
      this.all.delete(id);
      this.send('term:exit', { id, code: exitCode });
    });
  }

  write(id, data) {
    const t = this.all.get(id);
    if (!t) return;
    t.pty.write(data);
    if ((data === '\x1b' || data === '\x03') && !AGENTS[t.agent]?.interrupts && (t.state === 'working' || t.state === 'asking')) this.doubt(id, t);
  }

  /**
   * Escape may have interrupted Claude, or only closed a menu, and no hook says which. So look for proof:
   * the note Claude leaves in its transcript, or its screen, which moves all the time it works, falling still.
   */
  doubt(id, t) {
    clearInterval(t.doubting);
    const from = sizeOf(t.transcript);
    const began = Date.now();
    t.heard = began;
    t.doubting = setInterval(() => {
      const noted = readFrom(t.transcript, from).includes('[Request interrupted by user');
      if (noted || Date.now() - t.heard > 2500) {
        this.set(id, t, 'idle', t.forming ? 'paused' : undefined);
        // Without the note this is only likely, so a tool result may still overrule it.
        t.interrupted = !noted;
      } else if (Date.now() - began > 10_000) clearInterval(t.doubting); // it is plainly still at work
    }, 150);
  }

  resize(id, cols, rows) { this.all.get(id)?.pty.resize(cols, rows); }

  moved(id, dir) {
    const t = this.all.get(id);
    if (t && isDir(dir)) { t.dir = dir; this.changed(); }
  }

  /** The shell says when an agent starts and stops, which holds even if its hooks were not allowed. */
  ran(id, agent) {
    const t = this.all.get(id);
    if (!t) return;
    if (!agent && t.agent) { Object.assign(t, { live: null, session: null }); this.set(id, t, null, false); }
    t.agent = Object.hasOwn(AGENTS, agent) ? agent : null;
    this.changed();
  }

  /** The agent is about to make a new app, so room is made for it. Only while it is known to work: its end takes the room back. */
  prepare(id, ask) {
    const t = this.all.get(id);
    if (!t || !(t.state === 'working' || t.state === 'asking' || t.interrupted)) return;
    // Not through set, which would stop looking for proof of an Escape pressed just before.
    Object.assign(t, { state: 'working', forming: true, interrupted: false });
    this.send('agent', { id, agent: t.agent, state: 'working', forming: true, ask: String(ask ?? '').replace(/\s+/g, ' ').trim().slice(0, 160) });
  }

  /** The app arrived, or its place was closed. */
  formed(id) { const t = this.all.get(id); if (t) t.forming = false; }

  close(id) {
    const t = this.all.get(id);
    this.all.delete(id);
    clearInterval(t?.doubting);
    t?.pty.kill();
  }

  /** Ends every shell and waits until they have: one that ends while Ion is being taken down would crash it. */
  async closeAll() {
    for (const id of [...this.all.keys()]) this.close(id);
    const left = [...this.running.keys()];
    const ended = Promise.all(left.map((p) => new Promise((done) => { this.running.set(p, done); })));
    const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });
    await Promise.race([ended, wait(700)]);
    for (const p of this.running.keys()) { try { p.kill('SIGKILL'); } catch { /* it has just gone */ } }
    await Promise.race([ended, wait(800)]);
  }

  /** forming: true makes room for an app, 'paused' holds it, false gives it back, undefined leaves it be. */
  set(id, t, state, forming, ask, note) {
    clearInterval(t.doubting);
    t.state = state;
    if (forming !== undefined) t.forming = forming;
    t.interrupted = false;
    this.send('agent', { id, agent: t.agent, state, forming, ask, note });
  }

  /** Events from the agents' hooks. They all speak the vocabulary of Claude Code's, which docs/agents.md lists. */
  hook(id, e, agent) {
    const t = this.all.get(id);
    if (!t) return;
    const name = e.hook_event_name;
    const known = !t.live || t.live === e.session_id;
    if (known && e.transcript_path) t.transcript = e.transcript_path;
    if (!t.live && name === 'UserPromptSubmit') Object.assign(t, { live: e.session_id, agent });
    if (name === 'SessionStart') {
      // A claude started by Claude itself reports here too; the first session owns the tile.
      if (t.live && t.live !== e.session_id && e.source === 'startup') return;
      t.live = e.session_id;
      t.agent = agent;
      this.set(id, t, 'idle', false);
      this.changed();
      return;
    }
    if (t.live !== e.session_id) return;
    if (name === 'UserPromptSubmit') {
      t.asked = Date.now();
      t.session = isSession(e.session_id) ? e.session_id : null; // only a session with a prompt can be resumed
      this.set(id, t, 'working', !!t.forming); // only the agent can tell whether a new app is wanted: see prepare
      this.changed();
    } else if (name === 'PermissionRequest' || (name === 'Notification' && e.notification_type === 'permission_prompt')) {
      if (t.state === 'working') this.set(id, t, 'asking', undefined, undefined, noteOf(e));
    } else if (name === 'PostToolUse') {
      if (t.state === 'asking' || t.interrupted) this.set(id, t, 'working', t.forming ? true : undefined);
    } else if (name === 'Interrupt') {
      this.set(id, t, 'idle', t.forming ? 'paused' : undefined);
    } else if (name === 'Stop') {
      this.set(id, t, 'done', false, undefined, noteOf(e));
    } else if (name === 'Notification' && e.notification_type === 'idle_prompt') {
      if (t.state === 'working') this.set(id, t, 'idle', false);
    } else if (name === 'SessionEnd') {
      Object.assign(t, { live: null, agent: null, session: null });
      this.set(id, t, null, false);
      this.changed();
    }
  }

  snapshot() {
    return Object.fromEntries([...this.all].filter(([, t]) => !t.thread).map(([id, t]) => [id, { dir: t.dir, agent: t.agent, session: t.session }]));
  }
}

/** The folder Ion was asked for on its command line, as src/shell/ion passes it. */
function folderIn(argv) {
  const dir = argv.find((x) => x.startsWith('--folder='))?.slice('--folder='.length);
  return path.isAbsolute(dir ?? '') && isDir(dir) ? dir : null;
}

module.exports = { folderIn, Terminals, withCurl, noteOf, opening, isDir, pickShell };
