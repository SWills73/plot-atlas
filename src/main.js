import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { frameFor, loadGeography, unproject } from './geography.js';
import { makeSvg, plotPaths } from './drawing.js';

const byId = id => document.getElementById(id);
const layers = ['streets', 'water'];
const areaInputs = ['lat', 'lon', 'area', 'width', 'height'];
let map, rectangle, drawing, paths, generation, search, applied;
let viewKind = 'plot', lastPreview = 'plot', terrain, terrainRequest, elevationCache;
let selectedPlace = 'Amsterdam';
let coordinateLabel = selectedPlace;

function number(id) {
  const input = byId(id);
  if (!input.value || !input.checkValidity()) throw new Error(`Enter a valid ${input.labels[0].textContent.trim().toLowerCase()}.`);
  return input.valueAsNumber;
}

function page() {
  return {
    width: number('width'), height: number('height'), pen: number('pen'),
    colors: Object.fromEntries(layers.map(layer => [layer, byId(`color-${layer}`).value]))
  };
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
  terrainRequest?.abort();
  terrainRequest = null;
  terrain?.dispose();
  terrain = null;
  byId('reset-terrain').disabled = true;
}

function updateTerrain() {
  const exaggeration = Number(byId('height-scale').value);
  byId('height-value').value = `${exaggeration}×`;
  terrain?.update({
    exaggeration,
    styles: Object.fromEntries(layers.map(layer => [layer, byId(`color-${layer}`).value])),
    visible: layers.filter(layer => byId(`show-${layer}`).checked)
  });
}

async function showTerrain() {
  if (terrain || terrainRequest) return;
  const status = byId('terrain-status');
  if (!drawing) {
    status.textContent = 'Generate a map to see its terrain.';
    return;
  }
  const source = drawing;
  const controller = new AbortController();
  terrainRequest = controller;
  const timer = setTimeout(() => controller.abort(new Error('Elevation download timed out.')), 20000);
  status.textContent = 'Loading terrain elevation…';
  try {
    const [{ loadElevation }, { openTerrain }] = await Promise.all([
      import('./elevation.js'), import('./terrain-view.js')
    ]);
    const elevation = elevationCache?.source === source ? elevationCache.data : await loadElevation(source.frame, controller.signal);
    if (terrainRequest !== controller || viewKind !== 'terrain') return;
    elevationCache = { source, data: elevation };
    terrain = openTerrain(byId('terrain-canvas'), source, elevation, { reset: byId('reset-terrain') });
    byId('reset-terrain').disabled = false;
    status.textContent = `Elevation ${Math.round(terrain.min)} to ${Math.round(terrain.max)} m`;
    updateTerrain();
  } catch (error) {
    if (terrainRequest === controller) {
      status.textContent = `3D terrain unavailable. ${error.message} Switch to 2D or select 3D terrain to retry.`;
    }
  } finally {
    clearTimeout(timer);
    if (terrainRequest === controller) terrainRequest = null;
  }
}

function redraw() {
  let settings, current = false;
  try {
    settings = page();
    current = Boolean(drawing && applied === signature(area()) && !generation);
  } catch { /* Invalid editing fields temporarily disable export. */ }
  const visible = layers.filter(layer => byId(`show-${layer}`).checked);
  byId('export').disabled = !current || !visible.some(layer => paths?.[layer].length);
  for (const layer of layers) byId(`save-${layer}`).disabled = !current || !paths?.[layer].length;
  updateTerrain();
  if (!drawing || !settings) return;
  if (current) {
    paths = plotPaths(drawing, settings.width, settings.height);
    byId('dimensions').textContent = `${settings.width} × ${settings.height} mm`;
  } else {
    settings = { ...settings, ...drawing.size };
  }
  byId('paper').style.setProperty('--paper-ratio', settings.width / settings.height);
  byId('paper').replaceChildren(makeSvg(paths, settings, visible));
  for (const layer of layers) byId(`count-${layer}`).textContent = `${paths[layer].length.toLocaleString()} paths`;
  const total = visible.reduce((sum, layer) => sum + paths[layer].length, 0);
  byId('path-count').textContent = `${total.toLocaleString()} visible paths`;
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
    elevationCache = null;
    drawing = { ...next, size: { width: request.width, height: request.height } };
    applied = signature(request);
    paths = plotPaths(drawing, request.width, request.height);
    coordinateLabel = selectedPlace;
    byId('place').textContent = coordinateLabel;
    view(lastPreview);
    announce(layers.some(layer => paths[layer].length) ? 'Map ready.' : 'This area has no streets or water at this detail level.');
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

function download(chosen, suffix) {
  const svg = makeSvg(paths, page(), chosen);
  const file = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  const name = coordinateLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  link.download = `plot-atlas-${name || 'map'}-${suffix}.svg`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

byId('generate').addEventListener('click', generate);
byId('show-plot').addEventListener('click', () => view('plot'));
byId('show-terrain').addEventListener('click', () => view('terrain'));
byId('show-map').addEventListener('click', () => view('map'));
byId('height-scale').addEventListener('input', updateTerrain);
byId('export').addEventListener('click', () => download(layers.filter(layer => byId(`show-${layer}`).checked), 'layered'));
for (const layer of layers) {
  byId(`save-${layer}`).addEventListener('click', () => download([layer], layer));
  byId(`show-${layer}`).addEventListener('change', redraw);
  byId(`color-${layer}`).addEventListener('input', redraw);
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
