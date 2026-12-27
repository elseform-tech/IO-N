// Looking after agents: finding them, what they say of themselves, and updating. All of them pretend.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'ionbin-'));
const put = (name, text) => { fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${text}\n`); fs.chmodSync(path.join(bin, name), 0o755); };
const latest = http.createServer((_q, res) => res.end('{"latest":"2.0.0"}')).listen(0, '127.0.0.1');
await new Promise((done) => { latest.on('listening', done); });
test.after(() => { latest.close(); latest.closeAllConnections(); });

process.env.ION_AGENTS = path.join(bin, 'agents.json');
fs.writeFileSync(process.env.ION_AGENTS, JSON.stringify({
  claude: { name: 'Claude Code', install: 'true', login: ['auth'], update: ['update'], feed: `http://127.0.0.1:${latest.address().port}/` },
  codex: { name: 'Codex', install: 'true' },
}));
const { Agents, face, AGENTS } = createRequire(import.meta.url)('../src/main/agents.js');
const make = () => { const said = []; return { said, agents: new Agents('/bin/sh', (all) => said.push(all)) }; };
const of = (all, id) => all.find((a) => a.id === id);
const claude = (v, more = '') => put('claude', `case "$1" in --version) echo ${v} ;; auth) echo '{"loggedIn": false}' ;; update) ${more || 'exit 0'} ;; esac`);

test('one that is missing is offered, and one that is here says its version and whether it is signed in', async () => {
  const { agents } = make();
  assert.deepEqual((await agents.list()).map((a) => a.installed), [false, false]);
  assert.equal(of(await agents.check(), 'claude').behind, false);
  claude('1.0.0');
  const a = of(await agents.check(), 'claude');
  assert.deepEqual([a.installed, a.version, a.latest, a.signedOut, a.behind], [true, '1.0.0', '2.0.0', true, true]);
  fs.writeFileSync(path.join(bin, 'codex'), 'not a program', { mode: 0o644 });
  assert.equal(of(await agents.list(), 'codex').installed, false);
  assert.equal(face(['claude', AGENTS.claude]).ctrlEnter, true, 'what an agent is stays, whatever runs in its place');
});

test('an update runs once, and says how it went', async () => {
  const { agents, said } = make();
  claude('1.0.0', "printf 'fetching\\n\\033[31mno room left\\033[0m\\n'; exit 4");
  await agents.check();
  await Promise.all([agents.update('claude'), agents.update('claude')]);
  assert.equal(said.filter((all) => of(all, 'claude').updating).length, 1);
  assert.equal(of(said.at(-1), 'claude').failed, 'no room left');
  claude('1.0.0', `sed s/1.0.0/2.0.0/ ${bin}/claude > ${bin}/next; chmod +x ${bin}/next; mv ${bin}/next ${bin}/claude`);
  await agents.update('claude');
  const a = of(said.at(-1), 'claude');
  assert.deepEqual([a.version, a.failed, a.behind], ['2.0.0', null, false]);
  await assert.rejects(agents.update('constructor'), /unknown agent/);
});
