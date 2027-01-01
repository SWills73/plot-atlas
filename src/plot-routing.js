// Each connected component needs one stroke if all its degrees are even,
// otherwise one stroke per pair of odd vertices. A virtual hub turns the
// odd vertices into Euler circuits without adding any drawable edges.
function joinSegments(segments) {
  const nodes = new Map();
  const hub = { neighbors: new Set() };
  function node({ key, point }) {
    if (!nodes.has(key)) nodes.set(key, { point, neighbors: new Set() });
    return nodes.get(key);
  }
  for (const [start, end] of segments) {
    const a = node(start), b = node(end);
    if (a === b) continue;
    a.neighbors.add(b);
    b.neighbors.add(a);
  }
  for (const item of nodes.values()) {
    if (item.neighbors.size % 2) {
      item.neighbors.add(hub);
      hub.neighbors.add(item);
    }
  }
  const paths = [];
  function walk(start) {
    const stack = [start];
    let stroke = [];
    while (stack.length) {
      const current = stack.at(-1);
      if (current.neighbors.size) {
        const next = current.neighbors.values().next().value;
        current.neighbors.delete(next);
        next.neighbors.delete(current);
        stack.push(next);
      } else {
        stack.pop();
        if (current === hub) {
          if (stroke.length > 1) paths.push(stroke);
          stroke = [];
        } else {
          stroke.push(current.point);
        }
      }
    }
    if (stroke.length > 1) paths.push(stroke);
  }
  if (hub.neighbors.size) walk(hub);
  for (const item of nodes.values()) if (item.neighbors.size) walk(item);
  return paths;
}

function orderPaths(paths) {
  if (paths.length < 2) return paths;
  const endpoints = paths.flatMap(path => {
    const first = { point: path[0], path, active: true, reverse: false };
    if (path[0] === path.at(-1)) return [first];
    const last = { point: path.at(-1), path, active: true, reverse: true, other: first };
    first.other = last;
    return [first, last];
  });
  function tree(points, axis = 0, parent = null) {
    if (!points.length) return null;
    points.sort((a, b) => a.point[axis] - b.point[axis]);
    const midpoint = points.length >> 1, item = points[midpoint];
    item.axis = axis;
    item.parent = parent;
    item.remaining = points.length;
    item.left = tree(points.slice(0, midpoint), 1 - axis, item);
    item.right = tree(points.slice(midpoint + 1), 1 - axis, item);
    return item;
  }
  const root = tree(endpoints);
  function remove(item) {
    item.active = false;
    for (let cursor = item; cursor; cursor = cursor.parent) cursor.remaining--;
  }
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const ordered = [];
  let position = [0, 0], travel = 0, originalTravel = 0, originalPosition = position;
  for (const path of paths) {
    let nearest, best = Infinity;
    function search(item) {
      if (!item?.remaining || best === 0) return;
      const dx = position[0] - item.point[0], dy = position[1] - item.point[1];
      const split = item.axis ? dy : dx;
      if (item.active) {
        const squared = dx * dx + dy * dy;
        if (squared < best) { best = squared; nearest = item; }
      }
      search(split < 0 ? item.left : item.right);
      if (split * split < best) search(split < 0 ? item.right : item.left);
    }
    search(root);
    const stroke = nearest.reverse ? nearest.path.slice().reverse() : nearest.path;
    ordered.push(stroke);
    travel += Math.sqrt(best);
    position = stroke.at(-1);
    remove(nearest);
    if (nearest.other) remove(nearest.other);
    originalTravel += distance(originalPosition, path[0]);
    originalPosition = path.at(-1);
  }
  return travel <= originalTravel ? ordered : paths;
}

export function routePlotSegments(segments) {
  return orderPaths(joinSegments(segments)).map(stroke => {
    const points = [];
    for (const [x, y] of stroke) {
      const key = `${x.toFixed(2)} ${y.toFixed(2)}`;
      if (key !== points.at(-1)) points.push(key);
    }
    return points.length > 1 ? `M${points.join('L')}` : '';
  }).filter(Boolean);
}
