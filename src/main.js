import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { frameFor, loadGeography, unproject } from './geography.js';
import { inks, layerLabels, makeSvg, plotPaths } from './drawing.js';
import { contourLayers, traceContours } from './contours.js';
import { hatchAreas, hatchLayers } from './hatching.js';
import { clippedPolygons } from './building-mesh.js';
import polygons from 'polygon-clipping';
import { flatAnnotations } from './annotations.js';
import { loadElevation } from './elevation.js';
import { openTerrain } from './terrain-view.js';

const byId = id => document.getElementById(id);
const layers = Object.keys(inks);
const areaInputs = ['lat', 'lon', 'area', 'width', 'height'];
let map, rectangle, drawing, paths, generation, search, applied;
let viewKind = 'plot', lastPreview = 'plot', terrain, terrainRequest, elevationRequest;
let terrainExport;
let selectedPlace = 'Amsterdam';
let coordinateLabel = selectedPlace;

function number(id) {
  const input = byId(id);
  if (!input.value || !input.checkValidity()) throw new Error(`Enter a valid ${input.labels[0].textContent.trim().toLowerCase()}.`);
  return input.valueAsNumber;
}

function page() {
  const penWidths = {};
  for (const layer of layers) {
    const input = byId(`pen-${layer}`);
    if (input.value && input.checkValidity()) penWidths[layer] = input.valueAsNumber;
  }
  return {
    width: number('width'), height: number('height'), pen: number('pen'),
    penWidths,
    colors: Object.fromEntries(layers.map(layer => [layer, byId(`color-${layer}`).value]))
  };
}

function showInspector(panel) {
  for (const name of ['layer', 'map']) {
    byId(`${name}-inspector`).hidden = name !== panel;
    byId(`inspect-${name}`).setAttribute('aria-pressed', String(name === panel));
  }
}

function selectLayer(layer) {
  for (const button of document.querySelectorAll('[data-select-layer]')) {
    button.setAttribute('aria-pressed', String(button.dataset.selectLayer === layer));
  }
  for (const panel of document.querySelectorAll('[data-layer-panel]')) panel.hidden = panel.dataset.layerPanel !== layer;
  byId('selected-layer-name').textContent = layerLabels[layer] ?? 'Contours';
  showInspector('layer');
  if (window.matchMedia('(max-width: 650px)').matches) byId('layer-inspector').scrollIntoView({ block: 'nearest' });
}

function area() {
  const { width, height } = page();
  const lat = number('lat'), lon = number('lon'), km = number('area');
  return { lat, lon, km, width, height, frame: frameFor(lat, lon, km, width, height) };
}

function signature({ frame }) {
  return frame.map(value => value.toFixed(13)).join(',');
}

function announce(message, error = false) {
  const status = byId('status');
  status.textContent = message;
  status.classList.toggle('error', error);
}

function bounds([left, top, right, bottom]) {
  return [unproject([left, bottom]), unproject([right, top])];
}

function updateRectangle() {
  if (!rectangle) return;
  try { rectangle.setBounds(bounds(area().frame)); }
  catch { /* Keep the last valid frame on the map while inputs are edited. */ }
}

function setCoordinates(lat, lon, name) {
  byId('lat').value = lat.toFixed(6);
  byId('lon').value = lon.toFixed(6);
  selectedPlace = name || `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
  invalidate();
}

function view(kind) {
  viewKind = kind;
  if (kind !== 'map') lastPreview = kind;
  const picker = kind === 'map';
  if (picker) showInspector('map');
  byId('picker-view').hidden = !picker;
  byId('plot-view').hidden = kind !== 'plot';
  byId('terrain-view').hidden = kind !== 'terrain';
  byId('show-plot').setAttribute('aria-pressed', String(kind === 'plot'));
  byId('show-terrain').setAttribute('aria-pressed', String(kind === 'terrain'));
  byId('show-map').setAttribute('aria-pressed', String(picker));
  if (kind === 'terrain') {
    showTerrain();
    return;
  }
  closeTerrain();
  if (!picker) return;
  if (!map) {
    map = L.map('map', { attributionControl: true, maxBounds: [[-80, -540], [80, 540]], maxBoundsViscosity: 1 });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);
    rectangle = L.rectangle(bounds(frameFor(52.3705, 4.8951, 3.5, 180, 180)), {
      color: '#22674d', weight: 2, fillOpacity: .08, interactive: false
    }).addTo(map);
    map.on('drag', () => {
      const center = map.getCenter().wrap();
      try {
        const { km, width, height } = area();
        const longitude = map.getCenter().lng;
        rectangle.setBounds(bounds(frameFor(center.lat, longitude, km, width, height)));
      } catch { /* A half-entered field or polar frame is temporarily invalid. */ }
    });
    map.on('dragend', () => {
      const center = map.getCenter().wrap();
      setCoordinates(Math.max(-80, Math.min(80, center.lat)), center.lng);
      if (center.lng !== map.getCenter().lng) map.panTo(center, { animate: false });
    });
    map.on('click', event => {
      const location = event.latlng.wrap();
      setCoordinates(Math.max(-80, Math.min(80, location.lat)), location.lng);
      map.panTo(location);
    });
  }
  map.invalidateSize({ pan: false });
  try {
    const { frame } = area();
    updateRectangle();
    map.fitBounds(bounds(frame), { padding: [55, 55], animate: false });
  } catch { map.setView([52.3705, 4.8951], 12); }
}

function closeTerrain() {
  terrainRequest = null;
  terrain?.dispose();
  terrain = null;
  byId('reset-terrain').disabled = true;
  byId('export-terrain').disabled = true;
  byId('building-height-legend').hidden = true;
}

function visibleLayers() {
  return layers.filter(layer => byId(`show-${layer}`).checked
    && (!contourLayers.includes(layer) || byId('show-contours').checked));
}

function updateTerrain() {
  const exaggeration = Number(byId('height-scale').value);
  byId('height-value').value = `${exaggeration}×`;
  terrain?.update({
    exaggeration,
    shadows: byId('terrain-shadows').checked,
    contours: drawing?.contours,
    styles: Object.fromEntries(layers.map(layer => [layer, byId(`color-${layer}`).value])),
    visible: visibleLayers()
  });
}

function refreshHatches(settings) {
  drawing.hatchKeys ??= {};
  const { width, height } = settings;
  for (const layer of hatchLayers) {
    const pattern = byId(`pattern-${layer}`).value;
    const spacingInput = byId(`spacing-${layer}`), angleInput = byId(`angle-${layer}`);
    const spacing = spacingInput.valueAsNumber, angle = angleInput.valueAsNumber;
    spacingInput.disabled = angleInput.disabled = pattern === 'outline';
    byId(`spacing-value-${layer}`).value = `${spacing} mm`;
    byId(`angle-value-${layer}`).value = `${angle}°`;
    const key = `${pattern},${width},${height},${spacing},${angle}`;
    if (drawing.hatchKeys[layer] === key) continue;
    const options = { width, height, spacing, angle, pattern };
    if (layer === 'water') {
      drawing.water = pattern === 'outline' ? drawing.waterOutlines
        : drawing.waterOutlines.concat(hatchAreas(drawing.waterAreas, drawing.frame, options));
    } else if (layer === 'buildings') {
      drawing.buildingHatch = options;
      if (pattern === 'outline') {
        drawing.buildings = drawing.buildingOutlines;
      } else {
        drawing.buildingAreas ??= polygons.union(drawing.buildingVolumes.flatMap(({ rings, crop }) => clippedPolygons(rings, crop)));
        drawing.buildings = drawing.buildingOutlines.concat(hatchAreas(drawing.buildingAreas, drawing.frame, options));
      }
    } else {
      drawing[layer] = hatchAreas(drawing.greenAreas[layer], drawing.frame, options);
    }
    drawing.hatchKeys[layer] = key;
  }
}

function refreshAnnotations({ width, height }) {
  if (drawing.annotationSize?.width === width && drawing.annotationSize.height === height) return;
  drawing.annotationSize = { width, height };
  Object.assign(drawing, flatAnnotations(drawing.annotations, drawing.frame, drawing.annotationSize));
}

function elevationFor(source) {
  if (elevationRequest?.source === source) return elevationRequest.promise;
  const controller = new AbortController();
  const request = { source, controller };
  const timer = setTimeout(() => controller.abort(new Error('Elevation download timed out.')), 20000);
  request.promise = loadElevation(source.frame, controller.signal)
    .catch(error => {
      controller.abort();
      if (elevationRequest === request) elevationRequest = null;
      throw error;
    })
    .finally(() => clearTimeout(timer));
  elevationRequest = request;
  return request.promise;
}

async function refreshContours() {
  const source = drawing;
  const enabled = byId('show-contours').checked;
  const input = byId('contour-interval');
  const status = byId('contour-status');
  input.disabled = !enabled;
  if (!enabled || !source) {
    status.textContent = '';
    redraw();
    return;
  }
  const interval = input.valueAsNumber;
  if (source.contourInterval === interval && source.contours) {
    status.textContent = contourLayers.some(layer => source.contours[layer].length) ? '' : 'No contours at this interval.';
    redraw();
    return;
  }
  delete source.contours;
  if (!input.value || !input.checkValidity()) {
    status.textContent = 'Enter a whole number from 1 to 10,000 m.';
    redraw();
    return;
  }
  status.textContent = 'Preparing contours…';
  redraw();
  const stillSelected = () => drawing === source && byId('show-contours').checked && input.valueAsNumber === interval;
  try {
    const elevation = await elevationFor(source);
    if (!stillSelected()) return;
    source.contours = traceContours(source.frame, elevation, interval);
    source.contourInterval = interval;
    status.textContent = contourLayers.some(layer => source.contours[layer].length) ? '' : 'No contours at this interval.';
  } catch (error) {
    if (!stillSelected()) return;
    status.textContent = `Contours unavailable. ${error.message}`;
  }
  redraw();
}

async function showTerrain() {
  if (terrain || terrainRequest) return;
  const status = byId('terrain-status');
  if (!drawing) {
    status.textContent = 'Generate a map to see its terrain.';
    return;
  }
  const source = drawing;
  const request = {};
  terrainRequest = request;
  status.textContent = 'Loading terrain elevation…';
  try {
    const elevation = await elevationFor(source);
    if (terrainRequest !== request || viewKind !== 'terrain') return;
    terrain = openTerrain(byId('terrain-canvas'), source, elevation, {
      reset: byId('reset-terrain'), legend: byId('building-height-legend')
    });
    byId('reset-terrain').disabled = false;
    status.textContent = `Elevation ${Math.round(terrain.min)} to ${Math.round(terrain.max)} m`;
    redraw();
  } catch (error) {
    if (terrainRequest === request) {
      status.textContent = `3D terrain unavailable. ${error.message} Switch to 2D or select 3D terrain to retry.`;
    }
  } finally {
    if (terrainRequest === request) terrainRequest = null;
  }
}

function redraw() {
  let settings, current = false;
  try {
    settings = page();
    current = Boolean(drawing && applied === signature(area()) && !generation);
  } catch { /* Invalid editing fields temporarily disable export. */ }
  const visible = visibleLayers();
  if (drawing && settings) {
    if (!current) settings = { ...settings, ...drawing.size };
    refreshHatches(settings);
    refreshAnnotations(settings);
    paths = plotPaths(drawing, settings.width, settings.height);
    byId('paper').style.setProperty('--paper-ratio', settings.width / settings.height);
    byId('paper').replaceChildren(makeSvg(paths, settings, visible));
    byId('dimensions').textContent = `${settings.width} × ${settings.height} mm`;
    for (const layer of layers) byId(`count-${layer}`).textContent = `${paths[layer].length.toLocaleString()} paths`;
    const total = visible.reduce((sum, layer) => sum + paths[layer].length, 0);
    byId('path-count').textContent = `${total.toLocaleString()} visible paths`;
  }
  const visibleContours = visible.filter(layer => contourLayers.includes(layer));
  const waitingForContours = visibleContours.length > 0 && !drawing?.contours;
  byId('contour-credit').hidden = !visibleContours.some(layer => paths?.[layer].length);
  byId('export').disabled = !current || waitingForContours || !visible.some(layer => paths?.[layer].length);
  byId('export-terrain').disabled = !terrain || terrainExport || !current || waitingForContours || !visible.some(layer => paths?.[layer].length);
  for (const layer of layers) byId(`save-${layer}`).disabled = !current || !paths?.[layer].length;
  byId('save-contours').disabled = !current || !contourLayers.some(layer => paths?.[layer].length);
  updateTerrain();
}

function invalidate() {
  generation?.abort();
  generation = null;
  updateRectangle();
  try {
    announce(applied === signature(area()) ? '' : 'Generate to apply the selected area.');
  } catch { announce(''); }
  redraw();
}

async function generate() {
  let request;
  try { request = area(); }
  catch (error) { announce(error.message, true); return; }
  generation?.abort();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('The map provider took too long. Try again.')), 25000);
  generation = controller;
  announce('Contacting the map provider…');
  redraw();
  try {
    const next = await loadGeography(request.frame, controller.signal, (done, total) => {
      if (generation === controller) announce(`Loading map tiles ${done} / ${total}…`);
    });
    if (generation !== controller) return;
    closeTerrain();
    elevationRequest?.controller.abort();
    elevationRequest = null;
    drawing = { ...next, size: { width: request.width, height: request.height } };
    applied = signature(request);
    refreshHatches(drawing.size);
    refreshAnnotations(drawing.size);
    paths = plotPaths(drawing, request.width, request.height);
    coordinateLabel = selectedPlace;
    byId('place').textContent = coordinateLabel;
    view(lastPreview);
    announce(layers.some(layer => paths[layer].length) ? 'Map ready.' : 'No map features found at this detail level.');
    refreshContours();
  } catch (error) {
    if (generation !== controller) return;
    const message = error instanceof TypeError ? 'Could not reach OpenFreeMap. Check your connection and try again.' : error.message;
    announce(message, true);
    if (!drawing) byId('paper').querySelector('p').textContent = 'Generate a map to see the plot preview.';
  } finally {
    clearTimeout(timer);
    if (generation === controller) {
      generation = null;
      redraw();
    }
  }
}

byId('search').addEventListener('submit', async event => {
  event.preventDefault();
  search?.abort();
  const controller = new AbortController();
  search = controller;
  const output = byId('results');
  const query = byId('query').value.trim();
  if (!query) { output.textContent = 'Enter a place or coordinates.'; return; }
  const coordinates = query.match(/^([+-]?\d+(?:\.\d+)?),?\s*[, ]\s*([+-]?\d+(?:\.\d+)?)$/);
  if (coordinates) {
    const [, lat, lon] = coordinates.map(Number);
    if (Math.abs(lat) > 80 || Math.abs(lon) > 180) { output.textContent = 'Use latitude ±80° and longitude ±180°.'; return; }
    setCoordinates(lat, lon);
    output.replaceChildren();
    view('map');
    return;
  }
  output.textContent = 'Searching…';
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const url = new URL('https://photon.komoot.io/api/');
    url.search = new URLSearchParams({ q: query, limit: 5 });
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error('Search unavailable');
    const { features } = await response.json();
    if (search !== controller) return;
    const places = features.filter(({ geometry }) => geometry.type === 'Point' && Math.abs(geometry.coordinates[1]) <= 80);
    output.replaceChildren();
    if (!places.length) output.textContent = 'No places found. Try coordinates or a different name.';
    for (const { properties, geometry } of places) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = [...new Set([properties.name, properties.city, properties.state, properties.country].filter(Boolean))].join(', ') || 'Unnamed location';
      button.addEventListener('click', () => {
        setCoordinates(geometry.coordinates[1], geometry.coordinates[0], button.textContent);
        output.replaceChildren();
        view('map');
      });
      output.append(button);
    }
  } catch {
    if (search === controller) output.textContent = 'Place search is unavailable. Enter coordinates or use the area picker.';
  } finally {
    clearTimeout(timer);
  }
});

function plotFile(chosen, suffix, plot, settings, name) {
  const svg = makeSvg(plot, settings, chosen);
  const file = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return { href: URL.createObjectURL(file), download: `plot-atlas-${slug || 'map'}-${suffix}.svg` };
}

function download(chosen, suffix) {
  const link = Object.assign(document.createElement('a'), plotFile(chosen, suffix, paths, page(), coordinateLabel));
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function exportTerrain() {
  if (!terrain || terrainExport) return;
  const settings = { ...page(), projected: true };
  const name = coordinateLabel;
  const status = byId('terrain-export-status');
  const save = byId('save-last-terrain');
  if (save.hasAttribute('href')) URL.revokeObjectURL(save.href);
  save.removeAttribute('href');
  save.hidden = true;
  status.hidden = false;
  const snapshot = terrain.plotSnapshot(settings.width, settings.height);
  if (!snapshot.lines.length) {
    status.textContent = 'No visible pen layers to export.';
    return;
  }
  status.textContent = 'Preparing visible lines…';
  const worker = new Worker(new URL('./plot-visibility-worker.js', import.meta.url), { type: 'module' });
  terrainExport = worker;
  byId('export-terrain').disabled = true;
  function finish(message) {
    status.textContent = message;
    worker.terminate();
    terrainExport = null;
    redraw();
  }
  worker.onmessage = ({ data }) => {
    if (data.layer) {
      status.textContent = `Clipping ${data.layer.replace(/-/g, ' ')}…`;
      return;
    }
    if (data.error) { finish(data.error); return; }
    const chosen = layers.filter(layer => data.paths[layer]?.length);
    if (chosen.length) {
      Object.assign(save, plotFile(chosen, '3d', data.paths, settings, name));
      save.hidden = false;
      save.click();
    }
    finish(chosen.length ? '3D SVG ready.' : 'No lines are visible at this camera angle.');
  };
  worker.onerror = () => finish('Could not prepare the 3D SVG.');
  const buffers = [
    ...snapshot.surfaces.flatMap(({ positions, indices }) => indices ? [positions.buffer, indices.buffer] : [positions.buffer]),
    ...snapshot.lines.map(({ positions }) => positions.buffer)
  ];
  worker.postMessage(snapshot, buffers);
}

byId('generate').addEventListener('click', generate);
byId('show-plot').addEventListener('click', () => view('plot'));
byId('show-terrain').addEventListener('click', () => view('terrain'));
byId('show-map').addEventListener('click', () => view('map'));
byId('height-scale').addEventListener('input', updateTerrain);
byId('terrain-shadows').addEventListener('change', updateTerrain);
byId('export').addEventListener('click', () => download(visibleLayers(), 'layered'));
byId('export-terrain').addEventListener('click', exportTerrain);
byId('show-contours').addEventListener('change', refreshContours);
byId('inspect-layer').addEventListener('click', () => showInspector('layer'));
byId('inspect-map').addEventListener('click', () => showInspector('map'));
for (const button of document.querySelectorAll('[data-select-layer]')) {
  button.addEventListener('click', () => selectLayer(button.dataset.selectLayer));
}
for (const button of document.querySelectorAll('[data-open-contours]')) {
  button.addEventListener('click', () => {
    selectLayer('contours');
    byId('contour-interval').focus();
  });
}
byId('save-contours').addEventListener('click', () => download(contourLayers, 'contours'));
for (const layer of layers) {
  byId(`save-${layer}`).addEventListener('click', () => download([layer], layer));
  byId(`show-${layer}`).addEventListener('change', redraw);
  const color = byId(`color-${layer}`);
  color.addEventListener('input', () => {
    document.querySelector(`[data-ink="${layer}"]`).style.setProperty('--ink', color.value);
    redraw();
  });
  byId(`pen-${layer}`).addEventListener('input', redraw);
}
byId('contour-interval').addEventListener('input', refreshContours);
for (const layer of hatchLayers) {
  byId(`pattern-${layer}`).addEventListener('change', redraw);
  byId(`spacing-${layer}`).addEventListener('input', redraw);
  byId(`angle-${layer}`).addEventListener('input', redraw);
}
for (const id of areaInputs) {
  byId(id).addEventListener('input', () => {
    if (id === 'lat' || id === 'lon') {
      selectedPlace = `${byId('lat').value || '0'}, ${byId('lon').value || '0'}`;
    }
    invalidate();
  });
  if (id === 'lat' || id === 'lon') byId(id).addEventListener('change', () => {
    if (!byId('picker-view').hidden) view('map');
  });
}
byId('pen').addEventListener('input', redraw);
generate();
