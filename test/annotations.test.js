import assert from 'node:assert/strict';
import test from 'node:test';
import { strokeLettering } from '../src/stroke-lettering.js';
import { layoutAnnotations } from '../src/annotations.js';

test('lettering uses centerline paths with accents and a Latin fallback', () => {
  const accented = strokeLettering(['ÉTÉ'], 2.8);
  assert.ok(accented.top < 0);
  assert.ok(accented.paths.every(path => path.length >= 2));
  assert.deepEqual(strokeLettering(['東京', 'Tokyo'], 2.8), strokeLettering(['Tokyo'], 2.8));
  assert.equal(strokeLettering(['東京'], 2.8), null);
});

test('keeps summit marks and place lettering in separate in-frame strokes', () => {
  const data = {
    summits: [{ point: [18,24], names: ['Mönch'], elevation: 4107, rank: 1 }],
    places: [{ point: [80,68], names: ['Wengen'], rank: 1 }]
  };
  const layout = layoutAnnotations(data, 100, 100, point => point);
  assert.deepEqual(layout.summits[0].strokes[0], [[18,22.6],[19.3,25],[16.7,25],[18,22.6]]);
  assert.ok(layout.summits[0].strokes.length > 4);
  assert.ok(layout.places[0].strokes.length > 4);
  for (const layer of Object.values(layout)) {
    assert.ok(layer.flatMap(item => item.strokes).flat().every(point => point.every(value => value > 0 && value < 100)));
  }
});
