# Plot Atlas

Plot Atlas makes 2D street and water drawings for pen plotters.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

Open the address printed by Vite. Open **Map & plot** in the right panel and pick a location by searching, entering latitude and longitude, or moving the frame in **Area picker**. Set the area width and paper size, then select **Generate map**. The paper aspect ratio determines the height of the geographic crop.

The left panel lists pen layers. Click a layer name to edit its colour, SVG pen width, or other formatting in the right panel. Use the checkbox next to a layer to show or hide it. **Download layered SVG** includes the visible layers as named Inkscape layers. The arrow on each layer downloads it separately at the same physical size and origin, so separate pen passes align in plotting software. Both formats use unfilled paths with dimensions in millimetres.

Enable **Railways** for mapped tracks such as rail and tram lines, and **Trails** for paths, tracks, footways, and cycleways. Both follow the ground surface in 3D and can export separately or with other enabled pen layers.

Enable **Parks**, **Woodland**, **Grassland**, or **Wetlands**, then select its name to choose parallel hatch, crosshatch, or outline only for each independently. Spacing is in paper millimetres and crosshatching adds a second pass at 90° to the selected angle. Hatching stays inside mapped polygons and leaves holes and mapped water open. Each layer has its own flat SVG and can also be included in the camera-projected 3D SVG. Where mapped areas overlap, all enabled patterns are plotted. Grassland includes mapped grass and meadows, and Wetlands includes mapped marshes, bogs, and other wetland types.

Select **Water** to add parallel or crosshatched strokes inside mapped water areas. Shorelines and waterways remain visible in all three fill modes.

## Map data

OpenFreeMap serves OpenStreetMap-derived vector tiles using the OpenMapTiles schema. OpenStreetMap raster tiles are used in the area picker, and Photon powers optional place search. Live generation requires internet access. Roads follow the detail present in the selected tile zoom, and water is represented by waterways and outlines. Preserve [OpenStreetMap attribution](https://www.openstreetmap.org/copyright) when sharing maps. Source credits are also embedded in every SVG.

The 2D and 3D views share the selected area and geographic linework. SVG serialization runs separately so camera and elevation settings leave the plot geometry intact.

## GitHub Pages

The Pages workflow builds the site on pushes to `main` and can also run manually. Set **Settings → Pages → Source** to **GitHub Actions** in the repository. The build uses relative asset URLs so it works under a repository subpath.

## 3D terrain

Select **3D terrain** to load Mapzen Terrarium elevation for the generated area. Drag to orbit, scroll or pinch to zoom, and use the height scale to make subtle relief easier to see. Streets and water follow the terrain surface and use the same layer visibility and colors as the 2D preview.

SVG downloads remain flat, registered pen-plotting drawings in either preview mode. The 3D view needs WebGL and an internet connection to load [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/).

## Elevation contours

Enable **Contours** under **Pen layers** and select the **Contours** row to set the interval in metres. The default is 25 m. Every fifth level, measured from 0 m, is a major contour. At a 25 m interval, major contours are spaced 125 m apart. Major contours draw at twice the minor stroke width in previews and SVG.

Use the individual toggles and download arrows for **Minor contours** and **Major contours**, or use the **Contours** arrow for an SVG with both as named layers. **Download layered SVG** includes the visible pen layers. All SVGs share the same paper size and origin. Contour spacing follows the source elevation, independent of the 3D height scale. A wide elevation range may require a larger interval.

## Buildings

Enable **Buildings** under **Pen layers** to see footprints in 2D and flat-roofed building volumes in 3D. The 3D view uses the tile's height and minimum height in metres, including provider estimates from floor counts. Missing heights use a 5 m fallback. The tiles do not distinguish their own 5 m default from a mapped 5 m value, so both share the fallback color. Set **Height scale** to 1× to view building and terrain heights without exaggeration.

Select **Buildings** to choose outline only, parallel hatch, or crosshatch. The flat SVG hatches the building footprints, and the camera-projected 3D SVG hatches the visible roofs. The **Shadows** toggle in 3D adds building and terrain shadows to the preview while contours remain visible over the shaded land.

The Buildings download remains a separate flat footprint SVG aligned with the other pen layers. Footprint detail depends on the vector tile zoom.

## Plot the current 3D view

In **3D terrain**, orbit and zoom to compose the drawing, then select **Download 3D SVG**. It uses the current camera, framing, height scale, and visible pen layers. The viewport fits inside the selected paper dimensions without stretching. Terrain and enabled buildings hide lines behind them. Building outlines, streets, railways, trails, water, and major and minor contours are exported as separate named SVG layers when visible.

Within each SVG layer, connected visible segments are joined into continuous strokes. The export then orders and reverses strokes to reduce pen-up travel from the top-left of the page. Occlusion gaps remain separate pen moves.

The top-bar download and individual pen-layer downloads continue to export the flat map, including the separate building footprints.

## Summit markers and place names

Enable **Summit markers** or **Place names** under **Pen layers**. Summit triangles can carry a name and elevation in metres. Both layers use single-stroke vector lettering, and labels are spaced to reduce overlap. The lettering supports Latin names and common accents, with a tile-provided Latin or English name as a fallback when available.

Use the individual arrows for flat SVGs. In **3D terrain**, markers stay anchored to the terrain while lettering faces the camera. Labels anchored behind ridges are hidden as a unit so the visible ones stay readable. **Download 3D SVG** includes both projected annotation layers.
