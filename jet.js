// #1946: the de Havilland Venom J-1648 as a flyable jet -- the Super Cub's flight model (plane.js) on the jet's own
// numbers, plus the flyer table game.js reads to tell the two apart. Pure (no three.js, no DOM), tested with
// `node --test tests/jet.test.mjs`. venommesh.js builds the flying twin, game.js wires the mode up.
// Spec: docs/superpowers/specs/2026-12-12-venom-jet-flight-design.md
import { PLANE, STAND, RUNWAY, PLANE_CAMS, PLANE_SIDE, runwayFrame } from './plane.js';
import { CUB_EYE, COCKPIT, ROOF, GAUGE } from './cubshape.js';   // #2132: the Cub's own dial scale and the cabin edges cockpitNdc probes
import { JET_GAUGE, cockpitAt } from './jetcockpit.js';          // #2132: the jet's dial scale and its cockpit numbers
import { VENOM, podRadius } from './venom.js';

// 10.5 / 0.06 = 175 m/s top speed (3.5x the Cub's 50), 262 m/s with the afterburner's 1.5x thrust. yawV is new in
// stepAir: the jet turns as tightly as it would at 60 m/s, so a full circle takes about 25 s instead of 165.
// #1939: a ~7 s, ~160 m loop from 80 m/s (probe: slowest 51 m/s at throttle 0); a bank key held 0.6 s at full bank rolls from 45 m/s (its vFull)
export const JET = { ...PLANE, accel: 10.5, drag: 0.06, brake: 8, vRotate: 38, vLiftAuto: 48, vStall: 32, vFull: 45,
  groundPitch: 0, rollMax: 1.0, rollRate: 2.5, yawV: 60, stallSink: 9, softSink: 4, crashSink: 8, reachCar: 15, reachFoot: 8,
  vLoop: 80, loopRate: 0.8, vRoll: 45,
  topH: 2.3 };   // #2140: the fin's tip (VENOM.fin.y1 3.4) over the wheels' datum (JET_LIFT 1.15), rounded up

// how high the display jet's main wheels stand over the grass: the flying twin's airframe is sunk by this much inside
// its group, so the group's origin is the point the wheels roll on -- the frame every plane state (plane.js) is in
export const JET_LIFT = VENOM.gear.wheelY - VENOM.gear.main.r;

// a pose on the runway centreline, `inset` metres back from threshold 25 (RUNWAY.b), nose towards threshold 07 (RUNWAY.a)
export function standOnRunway(inset) {
  const [ax, az] = RUNWAY.a, [bx, bz] = RUNWAY.b, { len } = runwayFrame(bx, bz);
  const ux = (bx - ax) / len, uz = (bz - az) / len, along = len - inset;
  return { x: ax + ux * along, z: az + uz * along, th: Math.atan2(az - bz, ax - bx) };
}
// the flying twin waits at the strip's east end, with about 500 m of runway ahead of it; #2376: game.js puts it this
// far in from whichever end has the headwind (wind.js endPose), JET_STAND is the no-wind default
export const JET_INSET = 30;
export const JET_STAND = standOnRunway(JET_INSET);

// the pilot's eye in the twin's group frame: on the centre line under the canopy, a head's height over the pod's top deck
const podAxisY = VENOM.belly + VENOM.pod.h / 2;
const podTop = (x) => podAxisY + podRadius(x) * VENOM.pod.h / VENOM.pod.w;
const EYE_X = 2.1, EYE_OVER_DECK = 0.2;
export const JET_EYE = { x: EYE_X, y: podTop(EYE_X) + EYE_OVER_DECK - JET_LIFT, z: 0 };

// the jet is 9.7 m long over the Cub's 6.9 and spans 12.7 over 10.7, so every static camera distance is the Cub's x 1.4.
// camSpeedDist (#2015) is the speed term instead: the Cub's 0.1 x 50 / 175, its top speed over the jet's, so the jet
// still pulls back only a fair share of the frame at its own much higher speed.
// #2691: a longer jet takes the same table at its own scale and speed term (the Hunter's, hunter.js)
export const jetCams = (scale, camSpeedDist) => Object.fromEntries(Object.entries(PLANE_CAMS).map(([k, cam]) => [k,
  { ...cam, camDist: cam.camDist * scale, camH: cam.camH * scale, camAhead: cam.camAhead * scale, camUp: cam.camUp * scale, camSpeedDist }]));
export const jetSide = (scale) => ({ ...PLANE_SIDE, off: PLANE_SIDE.off * scale, up: PLANE_SIDE.up * scale, aimUp: PLANE_SIDE.aimUp * scale });
export const JET_CAMS = jetCams(1.4, 0.03);
export const JET_SIDE = jetSide(1.4);

// #1994: the flying twin's gear -- up above 15 m AGL, down below 10 m, holding its state in between (hysteresis, so a
// low pass under 15 m does not flicker the gear). On the ground it is always down.
export const GEAR = { up: 15, down: 10 };
export function gearDown(wasDown, ground, agl, cfg = GEAR) {
  if (ground) return true;
  return wasDown ? agl <= cfg.up : agl < cfg.down;
}

// #2132: where __mm.cockpitNdc() reads each aircraft's cabin off, as [x, y] in the aircraft's own frame. The Cub's five
// have been the same points since #1866/#1927: the glareshield's rear top edge, the windshield's top rail, the cowl's
// end, the glareshield's front edge and the first dial's top.
const CUB_GAUGE = COCKPIT.gauges[0];
const CUB_PROBE = { panelTop: [0.55, 1.42], topRail: [0.5, ROOF], cowlEnd: [2, 1.36], shieldFront: [1.0, 1.42], gaugeTop: [CUB_GAUGE.x, CUB_GAUGE.y + CUB_GAUGE.r] };
const JET_PROBE = cockpitAt(JET_EYE).probe;

// what PLANE.kind picks: the flight config, the stand a fresh aircraft starts on, the camera configs, the side view and
// the pilot's eye. `board` is where E boards it from -- the Cub has none, it is boarded at its own stand.
// #2132: `gauge` is the dial table gaugeAngles reads the needles off, `probe` the points cockpitNdc projects.
export const FLYERS = {
  cub: { cfg: PLANE, stand: STAND, cams: PLANE_CAMS, side: PLANE_SIDE, eye: CUB_EYE, gauge: GAUGE, probe: CUB_PROBE },
  venom: { cfg: JET, stand: JET_STAND, cams: JET_CAMS, side: JET_SIDE, eye: JET_EYE, board: { x: VENOM.at[0], z: VENOM.at[1] }, gauge: JET_GAUGE, probe: JET_PROBE,
    jet: true },   // #2691: what both jets share is asked of this flag, not of the kind
};
