# Feedback 2026-12-01: multiplayer playtest (second round)

status: done

| # | Note (normalized, short EN) | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | The pontoon bridge does not work at all any more, at least in free drive together | | area:multiplayer (+ area:world) | Improvement (bug) | Issue (#1278) | Not reproduced: on main 8be8b0ac `test_pontoon.py::test_prompt_and_u_build_a_bridge_to_the_far_road` and `test_multiplayer_pontoon.py` (host lays, guest sees and toggles) pass on the real Hochrhein world. Tester follow-up: no U prompt and U did nothing, away from any bridge. Likely an earlier bridge elsewhere: one deck at a time, and U away from it returns silently (`pressPontoon`, `pontoonPrompt`). | done |
| 02 | The fire engine's siren is not visible to the other player | | area:multiplayer (+ area:vehicles) | Improvement (bug) | Issue (#1279) | Confirmed gap: the pose flags are `visible, head, brake, left, right, nitro, horn` (`netsync.js:19`); `SIREN_S.on` (key 2) is never sent. No open issue. | done |
| 03 | A flare or firework in multiplayer to show "here I am" | | area:multiplayer | New feature | Issue (#1280) | Nothing like it exists; the Ferris wheel's fireworks (`ferris.js:19`, keys 3/4) could be reused as the effect. No open issue. | done |
| 04 | The multiplayer race display (own place, opponents, checkpoints) is small and all on one line; make it clearer and more prominent | | area:multiplayer (+ area:ui) | Improvement | Issue (#1281) | #1119 (closed) added the opponents' checkpoints and distance to the same line; a layout redesign is new. Design work (Fable). | done |
| 05 | With the new one-code connect, PC and the other device in the same LAN/WLAN still only connect with the PC on a WireGuard VPN to Germany | | area:multiplayer | Improvement (bug) | No action, commented on #1193 | Same symptom as #1193 (open, waits for webrtc-internals dumps); #1228's relay only replaced the code exchange, the media path is still STUN only. Comment: still happens after #1228. | done |

## Raw notes

- [#01] Pontonbrücke scheint jetzt gar nicht mehr zu gehen, zumindest im gemeinsamen Herumfahren nicht.
- [#02] Und beim Feuerwehrauto ist mir aufgefallen, dass Sirene nicht sichtbar ist für den anderen Spieler.
- [#03] Cool wäre noch, wenn man im Multiplayer so wie eine Signalrakete oder Feuerwerk zünden könnte, um zu zeigen, hier bin ich.
- [#04] Die Multiplayer-Anzeige, welcher Platz man hat oder der Gegner und Checkpoints finde ich irgendwie ziemlich klein und alles auf einer Zeile, das ist mir zu unübersichtlich, das muss besser dargestellt werden, etwas prominenter.
- [#05] Dazu kommt das mit dem neuen Multiplayer-Connect-Modus mit nur einem Code, habe ich immer noch das Problem, dass ich in meinem LAN/WLAN auf dem PC WireGuard VPN auf einen deutschen Server machen muss und nur dann klappt die Verbindung.
