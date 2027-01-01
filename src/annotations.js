import { strokeLettering } from './stroke-lettering.js';

export const annotationLayers = ['summits', 'places'];

function rank(item) { return Number.isFinite(item.rank) ? item.rank : Infinity; }

export function layoutAnnotations(annotations, width, height, locate, active = annotationLayers) {
  const occupied = [], result = { summits: [], places: [] };
  const inside = ([x0, y0, x1, y1]) => x0 >= .6 && y0 >= .6 && x1 <= width - .6 && y1 <= height - .6;
  const overlaps = ([x0, y0, x1, y1]) => occupied.some(([a, b, c, d]) =>
    x0 < c + 1 && x1 > a - 1 && y0 < d + 1 && y1 > b - 1);
  for (const layer of active) {
    const summit = layer === 'summits';
    const seen = new Set();
    const features = [...annotations[layer]].sort((a, b) =>
      rank(a) - rank(b) || (b.elevation || 0) - (a.elevation || 0)
      || a.point[0] - b.point[0] || a.point[1] - b.point[1]);
    const entries = [];
    for (const feature of features) {
      const anchor = locate(feature.point);
      if (!anchor) continue;
      const [x, y] = anchor;
      const key = `${feature.point.join(',')}:${feature.names[0] || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (summit) {
        const bounds = [x - 1.3, y - 1.4, x + 1.3, y + 1];
        if (!inside(bounds) || overlaps(bounds)) continue;
        occupied.push(bounds);
      }
      entries.push({ feature, anchor });
      if (entries.length === 50) break;
    }
    for (const { feature, anchor } of entries) {
      const [x, y, depth] = anchor;
      const strokes = summit ? [[[x, y - 1.4], [x + 1.3, y + 1], [x - 1.3, y + 1], [x, y - 1.4]]] : [];
      const suffix = summit && Number.isFinite(feature.elevation) ? `${Math.round(feature.elevation)} m` : '';
      const names = feature.names.map(name => [name, suffix].filter(Boolean).join(' '));
      if (suffix) names.push(suffix);
      const text = strokeLettering(names, summit ? 2.1 : 2.8);
      if (text) {
        const centered = x - text.width / 2, right = x + (summit ? 3 : .4), left = x - text.width - 3;
        for (const [px, py] of [[right, y - 1], [left, y - 1], [centered, y + 3.5 - text.top], [centered, y - 4 - text.bottom]]) {
          const box = [px, py + text.top, px + text.width, py + text.bottom];
          if (inside(box) && !overlaps(box)) {
            occupied.push(box);
            for (const stroke of text.paths) strokes.push(stroke.map(([sx, sy]) => [px + sx, py + sy]));
            break;
          }
        }
      }
      if (strokes.length) result[layer].push({ strokes, depth });
    }
  }
  return result;
}

export function flatAnnotations(annotations, [west, north, east, south], { width, height }) {
  const dx = east - west, dy = south - north;
  const placed = layoutAnnotations(annotations, width, height, ([x, y]) =>
    [(x - west) * width / dx, (y - north) * height / dy]);
  return Object.fromEntries(annotationLayers.map(layer => [layer, placed[layer].flatMap(({ strokes }) =>
    strokes.map(stroke => stroke.map(([x, y]) => [west + x * dx / width, north + y * dy / height])))]));
}
