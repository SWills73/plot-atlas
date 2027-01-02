import assert from 'node:assert/strict';
import test from 'node:test';
import { hatchAreas } from '../src/hatching.js';
import { buildingRoofHatches } from '../src/building-mesh.js';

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

test('crosshatch adds a perpendicular pass and both passes respect holes', () => {
  const areas = [[square, hole]], settings = { width: 100, height: 100, spacing: 20, angle: 0 };
  const cross = hatchAreas(areas, frame, { ...settings, pattern: 'cross' });
  const first = hatchAreas(areas, frame, settings);
  const second = hatchAreas(areas, frame, { ...settings, angle: 90 });
  assert.deepEqual(cross, [...first, ...second]);
  assert.equal(cross.filter(([a, b]) => Math.abs(a[0] - .5) < 1e-10 && Math.abs(b[0] - .5) < 1e-10).length, 2);
});

test('outline mode retains holes and skips edges introduced by the crop', () => {
  const outer = [[.1, 0], [.8, 0], [.8, .9], [.1, .9], [.1, 0]];
  const settings = { pattern: 'outline' };
  assert.deepEqual(hatchAreas([[outer, hole]], frame, settings), [
    [[.8, 0], [.8, .9], [.1, .9], [.1, 0]], hole
  ]);
  assert.deepEqual(hatchAreas([[square]], frame, settings), []);
});

test('lifts roof hatches to the roof surface and leaves the courtyard open', () => {
  const roofs = [{ footprint: [square, hole], height: 2 }];
  const settings = { width: 100, height: 100, spacing: 20, angle: 0, pattern: 'parallel' };
  const locate = (x, y) => ({ east: x, south: y });
  const positions = buildingRoofHatches(roofs, frame, settings, locate);
  const middle = [];
  for (let i = 0; i < positions.length; i += 6) {
    assert.ok(positions[i + 1] > 2 && positions[i + 1] < 2.001);
    assert.equal(positions[i + 1], positions[i + 4]);
    if (positions[i + 2] === .5) middle.push([positions[i], positions[i + 3]].map(value => value.toFixed(1)));
  }
  assert.deepEqual(middle, [['0.0', '0.3'], ['0.7', '1.0']]);
  assert.equal(buildingRoofHatches(roofs, frame, { ...settings, pattern: 'outline' }, locate).length, 0);
});
