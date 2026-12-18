# Pipeline step 1: terrain

Replaces the prototype's made-up hills with measured heights from swisstopo and LGL.

## What it does

`pipeline/terrain.py` (the frame and grid come from `geo.py`, `.mmh` reading and sampling from `mmh.py`; both are shared with step 2):

1. Finds all **swissALTI3D** 2 m tiles in the bounding box via the swisstopo STAC API, keeps the newest survey per tile, downloads them into `cache/` (only once).
2. Reads **LGL DGM1** tiles for the German side, either from a local folder (GeoTIFF, ASC or XYZ) with `--dgm-dir`, or downloaded on its own with `--lgl` (see below).
3. Reprojects both (EPSG:2056 and EPSG:25832) onto one grid in the Swiss LV95 frame, snapped to the game origin. Swiss data wins where both exist; DGM1 fills the rest, shifted by the median offset over the overlap (`dgmShift` in the header, +0.31 m on the Hochrhein: LN02 against NHN plus the model difference).
4. Subtracts a base height (default 284 m a.s.l., the valley floor) so it is near 0. Note: 284 m is not the Rhine level at Sisseln, which measures about 5.5 m above it (power plant reservoir, see [11](11-pipeline-osm.md)).
5. Writes one `.mmh` file (Map Madness Heightmap).

## Run it

```bash
cd pipeline
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# Swiss side only (fully automatic)
python terrain.py --out ../data/terrain_hochrhein.mmh

# With the German side, tiles downloaded automatically
python terrain.py --lgl --out ../data/terrain_hochrhein.mmh

# ... or from a folder you filled yourself
python terrain.py --dgm-dir ~/geodata/lgl_dgm1 --out ../data/terrain_hochrhein.mmh

# Fill only the no-data cells of the shipped terrain, leaving every measured sample bit-identical (#1161)
python terrain.py --overlay ../data/terrain_hochrhein.mmh --lgl --out ../data/terrain_hochrhein.mmh
```

Options: `--bbox W S E N` (lon/lat), `--origin LAT LON`, `--step 8` (metres, default 8), `--base 284`, `--cache cache`.

Default region: 7.905–8.030 E, 47.500–47.572 N (Bad Säckingen to east of Sisseln, south up to Flugplatz Schupfart), 8 m grid, about 9.4 × 8.0 km, about 5 MB.

## German tiles (`--lgl`, #1161)

`--lgl` downloads the DGM1 tiles the grid needs and unpacks them into `cache/lgl_dgm1/` (once; a tile already there is
kept), then uses that folder as the DGM folder. For the default region that is 12 tiles, about 110 MB of zips covering
Bad Säckingen and the Hotzenwald slope north of it.

- URL: `https://opengeodata.lgl-bw.de/data/dgm/dgm1_32_{E}_{N}_2_bw.zip`, with `{E}`/`{N}` the south-west corner in km
  of a 2 × 2 km tile — **E odd, N even**.
- HTTP 404 means the tile lies outside Baden-Württemberg and is skipped; other errors are retried three times.
- Each zip holds up to four 1 km `*.xyz` files (`x y z`, 1 m spacing, pixel centres at `.50`, EPSG:25832, heights
  NHN/DHHN2016); tiles on the border are partial. Only the `.xyz` files are unpacked, by basename.

The LGL Open GeoData portal (opengeodata.lgl-bw.de, product **DGM1**) hands out the same tiles by hand if you would
rather fill a folder yourself and pass it with `--dgm-dir`.

## Load it in the prototype

Start screen → **Load terrain (.mmh)** → pick the file. The browser keeps it (IndexedDB) and rebuilds the world with measured heights. **Use made-up terrain** switches back.

## The .mmh format

```
"MMH1" | uint32 LE header length | header JSON (UTF-8, padded to 4 bytes) | float32 LE heights
"MMH2" | uint32 LE header length | header JSON (UTF-8, padded to 4 bytes) | low-byte plane | high-byte plane
```

Header fields: `w`, `h` (samples), `step` (m), `x0`, `z0` (game coordinates of sample [0,0], the north-west corner), `origin` (lat/lon and LV95 E/N of game 0,0), `base`, `min`, `max`, `bbox`, `sources` (attribution strings) and, when DGM1 was used, `dgmShift` (the metres added to the DGM1 heights). Row 0 is north, column 0 is west. Game x = east, z = south, metres.

MMH2 (#2166) stores heights rounded to the centimetre as row-wise int16 deltas (column 0 against the cell above, else against the left neighbour), split into two byte planes so gzip/Brotli compress them well -- about a third the gzip size of MMH1's float32 grid. NaN cells (the backdrop's play-area hole) are listed in the header as flat row-major runs `holes: [[start, count], ...]`. `pipeline/mmh.py` writes and reads both; `terrain.py` and `backdrop.py` write MMH2. Generated worlds (the region editor, `region.py`) still write and read MMH1. `read_mmh`/`write_mmh` (pipeline) and `parseMMH`/`parseMmh` (game) handle both transparently and always return the same float32 grid.

The same format will serve the region editor later: one `.mmh` per 1 × 1 km tile.

## Horizon backdrop (#593)

`pipeline/backdrop.py` writes `data/backdrop_hochrhein.mmh`: a coarse height ring around the play area — Hotzenwald,
Dinkelberg, Jura, the Rhine valley — that the game draws as a hazy, non-drivable silhouette behind the world
(`backdrop.js`). Same MMH2 format; the header carries `kind: "backdrop"` and `hole` (the play-area extent
`[x0, z0, x1, z1]`). Samples deep inside the play area are NaN (the hole: the world's own terrain draws there);
samples at the hole's rim take the play-area `.mmh` height so the backdrop meets the world's edge without a gap.
The German bank inside the play area uses DGM1 (#1161).

Source: Copernicus DEM GLO-30, read anonymously over HTTP range requests from the AWS Open Data bucket
(`https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_<tile>_DEM/Copernicus_DSM_COG_10_<tile>_DEM.tif`,
overview level 0 = 2 arc seconds), box-filtered to the 250 m footprint. About 20 MB of range reads, cached under
`cache/copernicus/`.

```bash
cd pipeline
python backdrop.py            # defaults: --terrain ../data/terrain_hochrhein.mmh
                               #            --out ../data/backdrop_hochrhein.mmh --step 250 --pad 18000
```

## Known limits

- The prototype's hand-traced roads, river and buildings are only roughly georeferenced (origin 47.5506 N, 7.9671 E, errors of tens of metres), so a road may sit a few metres beside its real embankment. Fixed by pipeline step 2 ([11](11-pipeline-osm.md)): with `data/world_hochrhein.json` present the layout comes from OSM in the same frame. The hand-traced layout stays as the fallback.
- Swiss samples win; DGM1 fills the rest, shifted by the median overlap offset (`dgmShift`, ~+0.3 m: LN02 vs NHN).
- Inside the prototype's river outline the ground is forced to water level; banks are blended over 30 m.
- Bridges keep their own deck profile.

## Incident: osmium extract took down agent-dev (2026-09-29)

While preparing the OSM step, `osmium extract -b 7.905,47.532,8.030,47.572 -s smart` on the full `switzerland-latest.osm.pbf` (547 MB) grew to 2.5 GB RSS. On top of the other sessions already running there, that pushed agent-dev (CT 201, 12 GB cap, swap 0) to its memory limit. No OOM kill happened. The kernel kept evicting and re-reading file pages instead, which drove the whole cirrus-pve node into IO thrash (load 171). agent-dev SSH and Authentik (CT 124, same node) stopped responding, so `opkssh login` hung too. The process was killed after about 15 minutes. `cache/osm/ch.osm.pbf`, `de.osm.pbf` and `region.osm.pbf` date from that moment and may be incomplete, so regenerate them.

For the OSM step:

- Do not run `osmium extract` on a country file on agent-dev. Use a small regional extract instead (for example the Geofabrik `freiburg-regbez` file, or a pre-cut Swiss canton or bbox from an extract service), or query the bbox directly via Overpass.
- If you do run it on a big file, use `-s simple` (streams, low memory) instead of `-s smart`, and put a hard memory cap around it: `systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0 osmium extract ...`
- Heavy one-off data preparation belongs on a node with spare RAM (odroid-plus-pve), not on the shared agent box.

## Attribution (game credits)

- swissALTI3D: © swisstopo
- DGM1: Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0
- Copernicus DEM GLO-30 (backdrop): produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved
