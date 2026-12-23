# Facade reference photos skill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A repo skill `facade-refs` that collects N/E/S/W reference photos of one building via Street View in the maintainer's Chrome (Claude-in-Chrome), with an image-search fallback.

**Architecture:** A pure-Python helper computes sides, viewpoints and Street View URLs from an OSM footprint; a second helper builds the contact sheet; `SKILL.md` drives the browser and the judgement (is the wall visible, which side does a search hit show).

**Tech Stack:** Python 3 stdlib (+ Pillow only for the contact sheet, from a throwaway venv), Overpass API, Claude-in-Chrome MCP tools.

**Spec:** `docs/superpowers/specs/2026-12-23-facade-refs-skill-design.md`

## Global Constraints

- Reference only: output in `~/facade-refs/<id>/`, never committed, uploaded or turned into textures.
- Budget ~20 page loads per building, max 3 viewpoint tries per side.
- Overpass requests send a `User-Agent` header (406 otherwise).
- SKILL.md ends with: "If you run into blockers, find a solution and update this skill for the future."

## Review Focus

- Footprint with many short edges (bays, notches) → sides still come from the longest wall per orientation, never a 0.5 m stub.
- A side facing no public way within 40 m → that side is reported as "no viewpoint", not a viewpoint inside another building.
- Bearings across 0°/360° (a wall facing 350°) → classified N, heading wraps correctly.
- Building id that is a relation/multipolygon → outer ring used.
- No Street View at the URL (Maps falls back to the map) → detected by the skill, fallback search used.

---

### Task 1: Viewpoint helper

**Files:** `.claude/skills/facade-refs/scripts/viewpoints.py`, `tests/test_facade_refs_viewpoints.py`

**Interfaces:**
- Produces: `sides(ring: list[tuple[float,float]]) -> dict[str, dict]` (keys `N`,`E`,`S`,`W`, each `{"a":(lat,lon),"b":(lat,lon),"normal_deg":float,"length_m":float}`, the longest wall per orientation; ring in lat/lon, any winding);
  `viewpoint(wall: dict, ways: list[list[tuple[float,float]]], min_m=10, max_m=40) -> dict | None` (`{"lat","lon","heading","pitch","fov","dist_m"}`, nearest way point in front of the wall within range, else `None`);
  `streetview_url(vp: dict) -> str` (`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=<lat>,<lon>&heading=<h>&pitch=<p>&fov=<f>`, heading 0-360, fov clamped 30-100);
  CLI `python3 viewpoints.py <osm-way-id>` → JSON with sides, viewpoints and URLs (fetches footprint and `highway=*` ways within 60 m from Overpass).

- [ ] **Step 1: Tests** — `test_sides_square_rotated_350` (square rotated 10° → wall with normal ~350° is `N`), `test_sides_ignores_stub_edges` (longest wall wins), `test_sides_winding_independent`, `test_viewpoint_none_when_no_way_in_front`, `test_viewpoint_heading_points_at_wall` (heading within 5° of reversed normal for a straight road parallel to the wall), `test_streetview_url_wraps_and_clamps`.
- [ ] **Step 2:** `python3 -m pytest tests/test_facade_refs_viewpoints.py -q` → FAIL (module missing).
- [ ] **Step 3:** Implement with a local equirectangular projection around the ring centroid; outward normal from winding; fov = `2*atan(length/2 / dist)` in degrees plus 10 % margin; pitch 10.
- [ ] **Step 4:** Tests PASS; `python3 viewpoints.py 171822808` prints four sides for the Gemeindehaus.
- [ ] **Step 5:** Commit `feat(skills): viewpoint helper for facade reference photos`.

### Task 2: Contact sheet helper

**Files:** `.claude/skills/facade-refs/scripts/contact_sheet.py`

**Interfaces:**
- Produces: CLI `python3 contact_sheet.py <dir>` → writes `<dir>/contact.jpg`, a grid with one row per side (N,E,S,W) of the `<side>-<n>.png|jpg` files, each tile labelled with side and file name; a side with no file shows a grey "—" tile.

- [ ] **Step 1:** Implement with Pillow (run from a throwaway venv, `python3 -I`).
- [ ] **Step 2:** Run on a temp dir with three dummy images → `contact.jpg` shows 4 rows, W grey.
- [ ] **Step 3:** Commit `feat(skills): contact sheet for facade reference photos`.

### Task 3: SKILL.md

**Files:** `.claude/skills/facade-refs/SKILL.md`

- [ ] **Step 1:** Write the skill (frontmatter `name: facade-refs`, German+English trigger description: "Fassadenfotos", "Street View", "Nord/Süd/Ost/West", "Vorlage für Fassade"). Body: intent and the reference-only rule; tool loading (one ToolSearch with tabs_context_mcp, tabs_create_mcp, navigate, computer, find, javascript_tool, gif_creator, upload_image); browser choice (two may be connected — ask if unclear); flow from the spec steps 1-6 calling the two helpers; how to judge a shot (wall visible, unobstructed, not a map fallback); fallback search; output layout and `notes.md` fields; budget; no login/settings changes; the self-improving closing line.
- [ ] **Step 2:** Commit `feat(skills): facade-refs skill`.

### Task 4: Acceptance run and screenshot-to-disk method

**Files:** `.claude/skills/facade-refs/SKILL.md` (record the working screenshot-to-disk method and any blocker fixes)

- [ ] **Step 1:** Run the skill on `gemeindehaus-sisseln` (OSM way 171822808) in the maintainer's Chrome.
- [ ] **Step 2:** Result: `~/facade-refs/gemeindehaus-sisseln/` holds images for all four sides or `notes.md` gives a reason per missing side; `contact.jpg` sent to the user.
- [ ] **Step 3:** Write the method that got pixels to disk and any fixes into SKILL.md; commit `docs(skills): facade-refs acceptance run notes`; PR (docs/skill only), merge on green.
