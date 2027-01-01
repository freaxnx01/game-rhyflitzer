# Vehicles / aircraft session: status at 2027-01-01

Orchestration session in `.worktrees/vehicles` (branch `worktree-vehicles`). Replaces
`2026-12-13-plane-session-status.md` as the place to start; the lessons there still apply.

Nothing is in flight: no open PR from this session, no subagent, no uncommitted code. This branch sits on an old base
and only carries handoff notes. **Build in a fresh worktree from `origin/main`, never here.**

## Merged since 2026-12-16 (the main ones)

- Flying: rudder Q/E (#2134), latched bank (#2164), smooth roll (#2174), held-pull loops and roll in a loop (#2339),
  steep dive (#2340), inverted flight (#2580), windsock and wind board (#2330), airfield on the map.
- Aircraft: Venom cockpit (#2132) and bubble canopy (PR#2599), flight HUD (#2133), Hunter (PR#2718),
  Mirage III S (PR#2733), carrier on the Rhine (#2140, PR#2601).
- Ctrl+§ records the game with all its displays (PR#2772).
- Green wedge over the Rhine at Sisseln: the light profile now refines lifted meadow triangles, with the split edges in
  the field bake, FPB4 (PR#2788). Live since 2026-12-28 23:13, checked by comparing the served files with `main`.

## Open

| What | State | Next |
|---|---|---|
| #2748 / PR#2759: a false crash keeps the graphics on light | draft, checks green, review `request_changes`, the pipeline's self-fix did not finish | fix the two findings below |
| #2714: hangar at Schupfart | spec, wireframe and plan on main; `needs-human` | the user approves the wireframe; dispatch after the school visit |
| #2692, #2693, #2694, #2696, #2697, #2698, #2699, #2749: more aircraft | spec and plan on main; `needs-human` | after the school visit |
| #2751 boats, #2752 slow flyers | `needs-enrichment`; #2752 already has a spec | after the school visit |
| PR#2598: Venom canopy | old draft, red checks; PR#2599 merged for the same issue (#2594) | check that it is superseded, then close |
| Ctrl+§ recording | live, never run in a real browser: the automated tab capture timed out | short test by the user |
| YouTube upload "Airborne" | runs in the user's desktop session, state unknown here | – |

### PR#2759, the two review findings

Not checked against the code by this session, they are the reviewer's claims:

1. **high:** `shownProfile()` in `gfxprofile.js` is never called. `renderSettings()` in `game.js` still uses
   `gfxChoice() ?? GFX.profile`, so Settings shows "Full" while the game runs light after a crash, with a wrong reload hint.
2. **medium:** the `setgfx` change handler clears `GFX_STORE.spare` but not `GFX_STORE.crash`, so choosing "Full" by hand
   may not get the player out of the forced light profile.

### Hangar, when it is dispatched

The plan has cards for the Super Cub, the Venom and the Hunter. The Mirage III S was merged afterwards and needs its
card too. Re-check the names in the plan's Global Constraints against `main`.

## Decisions that hold

- Aircraft, boats and the hangar wait until after the school visit in January 2027. Until then: visual fixes, load and
  performance, videos.
- In-session PRs are merged on green without asking, after reading the diff; never `--admin`. Then compare the live
  files with `main`.
- Third-party models are unbranded and credited; the game stays non-commercial.
- A mesh or geometry change re-records both world fingerprints (`tests/test_world_fingerprint.py` and
  `tests/test_world_fingerprint_light.py`) in the same PR. A re-bake also needs `node pipeline/data_hashes.mjs`.

## Dates

The GitHub PAT expires on **2027-01-03 at 13:27 Zurich time**. If it is invalid, stop and tell the user; no other login.
