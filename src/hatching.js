export const hatchLayers = ['parks', 'woodland'];

// Sweep parallel lines across the polygons in paper space, using even–odd
// crossings to leave holes open. Return world coordinates for both previews.
export function hatchAreas(areas, frame, { width, height, spacing, angle }) {
  const [west, north, east, south] = frame;
  const dx = east - west, dy = south - north;
  const radians = angle * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
  const paths = [];
  function hatchPoint([x, y]) {
    const px = (x - west) * width / dx, py = (y - north) * height / dy;
    return [px * c + py * s, -px * s + py * c];
  }
  function worldPoint(u, v) {
    return [west + (u * c - v * s) * dx / width, north + (u * s + v * c) * dy / height];
  }
  for (const polygon of areas) {
    const rows = new Map();
    for (const ring of polygon) {
      let [u, v] = hatchPoint(ring.at(-1));
      for (const point of ring) {
        const [nextU, nextV] = hatchPoint(point);
        const first = Math.ceil(Math.min(v, nextV) / spacing - .5);
        const end = Math.ceil(Math.max(v, nextV) / spacing - .5);
        for (let row = first; row < end; row++) {
          const offset = (row + .5) * spacing;
          const intersection = u + (nextU - u) * (offset - v) / (nextV - v);
          if (!rows.has(row)) rows.set(row, []);
          rows.get(row).push(intersection);
        }
        u = nextU;
        v = nextV;
      }
    }
    for (const [row, intersections] of rows) {
      intersections.sort((a, b) => a - b);
      const offset = (row + .5) * spacing;
      for (let i = 1; i < intersections.length; i += 2) {
        if (intersections[i] - intersections[i - 1] < 1e-7) continue;
        paths.push([worldPoint(intersections[i - 1], offset), worldPoint(intersections[i], offset)]);
      }
    }
  }
  return paths;
}
