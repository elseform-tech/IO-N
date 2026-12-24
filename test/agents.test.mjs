import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import agents from '../src/main/agents.js';
import bridge from '../src/main/bridge.js';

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

test('no installer waits for an answer that nobody sees is wanted, or fails in silence without curl', async () => {
  assert.match(AGENTS.codex.install, /CODEX_NON_INTERACTIVE=1/);
  const { withCurl } = createRequire(import.meta.url)('../src/main/terminals.js');
  const { spawnSync } = await import('node:child_process');
  for (const { install } of Object.values(AGENTS)) {
    const { status, stdout } = spawnSync('/bin/bash', ['-c', withCurl(install)], { env: { PATH: '/nowhere' }, encoding: 'utf8' });
    assert.deepEqual([status, /needs curl/.test(stdout)], [1, true]);
  }
  assert.equal(withCurl('true'), 'true');
});
