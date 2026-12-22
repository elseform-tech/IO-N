// The coding agents Ion can start: which are installed, and how to install the others.
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const AGENTS = {
  claude: { name: 'Claude Code', install: 'curl -fsSL https://claude.ai/install.sh | bash' },
  codex: { name: 'Codex', install: 'curl -fsSL https://chatgpt.com/codex/install.sh | sh' },
  opencode: { name: 'OpenCode', install: 'curl -fsSL https://opencode.ai/install | bash' },
};
// Tests point this at pretend agents, so nothing real is ever installed by them.
if (process.env.ION_AGENTS) Object.assign(AGENTS, JSON.parse(fs.readFileSync(process.env.ION_AGENTS, 'utf8')));

// Installers use these before a new shell has picked them up.
const USUAL = ['.local/bin', '.opencode/bin', '.claude/local'].map((d) => path.join(os.homedir(), d));

class Agents {
  constructor(shell) { this.shell = shell; this.refresh(); }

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

  async list() {
    const { PATH } = await this.env;
    const dirs = process.env.ION_AGENTS ? [path.dirname(process.env.ION_AGENTS)] : [...PATH.split(path.delimiter), ...USUAL];
    const has = (id) => dirs.some((d) => { try { fs.accessSync(path.join(d, id), fs.constants.X_OK); return true; } catch { return false; } });
    return Object.entries(AGENTS).map(([id, a]) => ({ id, ...a, installed: has(id) }));
  }
}

module.exports = { Agents, AGENTS };
