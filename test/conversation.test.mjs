import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import conversation from '../src/main/conversation.js';

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ionsaid-')), 'record.jsonl');
const read = (...lines) => { fs.writeFileSync(file, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')); return conversation.recent(file); };
const claude = (role, content, more) => ({ type: role, message: { role, content }, ...more });
const codex = (role, text) => ({ type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });

test('only what the two of them said is read, from the record of either agent', () => {
  const said = [{ who: 'user', said: 'sold 412' }, { who: 'agent', said: 'noted' }];
  assert.deepEqual(read(claude('user', 'sold 412'), claude('user', [{ type: 'tool_result', content: 'a file' }]), claude('user', 'hidden', { isMeta: true }), claude('user', 'other', { isSidechain: true }), claude('user', '<command-name>/x</command-name>'),
    claude('assistant', [{ type: 'thinking', thinking: 'hm' }, { type: 'tool_use', input: {} }]), claude('assistant', [{ type: 'text', text: 'noted' }]), '{"type":"assis'), said);
  assert.deepEqual(read(codex('developer', 'rules'), codex('user', '# AGENTS.md instructions'), codex('user', '<environment_context>'), codex('user', 'sold 412'), { type: 'response_item', payload: { type: 'reasoning' } }, codex('assistant', 'noted')), said);
  assert.deepEqual(read(''), []);
});

test('of a long one the latest is read, in full lines', () => {
  const all = read(...Array.from({ length: 40 }, (_, i) => claude('user', `${i} ${'x'.repeat(5000)}`)));
  assert.deepEqual([all.length, all.at(-1).said.slice(0, 3), all[0].said.length], [5, '39 ', 3000]);
  const big = read(claude('user', 'first'), claude('assistant', [{ type: 'tool_use', input: 'y'.repeat(5 * 1024 * 1024) }]), claude('user', 'last'));
  assert.deepEqual(big, [{ who: 'user', said: 'last' }]);
});
