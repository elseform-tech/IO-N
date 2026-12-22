// Shells, and what Claude is doing inside each of them.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pty = require('node-pty');

const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
const shellDir = path.join(__dirname, 'shell');

function pickShell() {
  const known = (s) => ['zsh', 'bash'].includes(path.basename(s || ''));
  if (known(process.env.SHELL)) return process.env.SHELL;
  return ['/bin/zsh', '/usr/bin/zsh', '/bin/bash', '/usr/bin/bash'].find((s) => fs.existsSync(s));
}

class Terminals {
  constructor({ send, env, changed }) {
    this.send = send;
    this.env = env; // variables the shell files use to attach Ion to claude
    this.changed = changed;
    this.all = new Map(); // id -> { pty, dir, claude, session, state, interrupted }
    this.shell = pickShell();
  }

  start({ id, dir, claude, session, cols, rows }) {
    const cwd = isDir(dir) ? dir : os.homedir();
    const env = { ...process.env, ...this.env, ION_TILE: id, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'ion' };
    for (const k of ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_SSE_PORT', 'ELECTRON_RUN_AS_NODE', 'INIT_CWD']) delete env[k];
    // Claude runs first when asked for, then the same tile carries on as a normal shell.
    const first = claude && (/^[\w-]+$/.test(session || '') ? `claude --resume ${session}` : 'claude');
    let args;
    if (path.basename(this.shell) === 'zsh') {
      Object.assign(env, { ZDOTDIR: shellDir, ION_SHELL_DIR: shellDir, ION_USER_ZDOTDIR: process.env.ZDOTDIR || os.homedir() });
      args = first ? ['-lic', `${first}; ZDOTDIR="$ION_SHELL_DIR" exec "$0" -li`, this.shell] : ['-li'];
    } else {
      const rc = path.join(shellDir, 'bashrc');
      env.ION_RC = rc;
      args = ['--rcfile', rc, '-i'];
      if (first) env.ION_FIRST = first;
    }
    const p = pty.spawn(this.shell, args, { name: 'xterm-256color', cols, rows, cwd, env });
    const t = { pty: p, dir: cwd, claude: !!claude, session: session || null, state: null };
    this.all.set(id, t);
    p.onData((data) => this.send('term:data', { id, data }));
    p.onExit(() => {
      if (this.all.get(id) !== t) return;
      this.all.delete(id);
      this.send('term:exit', { id });
    });
  }

  write(id, data) {
    const t = this.all.get(id);
    if (!t) return;
    t.pty.write(data);
    // Interrupting Claude fires no hook, so believe the key until a tool result says otherwise.
    if ((data === '\x1b' || data === '\x03') && (t.state === 'working' || t.state === 'asking')) {
      this.set(id, t, 'idle', false);
      t.interrupted = true;
    }
  }

  resize(id, cols, rows) { this.all.get(id)?.pty.resize(cols, rows); }

  moved(id, dir) {
    const t = this.all.get(id);
    if (t && isDir(dir)) { t.dir = dir; this.changed(); }
  }

  close(id) {
    const t = this.all.get(id);
    this.all.delete(id);
    t?.pty.kill();
  }

  closeAll() { for (const id of [...this.all.keys()]) this.close(id); }

  set(id, t, state, forming) {
    t.state = state;
    t.interrupted = false;
    this.send('claude', { id, state, forming });
  }

  /** Events from Claude Code's hooks. */
  hook(id, e) {
    const t = this.all.get(id);
    if (!t) return;
    const name = e.hook_event_name;
    if (name === 'SessionStart') {
      // A claude started by Claude itself reports here too; the first session owns the tile.
      if (t.live && t.live !== e.session_id && e.source === 'startup') return;
      t.live = e.session_id;
      t.claude = true;
      this.set(id, t, 'idle', false);
      this.changed();
      return;
    }
    if (t.live !== e.session_id) return;
    if (name === 'UserPromptSubmit') {
      t.session = e.session_id; // only a session with a prompt can be resumed
      this.set(id, t, 'working', /^\/ion(\s|$)/.test(e.prompt || ''));
      this.changed();
    } else if (name === 'PermissionRequest' || (name === 'Notification' && e.notification_type === 'permission_prompt')) {
      if (t.state === 'working') this.set(id, t, 'asking');
    } else if (name === 'PostToolUse') {
      if (t.state === 'asking' || t.interrupted) this.set(id, t, 'working');
    } else if (name === 'Stop') {
      this.set(id, t, 'done', false);
    } else if (name === 'Notification' && e.notification_type === 'idle_prompt') {
      if (t.state === 'working') this.set(id, t, 'idle', false);
    } else if (name === 'SessionEnd') {
      Object.assign(t, { live: null, claude: false, session: null });
      this.set(id, t, null, false);
      this.changed();
    }
  }

  snapshot() {
    return Object.fromEntries([...this.all].map(([id, t]) => [id, { dir: t.dir, claude: t.claude, session: t.session }]));
  }
}

module.exports = { Terminals, isDir, pickShell };
