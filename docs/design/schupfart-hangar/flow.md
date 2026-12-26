# Hangar at Schupfart (#2714): flow

Status: **waiting for the owner's approval.**

## In and out

```mermaid
flowchart TD
  D[E at the hangar door, on foot or in the car] --> G{1952, multiplayer or a delivery?}
  J[J: Hangar row, from anywhere] --> G
  G -- yes --> T[Toast: the hangar is closed right now]
  G -- no --> V[Hangar view, the game stands still]
  V -- Back or Esc --> S[Exactly where you were, a flown aircraft flies on]
  V -- Get in, opened at the door --> R1[In the aircraft on the runway, car stays at the hangar]
  V -- Get in, opened from J --> R2[In the aircraft on the runway, car parked at the airfield]
```

In 1952 there is no door and no J row, so the toast is only a safety net there.

## One aircraft on the stage

```mermaid
stateDiagram-v2
  [*] --> settling: shown or paged to
  settling --> loading: 0.3 s without paging
  settling --> settling: paged on, nothing was fetched
  loading --> ready: files are here, model built
  loading --> failed: download failed
  failed --> loading: Try again
  loading --> settling: paged on, a late file is not shown
  ready --> settling: paged on, model released first
  ready --> [*]: Get in or Back, model released
  loading --> [*]: Back
  failed --> [*]: Back
```
