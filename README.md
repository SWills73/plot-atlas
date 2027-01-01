# Plot Atlas

Plot Atlas makes 2D street and water drawings for pen plotters.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Pick a location by searching, entering latitude and longitude, or moving the frame in **Area picker**. Set the area width and paper size, then select **Generate map**. The paper aspect ratio determines the height of the geographic crop.

Toggle either pen layer in the preview. **Download layered SVG** includes the visible layers as named Inkscape layers. The arrow on each layer downloads it separately at the same physical size and origin, so separate pen passes align in plotting software. Both formats use unfilled paths with dimensions in millimetres.

## Map data

OpenFreeMap serves OpenStreetMap-derived vector tiles using the OpenMapTiles schema. OpenStreetMap raster tiles are used in the area picker, and Photon powers optional place search. Live generation requires internet access. Roads follow the detail present in the selected tile zoom, and water is represented by waterways and outlines. Preserve [OpenStreetMap attribution](https://www.openstreetmap.org/copyright) when sharing maps. Source credits are also embedded in every SVG.

The code separates geographic acquisition from plot geometry and SVG serialization. This lets a future terrain module reuse area selection and the layer export pipeline.

## GitHub Pages

The Pages workflow builds the site on pushes to `main` and can also run manually. Set **Settings → Pages → Source** to **GitHub Actions** in the repository. The build uses relative asset URLs so it works under a repository subpath.
