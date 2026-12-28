// #1763: the page's state fingerprint, for the page tests that share one loaded page. `__poc.stateFingerprint()` reads the raw values
// off the page and this module turns them into plain data that two readings compare with ==: numbers rounded so float noise does not
// differ, id lists sorted. tests/poc_shared_page.py takes one right after a fresh load and again after every `__poc.reset()`; any
// differing field means the reset left something behind, and the test page is loaded afresh instead of carrying the state on.

const roundTo = (value, step) => Number((Math.round(value / step) * step).toFixed(6));

/** The fingerprint of `raw` (see main.js `stateFingerprint` for the fields): rounded numbers, sorted lists, nothing else carried. */
export function buildFingerprint(raw) {
  return {
    backend: raw.backend,
    pose: {
      x: roundTo(raw.pose.x, 0.1), y: roundTo(raw.pose.y, 0.1), z: roundTo(raw.pose.z, 0.1),
      th: roundTo(raw.pose.th, 0.01), speed: roundTo(Math.abs(raw.pose.speed), 0.1)
    },
    tiles: [...raw.tiles].sort(),
    buildingsLayers: raw.buildingsLayers,
    queued: raw.queued,
    building: raw.building,
    facadeMode: raw.facadeMode,
    time: raw.time,
    wet: raw.wet,
    rain: raw.rain,
    spot: raw.spot,
    camera: raw.camera,
    fly: raw.fly,
    map: raw.map,
    mapFull: raw.mapFull,
    audio: raw.audio,
    debug: raw.debug,
    recording: raw.recording,
    recordingsSaved: raw.recordingsSaved,
    driving: raw.driving,
    driveSnaps: raw.driveSnaps,
    teleporting: raw.teleporting,
    patrol: { running: raw.patrol.running, paused: raw.patrol.paused, findings: raw.patrol.findings, panelHidden: raw.patrol.panelHidden },
    jumpOpen: raw.jumpOpen,
    cleanView: raw.cleanView,
    spotLabel: raw.spotLabel,
    storageKeys: [...raw.storageKeys].sort(),
    maxBuildMs: roundTo(raw.maxBuildMs, 0.1),
    maxStepMs: roundTo(raw.maxStepMs, 0.1),
    viewport: { w: raw.viewport.w, h: raw.viewport.h }
  };
}
