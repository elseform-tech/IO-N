import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../src/ui/layout.mjs';

const box = { x: 0, y: 0, w: 1008, h: 608 };
const abc = L.insert(L.insert({ id: 'a' }, 'a', 'b', 'right'), 'b', 'c', 'bottom');

test('insert puts tiles where asked and measure fills the box', () => {
  const { tiles, seams } = L.measure(abc, box, 8);
  assert.deepEqual(tiles.get('a'), { x: 0, y: 0, w: 500, h: 608 });
  assert.deepEqual(tiles.get('b'), { x: 508, y: 0, w: 500, h: 300 });
  assert.deepEqual(tiles.get('c'), { x: 508, y: 308, w: 500, h: 300 });
  assert.equal(seams.length, 2);
  assert.deepEqual(L.ids(L.insert({ id: 'a' }, 'a', 'b', 'left')), ['b', 'a']);
});
test('remove collapses splits, down to nothing', () => {
  assert.deepEqual(L.ids(L.remove(abc, 'b')), ['a', 'c']);
  assert.equal(L.remove({ id: 'a' }, 'a'), null);
});
test('swap and move keep every tile exactly once', () => {
  assert.deepEqual(L.ids(L.swap(abc, 'a', 'c')), ['c', 'b', 'a']);
  assert.deepEqual(L.ids(L.move(abc, 'c', 'a', 'left')), ['c', 'a', 'b']);
  assert.equal(L.move(abc, 'a', 'a', 'left'), abc);
});
test('resize follows the path and is clamped', () => {
  assert.equal(L.resize(abc, 'b', 0.3).b.ratio, 0.3);
  assert.equal(L.resize(abc, '', 5).ratio, 0.9);
});
test('neighbour finds the tile in a direction', () => {
  const { tiles } = L.measure(abc, box, 8);
  assert.equal(L.neighbour(tiles, 'b', 'left'), 'a');
  assert.equal(L.neighbour(tiles, 'b', 'down'), 'c');
  assert.equal(L.neighbour(tiles, 'a', 'left'), null);
});
test('new apps split the roomiest app, else the terminal they came from', () => {
  const { tiles } = L.measure(L.resize(abc, 'b', 0.7), box, 8);
  assert.equal(L.hostFor(tiles, (id) => id !== 'a', 'a'), 'b');
  assert.equal(L.hostFor(tiles, () => false, 'a'), 'a');
});
