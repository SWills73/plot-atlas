// Camera-space clipping and occlusion for the orthographic terrain camera.
// Smaller projected Z is closer to the camera, as in the preview depth test.
const depthTolerance = 2e-6;
const intersectionTolerance = 1e-10;

function project(positions, matrix, offset = 0) {
  const output = new Float64Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1] + offset, z = positions[i + 2];
    output[i] = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    output[i + 1] = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    output[i + 2] = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
  }
  return output;
}

function triangleGrid(surfaces, matrix) {
  const side = 192;
  const cells = Array.from({ length: side * side }, () => []);
  const cell = value => Math.max(0, Math.min(side - 1, Math.floor((value + 1) * side / 2)));
  let id = 0;
  for (const { positions, indices } of surfaces) {
    const points = project(positions, matrix);
    const count = indices ? indices.length : points.length / 3;
    for (let i = 0; i < count; i += 3) {
      let a = (indices ? indices[i] : i) * 3;
      let b = (indices ? indices[i + 1] : i + 1) * 3;
      let c = (indices ? indices[i + 2] : i + 2) * 3;
      const determinant = (points[b] - points[a]) * (points[c + 1] - points[a + 1])
        - (points[b + 1] - points[a + 1]) * (points[c] - points[a]);
      if (Math.abs(determinant) < 1e-13) continue;
      if (determinant < 0) [b, c] = [c, b];
      const left = Math.min(points[a], points[b], points[c]), right = Math.max(points[a], points[b], points[c]);
      const top = Math.min(points[a + 1], points[b + 1], points[c + 1]), bottom = Math.max(points[a + 1], points[b + 1], points[c + 1]);
      const minZ = Math.min(points[a + 2], points[b + 2], points[c + 2]);
      const maxZ = Math.max(points[a + 2], points[b + 2], points[c + 2]);
      if (left > 1 || right < -1 || top > 1 || bottom < -1 || minZ > 1 || maxZ < -1) continue;
      const triangle = { id: id++, points, a, b, c, left, right, top, bottom, minZ, area: Math.abs(determinant) };
      for (let row = cell(top); row <= cell(bottom); row++) {
        for (let col = cell(left); col <= cell(right); col++) cells[row * side + col].push(triangle);
      }
    }
  }
  return { cells, cell, side, stamps: new Int32Array(id) };
}

// Intersect the parameter interval with f(t) >= 0 for a linear f.
function restrict(interval, start, delta) {
  if (delta > 0) interval[0] = Math.max(interval[0], -start / delta);
  else if (delta < 0) interval[1] = Math.min(interval[1], -start / delta);
  else if (start < 0) return false;
  return interval[1] - interval[0] > intersectionTolerance;
}

function overlap(triangle, x, y, z, dx, dy, dz, span, interval) {
  const { points: p, a, b, c, area } = triangle;
  const abx = p[b] - p[a], aby = p[b + 1] - p[a + 1];
  const acx = p[c] - p[a], acy = p[c + 1] - p[a + 1];
  const u = (acy * (x - p[a]) - acx * (y - p[a + 1])) / area;
  const v = (abx * (y - p[a + 1]) - aby * (x - p[a])) / area;
  const du = (acy * dx - acx * dy) / area, dv = (abx * dy - aby * dx) / area;
  interval[0] = span[0];
  interval[1] = span[1];
  if (!restrict(interval, u, du) || !restrict(interval, v, dv) || !restrict(interval, 1 - u - v, -du - dv)) return false;
  const bz = p[b + 2] - p[a + 2], cz = p[c + 2] - p[a + 2];
  const surfaceZ = p[a + 2] + u * bz + v * cz, slope = du * bz + dv * cz;
  return restrict(interval, surfaceZ + 1, slope)
    && restrict(interval, z - surfaceZ - depthTolerance, dz - slope);
}

function stitchedPaths(segments) {
  const nodes = new Map();
  function node(point) {
    const key = point.join(' ');
    if (!nodes.has(key)) nodes.set(key, { key, edges: new Set() });
    return nodes.get(key);
  }
  for (const [a, b] of segments) {
    const start = node(a), end = node(b);
    if (start === end) continue;
    start.edges.add(end);
    end.edges.add(start);
  }
  const paths = [];
  function walk(start, next) {
    const points = [start.key];
    let previous = start;
    while (next) {
      previous.edges.delete(next);
      next.edges.delete(previous);
      points.push(next.key);
      if (next === start || next.degree !== 2) break;
      previous = next;
      [next] = next.edges;
    }
    paths.push(`M${points.join('L')}`);
  }
  for (const point of nodes.values()) point.degree = point.edges.size;
  for (const point of nodes.values()) {
    if (point.degree !== 2) for (const next of point.edges) walk(point, next);
  }
  for (const point of nodes.values()) {
    if (point.edges.size) walk(point, point.edges.values().next().value);
  }
  return paths;
}

export function projectPlot({ matrix, surfaces, lines, aspect, width, height }, progress = () => {}) {
  const { cells, cell, side, stamps } = triangleGrid(surfaces, matrix);
  const scale = Math.min(width / aspect, height) / 2;
  const output = {};
  let stamp = 0;
  for (const { layer, positions, offset } of lines) {
    progress(layer);
    const points = project(positions, matrix, offset), visible = [];
    const quantize = (x, y) => [(width / 2 + x * scale * aspect).toFixed(2), (height / 2 - y * scale).toFixed(2)];
    for (let i = 0; i < points.length; i += 6) {
      const x = points[i], y = points[i + 1], z = points[i + 2];
      const dx = points[i + 3] - x, dy = points[i + 4] - y, dz = points[i + 5] - z;
      const span = [0, 1];
      if (Math.hypot(dx, dy) * scale < .0001 || !restrict(span, 1 + x, dx) || !restrict(span, 1 - x, -dx)
        || !restrict(span, 1 + y, dy) || !restrict(span, 1 - y, -dy)
        || !restrict(span, 1 + z, dz) || !restrict(span, 1 - z, -dz)) continue;
      const [start, end] = span;
      const minX = Math.min(x + dx * start, x + dx * end), maxX = Math.max(x + dx * start, x + dx * end);
      const minY = Math.min(y + dy * start, y + dy * end), maxY = Math.max(y + dy * start, y + dy * end);
      const maxZ = Math.max(z + dz * start, z + dz * end);
      const hidden = [], interval = [0, 0];
      let fullyHidden = false;
      stamp++;
      for (let row = cell(minY); row <= cell(maxY) && !fullyHidden; row++) {
        for (let col = cell(minX); col <= cell(maxX) && !fullyHidden; col++) {
          for (const triangle of cells[row * side + col]) {
            if (stamps[triangle.id] === stamp) continue;
            stamps[triangle.id] = stamp;
            if (triangle.left > maxX || triangle.right < minX || triangle.top > maxY || triangle.bottom < minY || triangle.minZ >= maxZ) continue;
            if (!overlap(triangle, x, y, z, dx, dy, dz, span, interval)) continue;
            if (interval[0] <= start && interval[1] >= end) {
              fullyHidden = true;
              break;
            }
            hidden.push(interval.slice());
          }
        }
      }
      if (fullyHidden) continue;
      hidden.sort((a, b) => a[0] - b[0]);
      let cursor = start;
      function emit(to) {
        if (to - cursor > intersectionTolerance) {
          visible.push([quantize(x + dx * cursor, y + dy * cursor), quantize(x + dx * to, y + dy * to)]);
        }
      }
      for (const [from, to] of hidden) {
        emit(from);
        cursor = Math.max(cursor, to);
      }
      emit(end);
    }
    output[layer] = stitchedPaths(visible);
  }
  return output;
}
