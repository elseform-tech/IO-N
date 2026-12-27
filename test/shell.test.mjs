import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';

const src = path.join(import.meta.dirname, '../src');

test('claude is given no folder it would have to ask about, and its subcommands are left alone', () => {
  const said = execFileSync('/bin/bash', ['-c', `_ion_claude() { echo "$@"; }; . ${src}/shell/agents.sh; claude hello; claude mcp list`], { env: { ...process.env, ION_THREAD: '' } }).toString();
  assert.match(said, /--mcp-config=.* hello/);
  assert.doesNotMatch(said, /--add-dir/);
  assert.match(said, /^mcp list$/m);
});
