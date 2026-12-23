# Facade reference photos skill (`facade-refs`) — design

Date: 2026-12-23 · Status: draft, awaiting maintainer approval

## Intent

For landmark facades (#2558 showed the value) the maintainer currently supplies photos by hand. A skill should collect
**reference photos of one building from all four sides (N/E/S/W)** by remote-controlling Google Maps Street View in the
maintainer's own Chrome via the Claude-in-Chrome extension, falling back to a Google image search where Street View has no
view. The folder it produces is the input for deriving windows, doors, colours and materials of a facade.

## Decided (maintainer, 2026-12-23)

- **Reference only.** Images are looked at to derive the facade; they are never shipped, committed, cropped into textures
  or uploaded anywhere. Output stays local, outside the repo.
- **Approach A: Claude-in-Chrome extension** in the maintainer's real browser (no headless browser, no Static API key).

Approaches considered: B headless GPU browser (Google consent/bot pages, reads as scraping), C Street View Static API
(clean but needs a Google Cloud billing account). Rejected for those reasons.

## Goals / non-goals / anti-goals

- Goal: per building one folder with the best 1-3 shots per side, a contact sheet and notes, in a few minutes.
- Non-goal: textures, photogrammetry, rectification (that is the Mapillary pipeline #1388 for licensed imagery).
- Anti-goal: bulk harvesting. Few, targeted page loads (budget ~20 per building), one building per run unless asked.

## How it works

1. **Input:** a landmark id from `landmarks.yaml`, an OSM way id, or a name + village.
2. **Footprint and sides:** read the outline from OSM (Overpass, with a User-Agent header) or the landmark GLB/swisstopo.
   Group the walls by outward normal into N/E/S/W; per side take the longest wall as target.
3. **Viewpoint per side:** a point on the nearest public way (OSM `highway=*`) in front of that wall, 10-40 m away;
   heading = bearing from viewpoint to the wall centre, pitch ~5-15°, fov from wall width and distance.
4. **Street View:** open
   `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=<lat>,<lon>&heading=<h>&pitch=<p>&fov=<f>`
   in a tab of the extension, wait for the panorama, hide the UI clutter where possible, screenshot. Look at it: is the
   target wall visible and unobstructed? If not, retry from another viewpoint (±15-30 m along the way, other road),
   max 3 tries per side. Note the capture date Street View shows.
5. **Fallback:** where no panorama shows the side, Google image search (`<name> <village>`, also the municipality website
   and Wikimedia Commons); pick candidates, assign each to a side by comparing with the orthophoto/OSM context
   (roads, neighbours, roof shape). Record the page URL.
6. **Output:** `~/facade-refs/<id>/` with `N-1.png`, `S-1.png`, … , `contact.jpg` (labelled grid) and `notes.md`
   (per image: side, source, URL, capture date/year, confidence; sides with nothing found). Report the folder path and
   send the contact sheet to the user.

## Constraints

- Claude-in-Chrome: load all tools in one ToolSearch; start with `tabs_context_mcp`, own new tab; two browsers may be
  connected (PC, Chromebook): use the one the user names, ask if unclear. No alerts/dialogs.
- Accept Google's consent page only if the user has already accepted it in that browser; never log in or change settings.
- Nothing from the output folder goes into git, issues, PRs or chats beyond the user's own session.
- Self-improving: the skill ends with "If you run into blockers, find a solution and update this skill for the future."

## Left to the builder

- How the screenshot pixels reach disk (extension screenshot → file; e.g. `gif_creator` single-frame export or
  `upload_image` path) — first spike; record the working method in the skill.
- Exact fov/pitch formulas; contact sheet tool (ffmpeg tile or PIL).
- First run: `gemeindehaus-sisseln` as acceptance test (all four sides or a stated reason per missing side).
