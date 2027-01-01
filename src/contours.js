export const contourLayers = ['contours-minor', 'contours-major'];

// Use the same diagonal as the terrain mesh so the 2D paths also lie on
// the 3D surface, even in cells with a saddle.
export function traceContours(frame, { heights, size }, interval) {
  if (!Number.isFinite(interval) || interval <= 0) throw new Error('Enter a positive contour interval.');
  const first = Math.floor(Math.min(...heights) / interval) + 1;
  const last = Math.ceil(Math.max(...heights) / interval) - 1;
  if (last - first + 1 > 256) throw new Error('Increase the interval to use at most 256 elevation levels.');

  const [west, north, east, south] = frame;
  const dx = (east - west) / (size - 1), dy = (south - north) / (size - 1);
  const vertices = Array.from(heights, (_, i) => [west + (i % size) * dx, north + Math.floor(i / size) * dy]);
  const contours = { 'contours-minor': [], 'contours-major': [] };
  for (let index = first; index <= last; index++) {
    const lines = contours[index % 5 === 0 ? 'contours-major' : 'contours-minor'];
    const level = index * interval;
    const nodes = new Map();
    function crossing(a, b) {
      if ((heights[a] < level) === (heights[b] < level)) return null;
      const end = heights[a] === level ? a : heights[b] === level ? b : null;
      const key = end === null ? `${Math.min(a, b)}:${Math.max(a, b)}` : String(end);
      if (!nodes.has(key)) {
        const t = (level - heights[a]) / (heights[b] - heights[a]);
        const [x, y] = vertices[a], [xx, yy] = vertices[b];
        nodes.set(key, { point: [x + (xx - x) * t, y + (yy - y) * t], links: new Set() });
      }
      return nodes.get(key);
    }
    function triangle(a, b, c) {
      const ends = [crossing(a, b), crossing(b, c), crossing(c, a)].filter(Boolean);
      if (ends.length !== 2 || ends[0] === ends[1]) return;
      ends[0].links.add(ends[1]);
      ends[1].links.add(ends[0]);
    }
    for (let row = 0; row < size - 1; row++) {
      for (let col = 0; col < size - 1; col++) {
        const a = row * size + col;
        triangle(a, a + 1, a + size);
        triangle(a + size + 1, a + size, a + 1);
      }
    }
    const visited = new Map();
    function follow(start, next) {
      const points = [start.point];
      let current = start;
      while (next && !visited.get(current)?.has(next)) {
        if (!visited.has(current)) visited.set(current, new Set());
        if (!visited.has(next)) visited.set(next, new Set());
        visited.get(current).add(next);
        visited.get(next).add(current);
        points.push(next.point);
        const previous = current;
        current = next;
        next = current.links.size === 2 ? [...current.links].find(node => node !== previous) : null;
      }
      if (points.length > 1) lines.push(points);
    }
    for (const node of nodes.values()) {
      if (node.links.size !== 2) for (const next of node.links) follow(node, next);
    }
    for (const node of nodes.values()) {
      for (const next of node.links) follow(node, next);
    }
  }
  return contours;
}
