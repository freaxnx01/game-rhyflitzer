# Rudder on Q / E (#2134)

## Decided
- User, 2026-12-15: Q yaws the nose left, E right (like the helicopter's sideways keys).
- User, 2026-12-16: bank is latched (#2164, ←/→); the rudder must fit that control concept. Order: #2164 first (both change `planeInput`), then this.

## Control concept (planes, after #2164 and this issue)
←/→ A/D bank (latched) · ↓/↑ S/W pitch (springs back to trim) · Space/Alt throttle (latched) · **Q/E rudder (springs back, no latch)** · N nitro · R stand · B look back · C camera. A rudder is a pedal: yaw while held, nothing when released.

## Design
- `planeInput` returns `rudder` in [-1, 1]: `axis(held(['KeyE']), held(['KeyQ']))` (E = nose right).
- `stepAir`: `th += (yawFromBank + input.rudder · cfg.rudderYaw) · dt`, `rudderYaw: 0.35` rad/s flat (no roll coupling, no extra bank). The same "no turn inside a loop or a roll" guard drops the rudder. Below `vStall` the rudder is 0 (no airflow).
- Ground: `stepGround` ignores the rudder; ←/→ steers there. E stays "get out" on the ground (when stopped), Q stays blocked.
- `planeKeyAction(code, grounded)`: in the air E returns `'block'` (no "land first" toast), on the ground it returns `'leave'` as today. Q stays `'block'` (the car's Q does nothing in the plane); `keys.KeyQ`/`keys.KeyE` are set before the plane branch in the keydown handler, so `planeInput` still sees them.
- No touch control (touch stick has no yaw axis) — out of scope.
- #1939: roll key stays ←/→ held at full bank; Q is not used for it (the #1939 help-entry idea is dropped).

## Consequences
- E in the air no longer shows the "land first" toast.
- Help text `keyPlane` (en/de) and `CHANGELOG.md` change.
