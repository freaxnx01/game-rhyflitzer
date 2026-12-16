# Test feedback 2026-12-16: Future tour, bridge and gondola

status: done

| # | Note | Att. | Topic | Kind | Disposition | Rationale / link | Status |
|---|---|---|---|---|---|---|---|
| 01 | No "U · Pontonbrücke bauen" hint when driving over the bridge (last station) | | Future mode / pontoon | Improvement (bug) | Issue | `pontoonBlocked` (game.js ~6235) is only true while riding the cable car (#1683), so the Rhine-bank prompt shows on the future bridge too | done: #2194 |
| 02 | In the gondola: does a hint appear that the left mouse button looks around? | | Future mode / cable car | Question | No action | Answered: aboard, the key bar `CABLE_BAR` shows "look around with the mouse" (`barLookMouse`, game.js ~2046, #581). Not verified in a browser | done: answered, no action |
| 03 | After the gondola, hints on how to get to / into the car | | Future mode / tour | Improvement | Issue | After the ride `tourHintDrueben` says to walk to the car (#2112), the arrow leads to it, but no key is named for boarding (Z gets back in, `footOut`) and the hint is gone after `tourHintSeconds` | done: #2195 |

## Raw notes

[#01] wenn man über die brücke fährt (letzte station) soll kein hinweis "U - Pontonbrücke bauen" erscheinen
[#02] in der gondel: kommt automatisch der hinweis, dass man mit linker maustaste sich umsehen kann?
[#03] nach der gondel sollten hinweise kommen, wie man zum/ins auto kommt
