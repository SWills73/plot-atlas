import { credit } from './geography.js';
import { contourLayers } from './contours.js';

export const inks = { parks: '#658241', woodland: '#2c684f', grassland: '#88702f', wetlands: '#357b76', streets: '#21332f', railways: '#943b4c', trails: '#526b32', water: '#287b9a', buildings: '#635268', 'contours-minor': '#896344', 'contours-major': '#896344', summits: '#a14a32', places: '#30343d' };
export const layerLabels = { parks: 'Parks', woodland: 'Woodland', grassland: 'Grassland', wetlands: 'Wetlands', streets: 'Streets', railways: 'Railways', trails: 'Trails', water: 'Water', buildings: 'Buildings', 'contours-minor': 'Minor contours', 'contours-major': 'Major contours', summits: 'Summit markers', places: 'Place names' };
const svgNS = 'http://www.w3.org/2000/svg';
const inkscape = 'http://www.inkscape.org/namespaces/inkscape';

function element(name, attributes = {}) {
  const node = document.createElementNS(svgNS, name);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

export function plotPaths(drawing, width, height) {
  const [left, top, right, bottom] = drawing.frame;
  return Object.fromEntries(Object.keys(inks).map(layer => {
    const seen = new Set(), paths = [];
    for (const line of drawing[layer] ?? drawing.contours?.[layer] ?? []) {
      const points = [];
      for (const [x, y] of line) {
        const point = [
          Math.min(width, Math.max(0, (x - left) * width / (right - left))).toFixed(2),
          Math.min(height, Math.max(0, (y - top) * height / (bottom - top))).toFixed(2)
        ].join(' ');
        if (point !== points.at(-1)) points.push(point);
      }
      if (points.length < 2) continue;
      const forward = points.join('L'), reverse = points.slice().reverse().join('L');
      const key = forward < reverse ? forward : reverse;
      if (seen.has(key)) continue;
      seen.add(key);
      paths.push(`M${forward}`);
    }
    paths.sort();
    return [layer, paths];
  }));
}

export function makeSvg(paths, { width, height, pen, penWidths = {}, colors = inks, projected = false }, layers) {
  const svg = element('svg', { width: `${width}mm`, height: `${height}mm`, viewBox: `0 0 ${width} ${height}`, role: 'img', 'aria-label': projected ? 'Plot Atlas 3D view drawing' : 'Plot Atlas map drawing' });
  svg.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:inkscape', inkscape);
  const metadata = element('metadata');
  metadata.textContent = `${credit} · https://www.openstreetmap.org/copyright · https://openmaptiles.org/ · https://openfreemap.org/`;
  if (projected || layers.some(layer => contourLayers.includes(layer))) metadata.textContent += ' · Mapzen Terrain Tiles · https://github.com/tilezen/joerd/blob/master/docs/attribution.md';
  svg.append(metadata);
  for (const layer of layers) {
    const strokeWidth = penWidths[layer] ?? (layer === 'contours-major' ? pen * 2 : pen);
    const group = element('g', { id: layer, fill: 'none', stroke: colors[layer], 'stroke-width': strokeWidth, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    group.setAttributeNS(inkscape, 'inkscape:groupmode', 'layer');
    group.setAttributeNS(inkscape, 'inkscape:label', layerLabels[layer]);
    if (projected) {
      // Keep separate pen strokes as SVG subpaths while keeping dense exports compact.
      for (let i = 0; i < paths[layer].length; i += 32) {
        group.append(element('path', { d: paths[layer].slice(i, i + 32).join('') }));
      }
    } else {
      for (const path of paths[layer]) group.append(element('path', { d: path }));
    }
    svg.append(group);
  }
  return svg;
}
