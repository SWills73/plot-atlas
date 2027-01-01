import { unproject } from './geography.js';

const tileSize = 256;
const gridSize = 65;
const circumference = 40075017;

async function readTile(z, x, y, signal) {
  const count = 2 ** z;
  const wrapped = ((x % count) + count) % count;
  const response = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${wrapped}/${y}.png`, { signal });
  if (!response.ok) throw new Error(`Elevation provider returned HTTP ${response.status}.`);
  const bitmap = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = tileSize;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (bitmap.width !== tileSize || bitmap.height !== tileSize) throw new Error('Received an invalid elevation tile.');
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, tileSize, tileSize).data;
  } finally {
    bitmap.close();
  }
}

export async function loadElevation(frame, signal) {
  const [west, north, east, south] = frame;
  const span = Math.max(east - west, south - north);
  const z = Math.max(0, Math.min(14, Math.ceil(Math.log2(1 / span))));
  const pixels = tileSize * 2 ** z;
  const pixelX = x => x * pixels - .5;
  const pixelY = y => Math.max(0, Math.min(pixels - 1, y * pixels - .5));
  const jobs = [];
  for (let x = Math.floor(pixelX(west) / tileSize); x <= Math.floor((Math.floor(pixelX(east)) + 1) / tileSize); x++) {
    for (let y = Math.floor(pixelY(north) / tileSize); y <= Math.floor(Math.min(pixels - 1, Math.floor(pixelY(south)) + 1) / tileSize); y++) {
      jobs.push([x, y]);
    }
  }
  const tiles = new Map(await Promise.all(jobs.map(async ([x, y]) => [
    `${x},${y}`, await readTile(z, x, y, signal)
  ])));
  function heightAtPixel(x, y) {
    y = Math.min(y, pixels - 1);
    const tx = Math.floor(x / tileSize), ty = Math.floor(y / tileSize);
    const data = tiles.get(`${tx},${ty}`);
    const i = ((y - ty * tileSize) * tileSize + x - tx * tileSize) * 4;
    if (data[i + 3] !== 255) throw new Error('Elevation is missing for part of this area.');
    return data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
  }
  const heights = new Float32Array(gridSize * gridSize);
  for (let row = 0; row < gridSize; row++) {
    for (let col = 0; col < gridSize; col++) {
      const px = pixelX(west + (east - west) * col / (gridSize - 1));
      const py = pixelY(north + (south - north) * row / (gridSize - 1));
      const x = Math.floor(px), y = Math.floor(py), u = px - x, v = py - y;
      const upper = heightAtPixel(x, y) * (1 - u) + heightAtPixel(x + 1, y) * u;
      const lower = heightAtPixel(x, y + 1) * (1 - u) + heightAtPixel(x + 1, y + 1) * u;
      heights[row * gridSize + col] = upper * (1 - v) + lower * v;
    }
  }
  const [latitude] = unproject([(west + east) / 2, (north + south) / 2]);
  return { heights, size: gridSize, meters: span * circumference * Math.cos(latitude * Math.PI / 180) };
}
