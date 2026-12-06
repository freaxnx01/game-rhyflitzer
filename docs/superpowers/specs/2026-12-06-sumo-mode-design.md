# Sumo mode: push the other car out of a ring (#1165)

Status: approved in brainstorming with the maintainer on 2026-12-06.

## Why

After a multiplayer checkpoint race, the testers (the maintainer and their daughter) said it was fun, but they lost sight of each other quickly. They want a mode where they stay close and bump each other. Car-to-car contact already works: `netbump.js` gives a mass-weighted push, and one-sided hits are relayed (#836, #1007, #1008). Sumo builds a short, two-player duel on top of that.

## Goals

- A third lobby start next to *Drive together* and *Start race*: **Sumo**, for exactly **two** players.
- One match is **best of 3**: the first player to win 2 rounds wins.
- The **ring** stands at a **different place each match**. The host draws the place from a curated list of open, flat spots. All rounds of a match take place there. A rematch draws a new place.
- Free car choice, within the host's class as today. Weight matters, because the push is already mass-weighted.

## Non-goals

- No 3–4 player Sumo. With more than two players in the lobby, the Sumo button is shown but disabled, and a hint says "only for two players".
- No new collision physics. Sumo uses the existing `netbump.js` contact as it is.
- No knockable ring border. Tyre stacks do not sync yet (#1418).
- No nitro rules of its own. Nitro behaves as in a free drive until #657 decides otherwise.
- No Fahnenklau (#1164). It may reuse the parts built here, but it is a separate issue.

## Anti-goals (would count as failure even if it technically works)

- The two devices disagree on who won a round. Only the host decides, and both screens show the host's verdict.
- A round can be won by a car that was never in the ring, e.g. a guest who drives off before the countdown ends.
- The ring stands somewhere a car cannot drive: in a building, on a slope or in water.

## Rules (decided)

| Rule | Decision |
|---|---|
| Players | exactly 2 |
| Match | first to 2 round wins (best of 3) |
| Place | drawn by the host per match from a curated list; a rematch draws again (and avoids the previous place when there is more than one) |
| Ring | circle, **40 m diameter** (radius 20 m), drawn as a glowing line on the ground in the checkpoint ring style, plus a floating "Sumo" sign visible from far away |
| Round start | both cars are placed inside the ring, facing each other across the centre, then the shared 3-2-1-Los! countdown (as in the race, `RACE.countdown`, cars held) |
| Out | a round is lost when the **car's centre** crosses the ring line |
| Draw | both out within **0.5 s** → the round is replayed and does not count |
| Time limit | **60 s** per round; if nobody is out by then, the car **closer to the centre** wins the round |
| Damage | off in Sumo: a car cannot be wrecked |
| HUD | round score (e.g. `1 : 0`) and round time left at the top; an edge indicator that shows how close your own car is to the ring line |
| Match end | result screen with the winner, **Rematch** (new place) and **Back to lobby**, the same host buttons as after a race |

## How it fits the existing code

- **Lobby** (`renderLobby`, `index.html` ~7891): a third host button `#mpsumo` next to `#mpgo` / `#mprace`. It is enabled when `canStart(lobby)` is true and there are exactly 2 players.
- **Start message** (`netcodec.js` `START_MODES`, `parseStart`): add mode `'sumo'`, carrying `t0` and `now` like `'race'`, plus `spot`, the index of the drawn place in the curated list. Bump `CODE_VERSION`, because old builds must not join a game that can send it.
- **Session** (`netStartSession`): `mode === 'sumo'` starts a cruise-like run (no checkpoints, no single-player race clock), sets `NET.sumo`, and places the car on its ring start pose (slot 0 or 1).
- **Pure rules module** `netsumo.js` (new, no DOM, no three.js, node-tested like `netrace.js`):
  - the curated `SUMO_SPOTS` list `{ n, x, z }` per region (`hochrhein` only for now);
  - `drawSpot(rng, previous)`;
  - `ringStart(spot, slot)` → `[x, z, th]`: 12 m from the centre on opposite sides, facing the centre;
  - `isOut(spot, x, z)`;
  - `judgeRound(state, poses, now)`: out, draw, time limit, closer to the centre;
  - the match state `{ spot, round, score: [a, b], phase, t0, outAt }` with `createMatch`, `nextRound` and `matchOver`.
- **Host verdict message** `sumo` (new in `netcodec.js`, validated like `board`): `{ round, score: [a, b], phase: 'count' | 'fight' | 'won' | 'draw' | 'over', winner?, t0? }`. The host is the only sender, and a guest's `sumo` message is refused (counted in `NET.bad`). Between rounds the host sends a new `t0`, and both devices put their car back on its ring start pose and hold it through the countdown (reuse `netHeld` / `stepNetRace`'s countdown display).
- **Judging on the host**: the host checks its own car pose and the guest's latest sampled pose (`sampleRemote`) every step while `phase === 'fight'`. The out test uses the car centre against the radius.
- **Damage off**: while `NET.sumo` is active, the car takes no damage. Guard the places that add to `P.dmg`, or the wall/bump hook, with one check.
- **Result and rematch**: reuse `#mpresult`, `#mprematch` and `#mpback`. `netRematch` starts a new Sumo match, not a race, when the last session was Sumo.
- **Mode switch (#1110)**: *Back to lobby* already ends any session. Sumo needs no extra handling beyond `netEndSession` clearing `NET.sumo`.
- **i18n**: every new string goes in `strings.js` in `de` and `en`.

## Settled after the builder check (agent's calls, the maintainer may overrule)

- **Who judges "out", and on which pose.** Each device judges **its own car**, as with the race checkpoints: the device sees its own exact position and has no lag. A guest that detects its own exit sends `{ type: 'sumoout' }`. The host stamps the time on its own clock and accepts the claim only when a buffered pose of that guest from the last second lies within 3 m of the ring line or outside it (sanity check, like `nearPoint`). The host judges its own car locally. A guest can never claim the host is out. If the guest's pose stream goes stale (no pose for 2 s) during a fight, the host does not invent a verdict. It waits, and a link drop is handled as a forfeit (below).
- **When judging starts.** Exit detection is active only between **Los!** and the round verdict. During the countdown both cars are held on their ring start poses (`netHeld`), so a car can never be "out" before the fight starts. An exit claim the host receives before Los! is refused.
- **Draw timing.** Both exits are stamped on the host clock (the host's own exit, and a guest claim on arrival). Two exits within 0.5 s of each other → draw, the round is replayed. After the first exit, the host waits 0.5 s before it announces the winner, so a near-simultaneous second exit can still turn the round into a draw.
- **Time-limit tie.** If both cars are equally close to the centre (within 0.5 m of each other), the round is a draw and is replayed. The host uses its own pose and the guest's latest received pose.
- **Between rounds.** The verdict banner ("Runde an X", "Unentschieden") shows for **3 s**. Both cars may keep driving during it. Then the host sends a new `t0`, both cars are put back on their ring start poses and held through the countdown. Every round, replays included, uses the same spot.
- **Slots.** The slot is the lobby id order: the lower id gets slot 0, which in practice is the host. The slots do not swap between rounds.
- **Disconnect.** If one player leaves or the link drops mid-match, the other player wins the match by **forfeit**, and the result screen says so. No third player can join during a Sumo session: the invite is already hidden while a session runs.
- **Damage off.** Only damage is off: `P.dmg` does not rise and the car cannot be wrecked. A guard in `hurt()` is enough. Tipping over, bump sounds and the push stay as they are. A tipped car that has not crossed the line is still in.
- **Spot curation.** Hand-picked spots are fine. Each spot is checked by a node test against the terrain and world data (flatness, no building, water, rail or bridge in the 60 m circle), so a bad spot fails the test instead of a playtest.

## The spot list (left to the builder, with criteria)

The builder curates **at least 4** spots in the Hochrhein world. Each spot must meet all of these:

- a flat area that holds the 40 m ring plus a 10 m margin (terrain range ≤ 0.5 m over the 60 m circle);
- no building, water, wood, rail or bridge inside the 60 m circle;
- reachable by car from a road, because a player who loses the ring area after the match should be able to drive on.

Two spots are wanted by the maintainer:

- **near the Straussenfarm Sisseln** (`landmarks.js:54`; an open field next to it, not inside the paddock fence);
- **the Crash-Platz** meadow (`crashyard.js`, 110 × 44 m). The ring must not overlap the knock-prop rows, so use the free part of the run-up lane or move the ring beside the yard.

Find the rest the same way the Crash-Platz was found: scan the terrain for flat, empty circles (see the comment at the top of `crashyard.js`). Record each spot with a comment that gives its source.

## Calls left to the builder

- The exact look of the ring line and the sign, which reuses the checkpoint ring materials (`cpMat`).
- The exact form of the edge indicator: a bar, a ring gauge or a colour tint. It must be readable on a phone in landscape.
- The camera at round start: the chase camera behind the own car, facing the opponent, is enough.
