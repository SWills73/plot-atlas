import assert from 'node:assert/strict';
import test from 'node:test';
import { hatchAreas } from '../src/hatching.js';

const square = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
const hole = [[.3, .3], [.7, .3], [.7, .7], [.3, .7], [.3, .3]];
const frame = [0, 0, 1, 1];

test('splits hatch lines around a polygon hole without drawing across it', () => {
  const lines = hatchAreas([[square, hole]], frame, { width: 100, height: 100, spacing: 20, angle: 0 });
  const middle = lines.filter(([start]) => start[1] === .5);
  assert.deepEqual(middle, [[[0, .5], [.3, .5]], [[.7, .5], [1, .5]]]);
  assert.deepEqual(lines.filter(([start]) => start[1] === .1), [[[0, .1], [1, .1]]]);
});

test('uses paper millimetres and the requested angle on a rectangular page', () => {
  const lines = hatchAreas([[square]], frame, { width: 200, height: 100, spacing: 20, angle: 90 });
  assert.equal(lines.length, 10);
  assert.ok(lines.every(([a, b]) => Math.abs(a[0] - b[0]) < 1e-10));
  const positions = lines.map(([start]) => start[0] * 200).sort((a, b) => a - b);
  assert.ok(Math.abs(positions[1] - positions[0] - 20) < 1e-10);
});
