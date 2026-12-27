import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const src = path.join(import.meta.dirname, '../src');

test('claude is given /ion as a plugin, never a folder it would have to ask about', () => {
  const said = execFileSync('/bin/bash', ['-c', `_ion_claude() { echo "$@"; }; . ${src}/shell/agents.sh; claude hello; claude mcp list`], { env: { ...process.env, ION_PLUGIN: '/p' } }).toString();
  assert.match(said, /--plugin-dir=\/p .*hello/);
  assert.doesNotMatch(said, /--add-dir/);
  assert.match(said, /^mcp list$/m);
  assert.equal(JSON.parse(fs.readFileSync(`${src}/agent/plugin/.claude-plugin/plugin.json`)).name, 'ion');
  assert.match(fs.readFileSync(`${src}/agent/plugin/skills/ion/SKILL.md`, 'utf8'), /^name: ion$/m);
});
