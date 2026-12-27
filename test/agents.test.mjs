import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import agents from '../src/main/agents.js';
import bridge from '../src/main/bridge.js';
import terminals from '../src/main/terminals.js';

test('versions compare by number, and an unknown one is never newer', () => {
  assert.equal(agents.newer('0.180.0', '0.179.0'), true);
  assert.equal(agents.newer('2.1.10', '2.1.9'), true);
  assert.equal(agents.newer('2.1.9', '2.1.10'), false);
  assert.equal(agents.newer('2.1.9', '2.1.9'), false);
  assert.equal(agents.newer(undefined, '2.1.9'), false);
});

// ---------- every agent is complete: docs/agents.md says what each of these is for ----------
const src = path.join(import.meta.dirname, '../src');
const read = (f) => fs.readFileSync(path.join(src, f), 'utf8');
const events = ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'PostToolUse', 'Stop', 'SessionEnd'];

for (const [id, a] of Object.entries(agents.AGENTS)) {
  test(`${id} has everything an agent needs`, () => {
    for (const k of ['name', 'short', 'account', 'install', 'signin', 'login', 'update', 'feed', 'resume']) assert.ok(a[k], `src/main/agents.js: ${k}`);
    assert.match(a.resume('abc'), new RegExp(`^${id} .*abc`), 'resume starts the agent by its own name');

    const b = bridge.openBridge({ onHook() {}, onCall() {} });
    b.close();
    const run = (shell, args) => execFileSync(shell, ['-c', `_ion_${id}() { printf '%s\\n' "$@"; return 3; }; . ${src}/shell/agents.sh; ${id} ${args}; echo "code $?"`], { env: { ...process.env, ...b.env, ION_TILE: 't1' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    for (const shell of ['/bin/zsh', '/bin/bash'].filter((s) => fs.existsSync(s))) {
      const said = run(shell, 'hello');
      assert.match(said, /ion/, 'src/shell/agents.sh: a wrapper that attaches Ion');
      assert.match(said, /hello\ncode 3\n$/, 'the wrapper passes on arguments and the exit code, and nothing else');
      assert.equal(run(shell, 'update'), 'update\ncode 3\n', 'its own subcommands are left alone');
    }
    assert.match(read('shell/agents.sh'), new RegExp(`_ion_ran ${id}\\b`), 'the wrapper says when the agent starts');
    assert.ok(b.env.ION_AGENT_IDS.split(' ').includes(id));

    const hooks = Object.values(b.env).concat(b.settings).filter((v) => v.includes(`agent=${id}`)).join('\n');
    for (const e of events.concat(a.interrupts ? 'Interrupt' : [])) assert.ok(hooks.includes(e), `src/main/bridge.js: ${e} reaches Ion`);

    if (a.plugin) {
      const { version } = JSON.parse(read(`agent/${a.plugin.files}/plugins/ion/.codex-plugin/plugin.json`));
      assert.equal(a.plugin.version, version, 'src/main/agents.js: the version of its plugin');
    }
    assert.match(read('ui/look.mjs'), new RegExp(`^  ${id}: 'M`, 'm'), 'src/ui/look.mjs: an icon');
    assert.match(read('ui/welcome/likeness.mjs'), new RegExp(`^  ${id}: \\{`, 'm'), 'src/ui/welcome/likeness.mjs: how it looks in the guide');
    assert.match(fs.readFileSync(path.join(src, '../docs/agents.md'), 'utf8'), new RegExp(`\\| ${a.name} \\|`), 'docs/agents.md: a row in the table');
  });
}

test('no installer waits for an answer that nobody sees is wanted, or fails in silence without curl', () => {
  const { AGENTS } = agents;
  const { withCurl } = terminals;
  assert.match(AGENTS.codex.install, /CODEX_NON_INTERACTIVE=1/);
  for (const { install } of Object.values(AGENTS)) {
    const { status, stdout } = spawnSync('/bin/bash', ['-c', withCurl(install)], { env: { PATH: '/nowhere' }, encoding: 'utf8' });
    assert.deepEqual([status, /needs curl/.test(stdout)], [1, true]);
  }
  assert.equal(withCurl('true'), 'true');
});

test('the thread of an app changes only that app', () => {
  const { keepTo } = bridge;
  for (const [method, id] of [['update_ion_app', 'b'], ['revert_ion_app', 'b'], ['update_ion_app'], ['open_ion_app', 'b'], ['close_ion_app', 'b'], ['create_ion_app'], ['ask_ion']]) assert.throws(() => keepTo('a', method, id), /only that one/, method);
  for (const [method, id] of [['update_ion_app', 'a'], ['revert_ion_app', 'a'], ['get_ion_app', 'b'], ['list_ion_apps']]) keepTo('a', method, id);
  keepTo('a', 'read_conversation');
  keepTo('a', 'look_at_ion_app', 'a');
  assert.throws(() => keepTo('a', 'look_at_ion_app', 'b'), /only that one/);
  assert.throws(() => keepTo(null, 'look_at_ion_app', 'a'), /own thread/);
  keepTo(null, 'ask_ion');
  assert.throws(() => keepTo(null, 'read_conversation'), /own thread/);
});

test('the thread of an app is started unable to change the project, and an ordinary agent is not', () => {
  const b = bridge.openBridge({ onHook() {}, onCall() {} });
  b.close();
  const limit = { claude: /--disallowedTools=Edit,Write,NotebookEdit/, codex: /approval_policy="never"[\s\S]*extends=":read-only"[\s\S]*network_proxy=true/ };
  for (const id of Object.keys(agents.AGENTS)) {
    const run = (more) => execFileSync('/bin/bash', ['-c', `_ion_${id}() { case "$*" in *'mcp list --json') echo '[]' ;; *) printf '%s\\n' "$@" ;; esac; }; . ${src}/shell/agents.sh; ${id} "$ION_ASK"`], { env: { ...process.env, ...b.env, ION_THREAD: '', ION_ASK: 'why "red"; $(x)?', ...more }, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
    assert.match(run({ ION_THREAD: 'a' }), limit[id], `src/shell/agents.sh: ${id} is limited`);
    assert.match(run({ ION_THREAD: 'a' }), /why "red"; \$\(x\)\?\n$/, 'what is asked arrives as it was written');
    assert.doesNotMatch(run({}), limit[id]);
  }
  // A Codex that does not know these limits must not fall back to what the user's own settings allow.
  const old = execFileSync('/bin/bash', ['-c', `_ion_codex() { case "$*" in sandbox*) return 1 ;; *'mcp list --json') echo '[]' ;; *) printf '%s\\n' "$@" ;; esac; }; . ${src}/shell/agents.sh; codex hi`], { env: { ...process.env, ...b.env, ION_THREAD: 'a' }, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  assert.match(old, /approval_policy="never"\n-c\nweb_search="disabled"\n-c\nsandbox_mode="read-only"\n-c\nfeatures\.plugins=false\n-c\nfeatures\.apps=false\nhi\n$/);
  assert.doesNotMatch(old, /default_permissions/);
  const it = b.limited({ app: 'tide-1', reads: [src], closed: [src, '/no/such/folder'] });
  const { sandbox, hooks } = JSON.parse(it.ION_SETTINGS);
  const home = os.homedir();
  assert.ok(sandbox.filesystem.denyRead.includes(home) && sandbox.filesystem.allowRead.includes(src));
  for (const part of [`"${home}"="deny"`, `"${src}"="read"`, `"${src}/**/.env*"="deny"`, `"${it.ION_SCRATCH}"="write"`]) assert.ok(it.ION_FILES.includes(part), part);
  assert.match(b.limited({ app: 'x', reads: [home], closed: [] }).ION_FILES, new RegExp(`"${home}"="deny"`), 'the home folder is not opened as a project');
  for (const reads of [[home], [path.dirname(home)], ['/']]) assert.deepEqual(JSON.parse(b.limited({ app: 'x', reads, closed: [] }).ION_SETTINGS).sandbox.filesystem.allowRead, [], `nor by ${reads}`);
  const rules = (reads) => JSON.parse(b.limited({ app: 'x', reads, closed: [] }).ION_SETTINGS).permissions.deny;
  assert.deepEqual(rules(['/a/b']), ['Read(//a/b/**/.env*)', `Read(/${home}/.*)`, `Read(/${home}/.*/**)`]);
  assert.ok(rules([home]).includes(`Read(/${home}/**/.env*)`), 'also where it is not opened');
  // A home folder reached by a link, with a project inside a hidden folder: only the way to that is open.
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'ionhome-'));
  for (const d of ['true/.ssh', 'true/.config/gh', 'true/.config/mine']) fs.mkdirSync(path.join(at, d), { recursive: true });
  fs.symlinkSync(path.join(at, 'true'), path.join(at, 'link'));
  const was = process.env.HOME;
  process.env.HOME = path.join(at, 'link');
  try {
    const away = rules([path.join(at, 'link/.config/mine')]).join(' ');
    for (const f of ['true/.ssh', 'link/.ssh', 'true/.config/gh', 'link/.config/gh']) assert.ok(away.includes(`${f})`), f);
    assert.doesNotMatch(away, /mine\)|mine\/\*\*\)/);
    for (const d of ['link', 'true']) assert.deepEqual(JSON.parse(b.limited({ app: 'x', reads: [path.join(at, d)], closed: [] }).ION_SETTINGS).sandbox.filesystem.allowRead, []);
  } finally { process.env.HOME = was; }
  const gone = b.limited({ app: 'x', reads: [src], closed: [], passed: true });
  assert.deepEqual([JSON.parse(gone.ION_SETTINGS).sandbox.network, gone.ION_PASSED, sandbox.network, it.ION_PASSED], [{ deniedDomains: ['*'] }, '1', undefined, '']);
  assert.notEqual(b.limited({ app: 'x', reads: [src], closed: [] }).ION_SCRATCH, it.ION_SCRATCH);
  assert.deepEqual([['sh', `${it.ION_SCRATCH}/a.sh`], ['sh', '-c', '$ION_SCRATCH/a.sh'], ['git', 'log']].map(b.scratchy), [true, true, false]);
  const net = (more) => execFileSync('/bin/bash', ['-c', `_ion_codex() { case "$*" in *'mcp list --json') echo '[{"name":"repl"},{"name":"ion"}]' ;; *) printf '%s\\n' "$@" ;; esac; }; . ${src}/shell/agents.sh; codex hi`], { env: { ...process.env, ...b.env, ...it, ION_THREAD: 'a', ION_PASSED: '', ...more }, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  assert.match(net({}), /network\.enabled=true/);
  assert.match(net({}), /features\.plugins=false[\s\S]*mcp_servers\.repl\.enabled=false/, 'other tool servers would be outside its limits');
  assert.doesNotMatch(net({}), /mcp_servers\.ion\.enabled=false/);
  assert.match(net({ ION_PASSED: '1' }), /web_search="disabled"[\s\S]*network\.enabled=false/);
  assert.doesNotMatch(net({}), /web_search/);
  const claude = (more) => execFileSync('/bin/bash', ['-c', `_ion_claude() { printf '%s\\n' "$@"; }; . ${src}/shell/agents.sh; claude hi`], { env: { ...process.env, ...b.env, ION_THREAD: 'a', ...more }, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
  assert.match(claude({ ION_PASSED: '1' }), /NotebookEdit,WebFetch,WebSearch\n/);
  assert.match(claude({ ION_PASSED: '' }), /NotebookEdit\n/);
  assert.doesNotMatch(claude({}), /--plugin-dir/, 'it writes the app itself, where /ion says to pass that on');
  assert.match(claude({ ION_THREAD: '' }), /--plugin-dir/);
  assert.ok(hooks.Stop);
  assert.deepEqual([sandbox.enabled, sandbox.allowUnsandboxedCommands, sandbox.failIfUnavailable], [true, false, true]);
  assert.deepEqual(sandbox.filesystem.allowWrite, [it.ION_SCRATCH]);
  for (const dir of [src, '/no/such/folder']) assert.ok(sandbox.filesystem.denyWrite.includes(dir));
});
