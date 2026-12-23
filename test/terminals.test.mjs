import test from 'node:test';
import assert from 'node:assert/strict';
import terminals from '../src/main/terminals.js';

test('room is made for an app when Ion is asked for one, and not otherwise', () => {
  for (const p of ['/ion a clock', '/ion', '@ion a clock', '@Ion a clock', '/ion:ion a clock', 'ion a clock', 'ion: clock', 'make me an Ion app that shows PRs', 'I want an ion dashboard']) assert.ok(terminals.wantsApp(p), p);
  for (const p of ['/ionic', '@ionic a clock', '@ion/readme.md is wrong', 'ion is quiet today', 'make a dashboard', 'why is ion so quiet', 'create a function', 'add a region option']) assert.ok(!terminals.wantsApp(p), p);
});
