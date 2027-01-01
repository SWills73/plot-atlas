import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { contourLayers } from './contours.js';
import { hatchLayers } from './hatching.js';
import { buildBuildingMesh, buildingColors } from './building-mesh.js';

export function openTerrain(host, drawing, elevation, controls) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.setAttribute('aria-label', '3D terrain preview');
  renderer.domElement.setAttribute('role', 'img');
  host.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .01, 100);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enablePan = false;
  orbit.maxPolarAngle = Math.PI * .48;
  orbit.minZoom = .55;
  orbit.maxZoom = 5;
  const [west, north, east, south] = drawing.frame;
  const span = Math.max(east - west, south - north);
  const width = (east - west) / span, depth = (south - north) / span;
  const { heights, size, meters } = elevation;
  const min = Math.min(...heights), max = Math.max(...heights);
  const grid = size - 1;
  const elevationUnits = 1 / meters;
  const relief = new THREE.Group();
  scene.add(relief);
  scene.add(new THREE.HemisphereLight(0xf7fbef, 0x9d9884, 2));
  const sun = new THREE.DirectionalLight(0xffefd2, 2.2);
  sun.position.set(-2, 3, -2);
  scene.add(sun);

  const mesh = new THREE.PlaneGeometry(width, depth, grid, grid);
  mesh.rotateX(-Math.PI / 2);
  const vertices = mesh.attributes.position;
  const colors = new Float32Array(vertices.count * 3);
  const shade = new THREE.Color(), low = new THREE.Color('#aaba9c'), high = new THREE.Color('#e7ddc4');
  for (let i = 0; i < heights.length; i++) {
    vertices.setY(i, (heights[i] - min) * elevationUnits);
    shade.copy(low).lerp(high, (heights[i] - min) / Math.max(max - min, 1));
    shade.toArray(colors, i * 3);
  }
  mesh.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  mesh.computeVertexNormals();
  const surface = new THREE.Mesh(mesh, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  relief.add(surface);

  function ground(u, v) {
    const x = Math.min(grid, Math.max(0, u * grid)), y = Math.min(grid, Math.max(0, v * grid));
    const col = Math.min(grid - 1, Math.floor(x)), row = Math.min(grid - 1, Math.floor(y));
    const dx = x - col, dy = y - row, i = row * size + col;
    const a = heights[i], b = heights[i + 1], c = heights[i + size], d = heights[i + size + 1];
    const value = dx + dy <= 1 ? a + (b - a) * dx + (c - a) * dy
      : d + (c - d) * (1 - dx) + (b - d) * (1 - dy);
    return (value - min) * elevationUnits;
  }

  function linePositions(paths, subdivide) {
    const segments = [];
    for (const line of paths || []) {
      for (let i = 1; i < line.length; i++) {
        const [x, y] = line[i - 1], [endX, endY] = line[i];
        const u = (x - west) / (east - west), v = (y - north) / (south - north);
        const du = (endX - x) / (east - west), dv = (endY - y) / (south - north);
        const pieces = subdivide ? Math.max(1, Math.ceil(3 * grid * Math.max(Math.abs(du), Math.abs(dv)))) : 1;
        for (let step = 0; step < pieces; step++) {
          for (const t of [step / pieces, (step + 1) / pieces]) {
            const px = u + du * t, py = v + dv * t;
            segments.push((px - .5) * width, ground(px, py), (py - .5) * depth);
          }
        }
      }
    }
    return segments;
  }

  let contourPaths;
  const lineLayers = {};
  const hatchGeometry = new Map();
  for (const [layer, lift] of Object.entries({ parks: .001, woodland: .0011, water: .0025, streets: .002, railways: .0021, trails: .0022 })) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(linePositions(drawing[layer], true), 3));
    if (hatchLayers.includes(layer)) hatchGeometry.set(layer, drawing[layer]);
    const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial());
    lines.position.y = lift;
    relief.add(lines);
    lineLayers[layer] = lines;
  }
  for (const layer of contourLayers) {
    const material = new LineMaterial({ linewidth: layer === 'contours-major' ? 2 : 1 });
    const lines = new LineSegments2(new LineSegmentsGeometry(), material);
    lines.visible = false;
    lines.position.y = .0015;
    relief.add(lines);
    lineLayers[layer] = lines;
  }

  const buildings = new THREE.Group();
  relief.add(buildings);
  let buildingData;
  const range = (max - min) * elevationUnits;
  let center = range / 2;
  const direction = new THREE.Vector3(), viewport = new THREE.Vector2();
  function render() { renderer.render(scene, camera); }
  function reset() {
    camera.position.set(.95, center + .88, 1.16);
    orbit.target.set(0, center, 0);
    camera.zoom = 1;
    camera.updateProjectionMatrix();
    orbit.update();
    fit();
  }
  function fit() {
    const { clientWidth, clientHeight } = host;
    if (!clientWidth || !clientHeight) return;
    const aspect = clientWidth / clientHeight;
    const radius = Math.max(.68, Math.hypot(width, depth, center * 2) * .55);
    const vertical = radius / Math.min(1, aspect);
    direction.subVectors(camera.position, orbit.target).setLength(radius * 3);
    camera.position.copy(orbit.target).add(direction);
    camera.left = -vertical * aspect;
    camera.right = vertical * aspect;
    camera.top = vertical;
    camera.bottom = -vertical;
    camera.far = radius * 6;
    camera.updateProjectionMatrix();
    renderer.getSize(viewport);
    if (viewport.x !== clientWidth || viewport.y !== clientHeight) renderer.setSize(clientWidth, clientHeight);
    render();
  }
  function update({ exaggeration, styles, visible, contours }) {
    for (const layer of hatchLayers) {
      if (hatchGeometry.get(layer) === drawing[layer]) continue;
      const lines = lineLayers[layer];
      lines.geometry.dispose();
      lines.geometry = new THREE.BufferGeometry();
      lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(linePositions(drawing[layer], true), 3));
      hatchGeometry.set(layer, drawing[layer]);
    }
    buildings.visible = visible.includes('buildings');
    if (buildings.visible) {
      if (!buildingData) {
        buildingData = buildBuildingMesh(drawing.buildingVolumes, drawing.frame, (x, y) => {
          const u = (x - west) / (east - west), v = (y - north) / (south - north);
          return { east: (u - .5) * width, south: (v - .5) * depth, ground: ground(u, v) };
        }, elevationUnits);
        for (const mesh of Object.values(buildingData.meshes)) buildings.add(mesh);
      }
      for (const [kind, color] of Object.entries(buildingColors(styles.buildings))) {
        buildingData.meshes[kind]?.material.color.copy(color);
        const entry = controls.legend.querySelector(`[data-height-kind="${kind}"]`);
        entry.style.setProperty('--building-ink', `#${color.getHexString()}`);
        entry.hidden = !buildingData.meshes[kind];
      }
    }
    controls.legend.hidden = !buildings.visible || !buildings.children.length;
    if (contours !== contourPaths) {
      contourPaths = contours;
      for (const layer of contourLayers) {
        lineLayers[layer].geometry.dispose();
        lineLayers[layer].geometry = new LineSegmentsGeometry();
        if (contours?.[layer].length) {
          lineLayers[layer].geometry.setPositions(linePositions(contours[layer], false));
        }
      }
    }
    const nextCenter = Math.max(range, buildings.visible ? buildingData.peak : 0) * exaggeration / 2;
    if (center !== nextCenter || relief.scale.y !== exaggeration) {
      const offset = nextCenter - center;
      center = nextCenter;
      orbit.target.y += offset;
      camera.position.y += offset;
      relief.scale.y = exaggeration;
      orbit.update();
    }
    for (const [layer, lines] of Object.entries(lineLayers)) {
      lines.visible = visible.includes(layer) && (!contourLayers.includes(layer) || Boolean(contours?.[layer].length));
      lines.material.color.set(styles[layer]);
    }
    fit();
  }
  const observer = new ResizeObserver(fit);
  observer.observe(host);
  orbit.addEventListener('change', render);
  controls.reset.addEventListener('click', reset);
  reset();
  function plotSnapshot(width, height) {
    camera.updateMatrixWorld();
    relief.updateWorldMatrix(true, false);
    const matrix = camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse).multiply(relief.matrixWorld);
    const surfaces = [{ positions: mesh.attributes.position.array.slice(), indices: mesh.index.array.slice() }];
    const lines = [];
    for (const [layer, object] of Object.entries(lineLayers)) {
      if (!object.visible) continue;
      const attributes = object.geometry.attributes;
      const points = attributes.position && !contourLayers.includes(layer)
        ? attributes.position.array : attributes.instanceStart?.data.array;
      if (points?.length) lines.push({ layer, positions: points.slice(), offset: object.position.y });
    }
    if (buildings.visible && buildingData?.edges.length) {
      for (const building of Object.values(buildingData.meshes)) {
        surfaces.push({ positions: building.geometry.attributes.position.array.slice() });
      }
      lines.push({ layer: 'buildings', positions: buildingData.edges.slice() });
    }
    return { matrix: matrix.toArray(), surfaces, lines, width, height, aspect: (camera.right - camera.left) / (camera.top - camera.bottom) };
  }
  return {
    min, max, update, plotSnapshot,
    dispose() {
      observer.disconnect();
      controls.reset.removeEventListener('click', reset);
      orbit.dispose();
      relief.traverse(object => {
        object.geometry?.dispose();
        object.material?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    }
  };
}
