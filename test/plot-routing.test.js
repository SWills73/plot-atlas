import assert from 'node:assert/strict';
import test from 'node:test';
import { projectPlot } from '../src/plot-visibility.js';
import { routePlotSegments } from '../src/plot-routing.js';

const vertex = (x, y) => ({ key: `${x},${y}`, point: [x, y] });
const edge = (a, b) => [vertex(...a), vertex(...b)];

test('joins a branching network into two strokes without retracing edges', () => {
  const junction = [5, 5];
  const tips = [[5, 2], [5, 8], [2, 5], [8, 5]];
  const paths = routePlotSegments(tips.map(tip => edge(junction, tip)));
  assert.equal(paths.length, 2);
  for (const path of paths) {
    const points = path.slice(1).split('L');
    assert.equal(points.length, 3);
    assert.equal(points[1], '5.00 5.00');
  }
  const ends = paths.flatMap(path => {
    const points = path.slice(1).split('L');
    return [points[0], points[2]];
  });
  assert.deepEqual(new Set(ends), new Set(tips.map(point => point.map(n => n.toFixed(2)).join(' '))));
});

test('orders and reverses disconnected strokes from the near end', () => {
  const paths = routePlotSegments([edge([101, 0], [100, 0]), edge([3, 0], [2, 0]), edge([20, 0], [21, 0])]);
  assert.deepEqual(paths, ['M2.00 0.00L3.00 0.00', 'M20.00 0.00L21.00 0.00', 'M100.00 0.00L101.00 0.00']);
});

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function project(surfaces, positions) {
  return projectPlot({ matrix: identity, aspect: 1, width: 100, height: 100,
    surfaces, lines: [{ layer: 'streets', positions }] }).streets;
}

test('keeps a hidden gap as two strokes even when its ends round to the same SVG point', () => {
  const positions = [-.00003, -.3, 0, .00003, -.3, 0, .00003, .3, 0, -.00003, .3, 0];
  const strokes = project([{ positions, indices: [0, 1, 2, 0, 2, 3] }], [-.5, 0, .5, .5, 0, .5]);
  assert.deepEqual(strokes, ['M25.00 50.00L50.00 50.00', 'M50.00 50.00L75.00 50.00']);
});

test('does not connect unrelated endpoints that overlap in the projection', () => {
  const strokes = project([], [-.5, 0, 0, 0, 0, 0, 0, 0, .3, .5, 0, .3]);
  assert.equal(strokes.length, 2);
});

test('keeps a camera-facing label whole after its anchor is selected', () => {
  const blocker = { positions: [-.25, -.25, 0, .25, -.25, 0, .25, .25, 0, -.25, .25, 0], indices: [0, 1, 2, 0, 2, 3] };
  const positions = [-.5, 0, .5, .5, 0, .5];
  const { places, streets } = projectPlot({ matrix: identity, aspect: 1, width: 100, height: 100,
    surfaces: [blocker], lines: [{ layer: 'places', positions, overlay: true }, { layer: 'streets', positions }] });
  assert.equal(places.length, 1);
  assert.deepEqual(places[0].slice(1).split('L').sort(), ['25.00 50.00', '75.00 50.00']);
  assert.equal(streets.length, 2);
});
