# The second visit reads the world's data files from the device (#2163)

Status: **waiting for a maintainer decision on the scope** (A1 below). Written unattended, 2026-12-23. Epic #2200.

## Intent

#2163 asks to cut the load time, for school iPads above all, and lists five candidates. Most of it has shipped since:

| Candidate | State |
|---|---|
| 1 Pre-built geometry | Shipped as pipeline bakes: PR#2221, PR#2227, PR#2245, PR#2328, PR#2366, PR#2400 |
| 2 Browser cache | **Open. This spec covers its first half, the downloaded files** |
| 3 Smaller downloads | Terrain shipped (PR#2171). Brotli / a proxy in front: open, stays with #2200 |
| 4 Web Worker | Open, stays with #2200 |
| 5 Lazy districts | Partly: far houses are built after the menu on light (PR#2353). Streaming: open, stays with #2200 |

## What happens today

- GitHub Pages sends `cache-control: max-age=600` and an ETag made of the deploy time and the file size (live, 2026-12-23:
  `W/"6b2b0b3e-902525"`; `0x902525` is the size of `world_hochrhein.json`). Every deploy gives **every** file a new ETag,
  so a returning player downloads all of them again, changed or not.
- Every push to `main` deploys. `main` got 20 to 90 commits on each active day from 2026-12-15 to 2026-12-22. In the
  two weeks before 2026-12-23, `world_hochrhein.json` changed in 6 commits and `terrain_hochrhein.mmh` in 1.
- The files of one load, gzip: **light 7.4 MB** (world 2.0, terrain 1.3, five bakes 4.1), **full 7.0 MB**.

## Goals

- G1. A visit whose data files have not changed since the last one makes **no network request** for the world file, the
  terrain and the profile's bakes, however many deploys happened in between.
- G2. The world is the same with and without the cache. A stale file is never used.
- G3. The cache can only help: with storage blocked, full, slow or corrupt, the game loads as today.
- G4. No added memory during the world build.

## Non-goals

- Caching the **built** world (A1). Caching `game.js`, modules, three.js or glTF models. Offline play. A service worker.
- Generated worlds (`?world=`, #2168), other regions, uploaded terrain: unchanged.

## Approaches

1. **Data files in IndexedDB, checked against committed hashes (chosen).** Small, testable, no new hosting.
2. **Built world in IndexedDB** (lever 8 in #2200). Larger possible gain, but the build stages fill colliders, registries,
   road grids and the seeded RNG as well as meshes, so all of that would have to be stored and restored. Its key must
   cover the build code, which changes with most deploys. What can be computed ahead for the bundled world can also be
   baked in the pipeline, which helps the first visit too. The tablet is already at 595 of 670 MB heap after stage 2.
3. **Service worker / Cache Storage.** `tests/pwa.test.mjs` forbids a service worker, and `caches` needs a secure context,
   which the GPU browser's `http://<LAN>` test pages are not.

## Design

- **`datahash.js`** (generated, committed): `DATA_HASHES`, URL to `{ hash, size }` for every file `earlyUrls` can name.
  `hash` is `fnv1a` of the raw bytes. Written by `pipeline/data_hashes.mjs`; `--check` and a node test catch a stale one.
- **`datacache.js`** (pure, storage and fetch passed in):
  - *Reading:* `startEarly` gets a fetch that asks the store first. An entry counts only if its hash and byte length match
    `DATA_HASHES`. Otherwise, or after 1500 ms without an answer, it is a normal fetch.
  - *Filling:* files that missed are fetched once more **after the world is complete**, one at a time, with
    `cache: 'force-cache'`, so they normally come from the browser's HTTP cache. Bytes that do not match `DATA_HASHES`
    are not stored: right after a deploy, old and new files can mix for up to 10 minutes.
- **Store:** the existing IndexedDB `mapmadness` / `kv`, key `data:<url>`, value `{ hash, buf }`. A changed file overwrites
  its old entry, so the store holds at most one copy per file and needs no pruning.
- **Switch:** `?datacache=0` turns it off, `?datacache=1` forces it on. Browser tests set `window.__noDataCache`, so the
  suite does not download about 22 MB twice per page load; the cache's own test opts in with `?datacache=1`.
- **Visibility:** `window.__mm.dataCache()` returns `{ on, hits, misses, stored, filled }`; one console line per load.

## Expected effect (calculated, not measured)

- Second visit at 10 Mbit/s: about 6 s less transfer. More on a shared school line, little on fast Wi-Fi.
- **The world build is not shortened.** On the maintainer's tablet the load to the menu is 22 to 26 s (2026-12-22).

## Assumptions

See the issue's `## Assumptions`; A1 is the open one.
