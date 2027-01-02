import { VectorTile, classifyRings } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import polygons from 'polygon-clipping';
import { landHatchLayers } from './hatching.js';

export const tileJSON = 'https://tiles.openfreemap.org/planet/latest';
export const credit = '© OpenStreetMap contributors · OpenMapTiles · OpenFreeMap';
const roadClasses = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'living_street', 'residential', 'unclassified']);
const railClasses = new Set(['rail', 'transit', 'narrow_gauge', 'preserved', 'funicular', 'subway', 'light_rail', 'monorail', 'tram']);
const trailClasses = new Set(['path', 'track', 'pedestrian', 'footway', 'cycleway', 'steps', 'bridleway']);
const circumference = 40075017;
const greenTileLayers = new Set(['park', 'landcover', 'landuse']);
const pointLayers = { mountain_peak: 'summits', place: 'places' };

const grassTypes = new Set(['grass', 'grassland', 'meadow']);
const wetlandTypes = new Set(['wetland', 'bog', 'fen', 'marsh', 'mangrove', 'reedbed', 'saltmarsh', 'swamp', 'tidalflat', 'wet_meadow']);

function greenPenLayer(layer, { class: kind, subclass }) {
  if (layer === 'park' || kind === 'park' || subclass === 'park') return 'parks';
  if (kind === 'wood' || kind === 'forest' || subclass === 'wood' || subclass === 'forest') return 'woodland';
  if (wetlandTypes.has(kind) || wetlandTypes.has(subclass)) return 'wetlands';
  if (grassTypes.has(subclass || kind)) return 'grassland';
  return null;
}

function rectangle([left, top, right, bottom]) {
  return [[[left, top], [right, top], [right, bottom], [left, bottom], [left, top]]];
}

const snap = value => Math.round(value * 1e12) / 1e12;

export function transportationPenLayer({ class: kind, subclass }) {
  if (subclass === 'platform' || subclass === 'corridor') return null;
  if (railClasses.has(kind) || railClasses.has(subclass)) return 'railways';
  if (trailClasses.has(kind) || trailClasses.has(subclass)) return 'trails';
  return roadClasses.has(kind) ? 'streets' : null;
}

export function project(lat, lon) {
  const phi = Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180;
  return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2];
}

export function unproject([x, y]) {
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI, x * 360 - 180];
}

export function frameFor(lat, lon, km, width, height) {
  const [x, y] = project(lat, lon);
  const halfWidth = km * 500 / (circumference * Math.cos(lat * Math.PI / 180));
  const halfHeight = halfWidth * height / width;
  const frame = [x - halfWidth, y - halfHeight, x + halfWidth, y + halfHeight];
  if (frame[1] < 0 || frame[3] > 1) throw new Error('Move the frame farther from the pole.');
  return frame;
}

export function planTiles(frame, maxZoom = 14) {
  for (let z = Math.min(14, maxZoom); z >= 0; z--) {
    const n = 2 ** z;
    const firstX = Math.floor(frame[0] * n), lastX = Math.ceil(frame[2] * n) - 1;
    const firstY = Math.floor(frame[1] * n), lastY = Math.ceil(frame[3] * n) - 1;
    if ((lastX - firstX + 1) * (lastY - firstY + 1) > 24) continue;
    const tiles = [];
    for (let x = firstX; x <= lastX; x++) {
      for (let y = firstY; y <= lastY; y++) tiles.push({ z, x, y, wrappedX: ((x % n) + n) % n });
    }
    return tiles;
  }
  throw new Error('Choose a smaller map area.');
}

// Clip each segment and reconnect adjacent visible pieces without bridging gaps.
export function clipLine(points, [left, top, right, bottom]) {
  const runs = [];
  let run;
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i - 1], [endX, endY] = points[i];
    const dx = endX - x, dy = endY - y;
    let start = 0, end = 1;
    for (const [p, q] of [[-dx, x - left], [dx, right - x], [-dy, y - top], [dy, bottom - y]]) {
      if (p < 0) start = Math.max(start, q / p);
      else if (p > 0) end = Math.min(end, q / p);
      else if (q < 0) end = -1;
    }
    if (start >= end || (dx === 0 && dy === 0)) {
      run = null;
      continue;
    }
    const a = [x + dx * start, y + dy * start], b = [x + dx * end, y + dy * end];
    if (!run || start > 0) runs.push(run = [a]);
    run.push(b);
    if (end < 1) run = null;
  }
  return runs;
}

function tileOutlines(bytes, { z, x, y }, frame) {
  const n = 2 ** z;
  const layers = new VectorTile(new Pbf(bytes)).layers;
  const core = [x / n, y / n, (x + 1) / n, (y + 1) / n];
  const crop = [Math.max(core[0], frame[0]), Math.max(core[1], frame[1]), Math.min(core[2], frame[2]), Math.min(core[3], frame[3])];
  const tileBox = rectangle(core.map(snap)), cropBox = rectangle(crop.map(snap));
  const paths = { streets: [], railways: [], trails: [], water: [], buildings: [] };
  const greenAreas = Object.fromEntries(landHatchLayers.map(layer => [layer, []]));
  const annotations = { summits: [], places: [] };
  const buildingVolumes = [], bodies = [];
  for (const layerName of ['transportation', 'waterway', 'water', 'building', ...greenTileLayers, ...Object.keys(pointLayers)]) {
    const layer = layers[layerName];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      if (Object.hasOwn(pointLayers, layerName)) {
        const { class: kind, ele, rank } = feature.properties;
        if (feature.type !== 1 || (layerName === 'mountain_peak' && kind !== 'peak' && kind !== 'volcano')) continue;
        const names = ['name', 'name:latin', 'name_en', 'name:en', 'name_int']
          .map(key => feature.properties[key]).filter(value => typeof value === 'string' && value.trim());
        for (const [point] of feature.loadGeometry()) {
          const px = (x + point.x / feature.extent) / n, py = (y + point.y / feature.extent) / n;
          if (px >= crop[0] && px < crop[2] && py >= crop[1] && py < crop[3]) {
            annotations[pointLayers[layerName]].push({ point: [px, py], names, rank: Number(rank), elevation: ele == null ? NaN : Number(ele) });
          }
        }
        continue;
      }
      if (greenTileLayers.has(layerName)) {
        const penLayer = greenPenLayer(layerName, feature.properties);
        if (penLayer && feature.type === 3) {
          const parts = classifyRings(feature.loadGeometry()).map(polygon => polygon.map(ring =>
            ring.map(point => [snap((x + point.x / feature.extent) / n), snap((y + point.y / feature.extent) / n)])));
          for (const polygon of polygons.intersection(parts, cropBox)) greenAreas[penLayer].push(polygon);
        }
        continue;
      }
      if (layerName === 'building' && feature.type === 3) {
        const rings = feature.loadGeometry();
        const worldRings = new Map();
        for (const ring of rings) {
          const points = ring.map(p => [(x + p.x / feature.extent) / n, (y + p.y / feature.extent) / n]);
          worldRings.set(ring, points);
          for (const piece of clipLine(points, crop)) paths.buildings.push(piece);
        }
        const { render_height, render_min_height, hide_3d } = feature.properties;
        const hide3d = [true, 1, 'true', '1'].includes(hide_3d);
        for (const polygon of classifyRings(rings)) {
          const outline = worldRings.get(polygon[0]);
          const overlaps = crop.every((edge, side) => outline.some(point =>
            side < 2 ? point[side] >= edge : point[side - 2] <= edge));
          if (overlaps) buildingVolumes.push({ rings: polygon.map(ring => worldRings.get(ring)), crop, render_height, render_min_height, hide3d });
        }
      } else if (feature.type === 2 && layerName !== 'building') {
        const penLayer = layerName === 'transportation' ? transportationPenLayer(feature.properties) : 'water';
        if (!penLayer) continue;
        for (const line of feature.loadGeometry()) {
          const points = line.map(p => [(x + p.x / feature.extent) / n, (y + p.y / feature.extent) / n]);
          for (const piece of clipLine(points, crop)) paths[penLayer].push(piece);
        }
      } else if (layerName === 'water' && feature.type === 3) {
        const geometry = feature.toGeoJSON(x, y, z).geometry;
        const shapes = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
        const projected = shapes.map(shape => shape.map(ring => ring.map(([lon, lat]) => project(lat, lon).map(snap))));
        const clipped = polygons.intersection(projected, tileBox);
        for (const shape of clipped) bodies.push(shape);
      }
    }
  }
  return { paths, buildingVolumes, bodies, greenAreas, annotations };
}

async function read(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Map provider returned HTTP ${response.status}. Try again or choose a smaller area.`);
  return response;
}

export async function loadGeography(frame, signal, progress = () => {}) {
  const metadata = await (await read(tileJSON, signal)).json();
  const template = metadata.tiles?.[0];
  if (!template?.startsWith('https://tiles.openfreemap.org/') || !['{x}', '{y}', '{z}'].every(token => template.includes(token))) {
    throw new Error('The map provider did not return a usable tile address.');
  }
  const tiles = planTiles(frame, metadata.maxzoom ?? 14);
  const paths = { streets: [], railways: [], trails: [], water: [], buildings: [] };
  const greenAreas = Object.fromEntries(landHatchLayers.map(layer => [layer, []]));
  const annotations = { summits: [], places: [] };
  const buildingVolumes = [], bodies = [];
  let next = 0, completed = 0;
  await Promise.all(Array.from({ length: Math.min(4, tiles.length) }, async () => {
    while (next < tiles.length) {
      const tile = tiles[next++];
      const url = template.replace('{z}', tile.z).replace('{x}', tile.wrappedX).replace('{y}', tile.y);
      const bytes = new Uint8Array(await (await read(url, signal)).arrayBuffer());
      const result = tileOutlines(bytes, tile, frame);
      for (const [layer, lines] of Object.entries(result.paths)) {
        for (const line of lines) paths[layer].push(line);
      }
      for (const volume of result.buildingVolumes) buildingVolumes.push(volume);
      for (const polygon of result.bodies) bodies.push(polygon);
      for (const [layer, shapes] of Object.entries(result.greenAreas)) {
        for (const shape of shapes) greenAreas[layer].push(shape);
      }
      for (const [layer, items] of Object.entries(result.annotations)) {
        for (const item of items) annotations[layer].push(item);
      }
      progress(++completed, tiles.length);
    }
  }));
  // Join water across tile edges before drawing outlines. Tile boundaries
  // on the outside of the tile plan are artificial and should not plot.
  const mergedWater = bodies.length ? polygons.union(bodies) : [];
  if (mergedWater.length) {
    const n = 2 ** tiles[0].z;
    const extent = [
      Math.floor(frame[0] * n) / n, Math.floor(frame[1] * n) / n,
      Math.ceil(frame[2] * n) / n, Math.ceil(frame[3] * n) / n
    ];
    for (const shape of mergedWater) {
      for (const ring of shape) {
        const inside = extent.map((v, i) => v + (i < 2 ? 2e-12 : -2e-12));
        for (const piece of clipLine(ring, inside)) {
          for (const line of clipLine(piece, frame)) paths.water.push(line);
        }
      }
    }
  }
  for (const [layer, shapes] of Object.entries(greenAreas)) {
    if (!shapes.length) continue;
    const merged = polygons.union(shapes);
    greenAreas[layer] = mergedWater.length ? polygons.difference(merged, mergedWater) : merged;
  }
  const waterAreas = mergedWater.length ? polygons.intersection(mergedWater, rectangle(frame)) : [];
  return { frame, ...paths, waterOutlines: paths.water, waterAreas, buildingOutlines: paths.buildings, buildingVolumes, greenAreas, annotations };
}
