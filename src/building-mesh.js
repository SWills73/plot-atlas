import { BufferGeometry, Float32BufferAttribute, Mesh, MeshLambertMaterial, DoubleSide, ShapeUtils, Vector2, Color } from 'three';
import polygons from 'polygon-clipping';
import { hatchAreas } from './hatching.js';

const defaultHeight = 5;
const edgeTolerance = 1e-12;

export function buildingHeights({ render_height: rawHeight, render_min_height: rawBase }) {
  const height = Number(rawHeight), base = Number(rawBase);
  const validHeight = Number.isFinite(height) && height > 0 && height <= 3000;
  const bottom = Number.isFinite(base) && base > 0 && base < (validHeight ? height : 3000) ? base : 0;
  return { bottom, top: validHeight ? height : bottom + defaultHeight, fallback: !validHeight || height === defaultHeight };
}

export function clippedPolygons(rings, crop) {
  const [left, top, right, bottom] = crop;
  if (rings[0].every(([x, y]) => x >= left && x <= right && y >= top && y <= bottom)) return [rings];
  return polygons.intersection(rings, [[[left, top], [right, top], [right, bottom], [left, bottom], [left, top]]]);
}

export function buildBuildingMesh(volumes, frame, localPoint, elevationUnits) {
  const positions = { mapped: [], fallback: [] };
  const edges = [];
  const roofs = [];
  let peak = 0;
  for (const volume of volumes) {
    if (volume.hide3d) continue;
    const { bottom, top, fallback } = buildingHeights(volume);
    const vertices = positions[fallback ? 'fallback' : 'mapped'];
    // A common reference for all pieces of the buffered footprint keeps
    // roofs level. Grounded walls follow terrain down along the perimeter.
    const datum = volume.rings[0].reduce((highest, [x, y]) => Math.max(highest, localPoint(x, y).ground), 0);
    const roof = datum + top * elevationUnits;
    for (const footprint of clippedPolygons(volume.rings, volume.crop)) {
      const rings = footprint.map(ring => ring.slice(0, -1).map(([x, y]) => ({
        x, y, ...localPoint(x, y)
      })));
      const [outline, ...holes] = rings.map(ring => ring.map(({ east, south }) => new Vector2(east, south)));
      const faces = ShapeUtils.triangulateShape(outline, holes);
      if (!faces.length) continue;
      roofs.push({ footprint, height: roof });
      peak = Math.max(peak, roof);
      const flat = rings.flat();
      const push = (point, y) => vertices.push(point.east, y, point.south);
      const floor = point => bottom ? datum + bottom * elevationUnits : point.ground;
      for (const [a, b, c] of faces) {
        push(flat[a], roof); push(flat[c], roof); push(flat[b], roof);
        if (bottom) { push(flat[a], floor(flat[a])); push(flat[b], floor(flat[b])); push(flat[c], floor(flat[c])); }
      }
      for (const ring of rings) {
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], b = ring[(i + 1) % ring.length];
          // Interior tile cuts are roof joins, not building walls.
          const seam = volume.crop.some((edge, side) => {
            const axis = side % 2 === 0 ? 'x' : 'y';
            return Math.abs(edge - frame[side]) > edgeTolerance
              && Math.abs(a[axis] - edge) <= edgeTolerance && Math.abs(b[axis] - edge) <= edgeTolerance;
          });
          if (seam) continue;
          edges.push(a.east, roof, a.south, b.east, roof, b.south);
          edges.push(a.east, floor(a), a.south, a.east, roof, a.south);
          if (bottom) edges.push(a.east, floor(a), a.south, b.east, floor(b), b.south);
          push(a, floor(a)); push(b, floor(b)); push(b, roof);
          push(a, floor(a)); push(b, roof); push(a, roof);
        }
      }
    }
  }
  const meshes = {};
  for (const [kind, vertices] of Object.entries(positions)) {
    if (!vertices.length) continue;
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
    geometry.computeVertexNormals();
    meshes[kind] = new Mesh(geometry, new MeshLambertMaterial({ side: DoubleSide }));
  }
  return { meshes, peak, roofs, edges: new Float32Array(edges) };
}

export function buildingRoofHatches(roofs, frame, settings, localPoint) {
  if (settings.pattern === 'outline') return new Float32Array();
  const positions = [];
  for (const { footprint, height } of roofs) {
    for (const line of hatchAreas([footprint], frame, settings)) {
      for (const [x, y] of line) {
        const { east, south } = localPoint(x, y);
        positions.push(east, height + .00004, south);
      }
    }
  }
  return new Float32Array(positions);
}

export function buildingColors(ink) {
  return { mapped: new Color(ink), fallback: new Color(ink).lerp(new Color('#fff6e8'), .52) };
}
