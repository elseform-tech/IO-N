import assert from 'node:assert/strict';
import test from 'node:test';
import agents from '../src/agents.js';

test('versions compare by number, and an unknown one is never newer', () => {
  assert.equal(agents.newer('0.180.0', '0.179.0'), true);
  assert.equal(agents.newer('2.1.10', '2.1.9'), true);
  assert.equal(agents.newer('2.1.9', '2.1.10'), false);
  assert.equal(agents.newer('2.1.9', '2.1.9'), false);
  assert.equal(agents.newer(undefined, '2.1.9'), false);
});
