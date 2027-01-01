import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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

  function lineGeometry(paths, subdivide) {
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
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(segments, 3));
    return geometry;
  }

  let contourPaths;
  const lineLayers = {};
  for (const layer of ['contours', 'water', 'streets']) {
    const lines = new THREE.LineSegments(lineGeometry(layer === 'contours' ? undefined : drawing[layer], true), new THREE.LineBasicMaterial());
    lines.position.y = { contours: .0015, streets: .002, water: .0025 }[layer];
    relief.add(lines);
    lineLayers[layer] = lines;
  }

  const range = (max - min) * elevationUnits;
  const direction = new THREE.Vector3();
  function render() { renderer.render(scene, camera); }
  function reset() {
    const center = range * relief.scale.y / 2;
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
    const radius = Math.max(.68, Math.hypot(width, depth, range * relief.scale.y) * .55);
    const vertical = radius / Math.min(1, aspect);
    direction.subVectors(camera.position, orbit.target).setLength(radius * 3);
    camera.position.copy(orbit.target).add(direction);
    camera.left = -vertical * aspect;
    camera.right = vertical * aspect;
    camera.top = vertical;
    camera.bottom = -vertical;
    camera.far = radius * 6;
    camera.updateProjectionMatrix();
    renderer.setSize(clientWidth, clientHeight);
    render();
  }
  function update({ exaggeration, styles, visible, contours }) {
    if (contours !== contourPaths) {
      contourPaths = contours;
      lineLayers.contours.geometry.dispose();
      lineLayers.contours.geometry = lineGeometry(contours, false);
    }
    if (relief.scale.y !== exaggeration) {
      const offset = range * (exaggeration - relief.scale.y) / 2;
      orbit.target.y += offset;
      camera.position.y += offset;
      relief.scale.y = exaggeration;
      orbit.update();
    }
    for (const [layer, lines] of Object.entries(lineLayers)) {
      lines.visible = visible.includes(layer);
      lines.material.color.set(styles[layer]);
    }
    fit();
  }
  const observer = new ResizeObserver(fit);
  observer.observe(host);
  orbit.addEventListener('change', render);
  controls.reset.addEventListener('click', reset);
  reset();
  return {
    min, max, update,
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
