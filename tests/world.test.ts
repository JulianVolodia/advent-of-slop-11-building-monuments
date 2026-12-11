import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLS, MAX_HEIGHT, World, startState } from '../src/world.ts';

function world(heights: number[], x = 0, facing: 1 | -1 = 1): World {
  const h = Array.from({ length: COLS }, (_, i) => heights[i] ?? 0);
  return new World({ ...startState(), heights: h, x, facing });
}

test('forward walks onto a flat column', () => {
  const w = world([0, 0, 0]);
  assert.equal(w.act('forward').ok, true);
  assert.equal(w.x, 1);
});

test('forward is blocked by a column that is one block higher', () => {
  const w = world([0, 1]);
  const r = w.act('forward');
  assert.equal(r.ok, false);
  assert.equal(w.x, 0);
});

test('forward onto a lower column falls down to it', () => {
  const w = world([2, 0]);
  assert.equal(w.act('forward').ok, true);
  assert.equal(w.x, 1);
  assert.equal(w.y, 0);
});

test('jump climbs exactly one block, but not two', () => {
  assert.equal(world([0, 1]).act('jump').ok, true);
  assert.equal(world([0, 2]).act('jump').ok, false);
});

test('conjure holds one block, a second conjure fails', () => {
  const w = world([0]);
  assert.equal(w.act('conjure').ok, true);
  assert.equal(w.held, true);
  assert.equal(w.act('conjure').ok, false);
});

test('drop needs a held block and places it on the column in front', () => {
  const w = world([0, 0]);
  assert.equal(w.act('drop').ok, false);
  w.act('conjure');
  assert.equal(w.act('drop').ok, true);
  assert.equal(w.height(1), 1);
  assert.equal(w.held, false);
});

test('drop cannot reach a column higher than the robot', () => {
  const w = world([0, 3]);
  w.act('conjure');
  assert.equal(w.act('drop').ok, false);
});

test('a full column cannot take another block', () => {
  const w = world([0, MAX_HEIGHT]);
  w.act('conjure');
  assert.equal(w.act('drop').ok, false);
});

test('turning sets the facing direction', () => {
  const w = world([0], 0, 1);
  w.act('turnLeft');
  assert.equal(w.facing, -1);
  w.act('turnRight');
  assert.equal(w.facing, 1);
});

test('turn without a side flips the facing either way', () => {
  const w = world([0], 0, 1);
  w.act('turn');
  assert.equal(w.facing, -1);
  w.act('turn');
  assert.equal(w.facing, 1);
});

test('the world edge stops walking and jumping', () => {
  const w = world([0], 0, -1);
  assert.equal(w.act('forward').ok, false);
  assert.equal(w.act('jump').ok, false);
});

test('sensors see a wall, a hole, and what the robot holds', () => {
  const wall = world([0, 1, 0]);
  assert.equal(wall.sense('wall'), true);
  assert.equal(wall.sense('hole'), false);
  assert.equal(wall.sense('free'), true);

  const hole = world([2, 0]);
  assert.equal(hole.sense('hole'), true);
  assert.equal(hole.sense('wall'), false);

  wall.act('conjure');
  assert.equal(wall.sense('holding'), true);
  assert.equal(wall.sense('free'), false);
});

test('moveBlock takes the top block of one column onto another', () => {
  const w = world([2, 1, 0]);
  assert.equal(w.moveBlock(0, 2), true);
  assert.deepEqual(w.heights.slice(0, 3), [1, 1, 1]);
});

test('moveBlock fails from an empty column, onto a full one, or onto itself', () => {
  const w = world([0, MAX_HEIGHT]);
  assert.equal(w.moveBlock(0, 1), false);
  w.heights[0] = 2;
  assert.equal(w.moveBlock(0, 1), false);
  assert.equal(w.moveBlock(0, 0), false);
});

test('the edge counts as a wall in front of the robot', () => {
  const w = world([0], 0, -1);
  assert.equal(w.sense('wall'), true);
  assert.equal(w.sense('hole'), false);
});
