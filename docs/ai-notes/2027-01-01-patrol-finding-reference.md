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

## Notes
- Deploy: `docs/ci/nightly-timer.md`. `gh` only via `direnv exec /home/freax/repos/github/freaxnx01/public gh …`.
- A subagent saw `tests/test_patrol_mode.py::test_findings_survive_a_reload_…` fail; cause not investigated. CI on PR#2871 was green.
- Leave the untracked `docs/ai-notes/2026-12-*` files alone.
