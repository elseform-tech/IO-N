// A private HTTP socket that Claude's hooks and the MCP server talk to.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { AGENTS } = require('./agents.js');

const TOOLS = ['create', 'update', 'open', 'close', 'get', 'revert'].map((v) => `${v}_ion_app`).concat('list_ion_apps', 'look_at_ion_app', 'read_conversation', 'ask_ion');
// Codex remembers that these were allowed by their exact text, so anything that varies must stay in variables.
const CODEX_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'Interrupt', 'Stop', 'SessionEnd'];
const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'Notification', 'Stop', 'SessionEnd'];

const CHANGES = ['look_at_ion_app', 'update_ion_app', 'revert_ion_app', 'open_ion_app', 'close_ion_app'];
const MAKES = ['create_ion_app', 'ask_ion'];
/** An app's own thread changes that app and no other. thread: the id of that app, if this comes from one. */
function keepTo(thread, method, id) {
  if (!thread && ['look_at_ion_app', 'read_conversation'].includes(method)) throw new Error('Only an app\'s own thread can do this.');
  if (thread && (MAKES.includes(method) || (CHANGES.includes(method) && id !== thread))) throw new Error(`This conversation is about the app "${thread}" and can change only that one.`);
}

/** Where a folder really is, if it is there. */
const real = (dir) => { try { return fs.realpathSync(dir); } catch { return dir; } };

const both = (all) => [...new Set(all.flatMap((f) => [f, real(f)]))];
const within = (f, dir) => `${f}/`.startsWith(dir === '/' ? dir : `${dir}/`);

/** The hidden files of a home folder, where keys and accounts are: all but what leads to an open folder, and that itself. */
function hiddenIn(home, open) {
  const beside = (dir, names) => names.flatMap((n) => {
    const f = path.join(dir, n);
    if (open.includes(f)) return [];
    return open.some((o) => within(o, f)) ? beside(f, fs.readdirSync(f)) : [f, `${f}/**`];
  });
  if (!open.some((f) => f.startsWith(`${home}/.`))) return [`${home}/.*`, `${home}/.*/**`];
  return beside(home, fs.readdirSync(home).filter((n) => n.startsWith('.')));
}

function openBridge({ onHook, onCall }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ion-')); // mode 0700: only this user can reach the socket
  const socket = path.join(dir, 's');
  const mcp = path.join(dir, 'mcp.json');
  const settings = path.join(dir, 'settings.json');
  const scratch = path.join(real(dir), 'scratch'); // where an app's own thread may write; it goes when Ion does
  fs.mkdirSync(scratch);
  const script = path.join(__dirname, '../agent/mcp.mjs');

  fs.writeFileSync(mcp, JSON.stringify({ mcpServers: { ion: {
    type: 'stdio', command: process.execPath, args: [script],
    env: { ELECTRON_RUN_AS_NODE: '1' },
  } } }));
  const tell = (agent) => `curl -s -m 2 --unix-socket "$ION_SOCKET" --data-binary @- "http://ion/hook?tile=$ION_TILE&agent=${agent}" >/dev/null 2>&1 || true`;
  const command = tell('claude');
  const claudeSettings = JSON.stringify({
    hooks: Object.fromEntries(EVENTS.map((e) => [e, [{ hooks: [{ type: 'command', command, async: true }] }]])),
  });
  fs.writeFileSync(settings, claudeSettings);

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', async () => {
      const url = new URL(req.url, 'http://ion');
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (url.pathname === '/hook') { const agent = url.searchParams.get('agent'); if (Object.hasOwn(AGENTS, agent ?? '')) onHook(url.searchParams.get('tile'), body, agent); res.end(); return; }
        if (!TOOLS.includes(body.method)) throw new Error(`Unknown tool ${body.method}`);
        res.end(JSON.stringify({ result: await onCall(body.method, body.params || {}, body.tile) }));
      } catch (e) { res.end(JSON.stringify({ error: e.message })); }
    });
  });
  server.listen(socket);

  return {
    settings: claudeSettings,
    /**
     * What limits an app's own thread, as variables for the wrapper. Its commands write only in a scratch folder of that
     * app, and read nothing of the user's but the project: not the rest of the home folder, nor what .env files hold.
     * reads: the folders it is about. closed: those it must not write in, wherever else it may. passed: an agent asks, not
     * the user. That agent may have no internet itself, and could be tricked into sending things out this way, so there is none.
     */
    limited({ app, reads, closed, passed }) {
      const own = path.join(scratch, app);
      fs.mkdirSync(own, { recursive: true });
      const homes = both([os.homedir()]);
      const shut = both(closed);
      const open = both(reads).filter((f) => !homes.some((home) => within(home, f) || within(home, real(f)))); // a project that holds the home folder does not open it
      const secret = both(reads).map((f) => path.join(f, '**/.env*'));
      const files = { ...Object.fromEntries(homes.map((f) => [f, 'deny'])), ...Object.fromEntries([...open.map((f) => [f, 'read']), ...secret.map((f) => [f, 'deny'])]), [own]: 'write' };
      // Claude's own tools for files do not go through its sandbox.
      const hidden = homes.flatMap((home) => hiddenIn(home, open));
      return {
        ION_SCRATCH: own,
        ION_FILES: `{${Object.entries(files).map(([f, may]) => `${JSON.stringify(f)}="${may}"`).join(',')}}`,
        ION_PASSED: passed ? '1' : '',
        ION_SETTINGS: JSON.stringify({ ...JSON.parse(claudeSettings), permissions: { deny: [...secret, ...hidden].map((f) => `Read(/${f})`) }, sandbox: {
          enabled: true, failIfUnavailable: true, allowUnsandboxedCommands: false, ...(passed ? { network: { deniedDomains: ['*'] } } : {}),
          filesystem: { allowWrite: [own], denyWrite: shut, denyRead: [...homes, ...secret], allowRead: open },
        } }),
        GIT_CONFIG_GLOBAL: '/dev/null', // git gives up on one it may not read
      };
    },
    /** Whether a command leans on a scratch folder: what is there could change after the user has allowed it. */
    scratchy: (command) => command.some((c) => c.includes(path.basename(dir)) || c.includes('ION_SCRATCH')),
    env: {
      ION_AGENT_IDS: Object.keys(AGENTS).join(' '), ION_SOCKET: socket, ION_MCP: mcp, ION_SETTINGS: settings, ION_PLUGIN: path.join(__dirname, '../agent/plugin'),
      ION_NODE: process.execPath, ION_MCP_SCRIPT: script,
      ION_CODEX_HOOKS: `hooks={${CODEX_EVENTS.map((e) => `${e}=[{hooks=[{type="command",command=${JSON.stringify(tell('codex'))},timeout=3}]}]`).join(',')}}`,
      ION_TOOLS: TOOLS.map((t) => `mcp__ion__${t}`).join(','),
    },
    close() { server.close(); fs.rmSync(dir, { recursive: true, force: true }); },
  };
}

module.exports = { keepTo, openBridge };
