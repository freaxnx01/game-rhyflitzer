# Patrol overview: refer to single findings (status 2027-01-01)

## Request (user, 2027-01-01)
"Was ist mit der Karte der abgefahrenen Strecke? Wie sehe ich die Gründe der Anomalieerkennung bei den
ntfy-Screenshots? Wie kann ich einzelne Screenshots referenzieren und gezielt nachfragen?"

## Done
- Overview page per night (map, findings, world progress), linked from the ntfy push.
- #2866 / PR#2871 merged (5faeb22c) and installed in `~/bin` + `~/.config/systemd/user/`: `rhyflitzer-patrol-explain.timer`
  (11:00, 15:00) adds missing explanations. Works from the night of 2027-01-02 on: older nights have no `night.json`.
- Triage: issues #2867 (terrainOverRoad), #2868 (sinking), #2869 (roadCrossfall), #2870 (lamps under Hardbrücke),
  all `needs-enrichment`; 86 findings set to in-progress. Not enriched, not dispatched.

## Facts
- The route map exists on the page (one per game): tonight / driven earlier / open, buttons "diese Nacht" / "ganze Welt".
  Dots link to their finding. It is not in the push itself; the push shows only the preview image.
- Each finding shows kind (e.g. `bridgeStep`) and the measured reason ("Deck 7.4 m über der Strasse"). The model's
  plain-language explanation is missing for 2026-12-31 and 2027-01-01 (usage limit).
- Each finding has a key = first 16 hex of sha256(fingerprint) (`Finding.key`, `patrol_page.py`); it is the image name
  `<key>.jpg` and the anchor `#f-<key>`. Its first 8 hex are the reference.

## Built (PR#2877, all four points approved by the user)
1. Every finding shows its reference with a copy button.
2. Opening `…/index.html#f-<key>` opens that finding and scrolls to it, also an older, hidden one.
3. `anomaly.py show|png` accept the reference (4 to 16 hex).
4. The page explains in German what each check measures.
5. Hochrhein findings get plain German lines, and a red arrow marks the spot in the aimed snapshot. Its tip stands 1 m over
   the ground so the ground grid's post stays visible (red = the road floats more than 0.3 m).

Judge Hochrhein pictures only with the real terrain: the tests block `terrain_hochrhein.mmh`, and then real gaps measure as 0.

## Status (2027-01-01, 12:00)
PR#2877 merged (27f62d80), `patrol_page.py` from main installed in `~/bin`. Page of 2027-01-01 was built before that and keeps
the old look. Address: `https://anomaly.home.freaxnx01.ch/overview/latest.html`; a night needs `/<day>/index.html` (404 without).
The ntfy push opens the night's page on tap.

## Next
1. 2027-01-02 after 11:00: did the night's push and page come out with references, and did the explain timer fill
   the explanations (`journalctl --user -u rhyflitzer-patrol-explain`, then the page)? "night.json: FileNotFoundError" was
   expected up to 2027-01-01 only. Look at one Hochrhein picture with the red arrow (first real run with it).
2. PROPOSED, not approved: Hochrhein in three parallel jobs like Zürich (12 instead of 4 areas per night). Touches
   `.github/workflows/patrol.yml` (Hochrhein is one job, real time, up to 12 areas as input) and `AREAS_PER_NIGHT` in
   `tools/nightly-patrol/nightly_patrol.py` (then reinstall in `~/bin`). Wait for the user's go.
   Progress on 2027-01-01: Zürich 35 of 189 areas at 9 per night (about 18 nights, 19 January), 91 of 986 km; Hochrhein 16 of
   285 at 4 per night (about 68 nights, 10 March), 7 of 419 km. One Hochrhein round covers only about 250 km (estimate).
   Kilometres are recorded since 2026-12-31 only. With three jobs: about 23 nights for the round.
3. Open issues, not started: #2826 (false "house floats": `checkHouse` measures along the rect, the walls stand on the OSM
   ring; commented), #2867 to #2870 (`needs-enrichment`, their 86 findings are set to in-progress).

## Notes
- Deploy: `docs/ci/nightly-timer.md`. `gh` only via `direnv exec /home/freax/repos/github/freaxnx01/public gh …`.
- A subagent saw `tests/test_patrol_mode.py::test_findings_survive_a_reload_…` fail; cause not investigated. CI on PR#2871 was green.
- Leave the untracked `docs/ai-notes/2026-12-*` files alone.
