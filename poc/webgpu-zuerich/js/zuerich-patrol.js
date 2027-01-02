// #1535: the patrol mode (?patrol=1 or P). The car drives itself along a route of loops around a centre (zuerich-patrol-route.js,
// zuerich-autopilot.js), and every house, water sample, deck end and road it passes within SCAN_RADIUS is measured
// (zuerich-patrol-checks.js). The findings appear in a panel, newest first, each with a button that beams the car there. The
// maths is in the pure modules; this one wires them to the car, the DOM and window.__poc.patrol.
import { patrolRoute, PATROL_RADIUS, maxPatrolRadius } from './zuerich-patrol-route.js';
import { createPath, pointAt, createAutopilot } from './zuerich-autopilot.js';
import {
  createFallWatch, checkCarInGround, stuckFinding, createFindings, createViewpoints, KIND_LABELS, checkCarBody, carChecksApply, carGroundOf, drawnGroundOf,
  checkLandmark
} from './zuerich-patrol-checks.js';
import { RIDE_HEIGHT } from './zuerich-body.js';
import { createTileFeed, whenSettled } from './zuerich-patrol-tiles.js';
import { STORAGE_KEY, findingsReport, storedFindings, restoredFindings, parseFindingsReport } from './zuerich-patrol-report.js';

const SCAN_RADIUS = 60;     // m around the car in which things are measured
const ROAD_MARGIN = 200;    // m of roads past the radius the route may use (maxPatrolRadius keeps it inside the load ring)
const SCAN_EVERY = 0.25;    // s between two scans
const LIST_MAX = 150;
const VIEW_ROADS = 50;      // m around a finding in which roads give a viewpoint
const SHOW_TURN = 0.3;      // rad the car is turned off the finding when beamed there, so it does not hide the spot from the chase camera       // findings drawn in the panel (all stay in window.__poc.patrol.findings)

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const km = (metres) => (metres / 1000).toFixed(1);
const copyPose = (P) => ({ x: P.x, z: P.z, th: P.th });

function panelHtml() {
  const counts = Object.entries(KIND_LABELS)
    .map(([kind, label]) => `<span class="patrol-count" data-kind="${kind}">${escapeHtml(label)} <b>0</b></span>`).join('');
  return `<div class="patrol-head"><strong>Patrouille</strong> <span class="patrol-progress"></span>
    <button type="button" data-act="pause">Pause</button><button type="button" data-act="stop">Ende</button></div>
    <div class="patrol-counts">${counts}</div>
    <div class="patrol-tools"><button type="button" data-act="copy">Funde kopieren</button>
    <button type="button" data-act="clear">Liste leeren</button> <span class="patrol-copied" hidden>kopiert</span></div>
    <ol class="patrol-list"></ol>`;
}

function findingHtml(finding) {
  return `<li data-kind="${finding.kind}"><button type="button" data-show="${escapeHtml(finding.key)}">Hin</button>
    <span class="patrol-kind">${escapeHtml(finding.label)}</span> ${escapeHtml(finding.text)}
    <span class="patrol-xz">x ${finding.x.toFixed(0)} · z ${finding.z.toFixed(0)}</span></li>`;
}

/**
 * The patrol: `drive` is the autopilot for car.update (null while off or paused), `observe(dt)` runs the checks after the car
 * moved. `panel` is the overlay element, `say(text)` shows a short message, `mark(finding | null)` marks a finding in the scene.
 * `houses` is what zuerich-buildings.js drew per building and `facadeMode()` the facade mode on screen (#1547). The findings are
 * kept in `storage` (localStorage) and come back after a reload; "Funde kopieren" puts them on the clipboard with `version`.
 * `onFinding(finding, view)` (#2631) is called for every finding as it is accepted (once per fingerprint), with the
 * viewpoint `Hin` would beam the car to -- the shared reporter (anomalyreporter.js, wired in main.js) posts it to the
 * anomaly service; it must never throw into the patrol.
 */
export function createPatrol({
  view, world = view, load = 1500, grid, failedIds = () => [], budgetMs = () => 4, car, panel, houses = () => [], facadeMode = () => 'procedural', say = () => {}, mark = () => {},
  storage = null, version = '', landmarks = () => [], onFinding = null
}) {
  const bridges = view.bridges;
  const carGround = carGroundOf(view, grid && drawnGroundOf(world, grid));   // #2795: the floor of a cutting's corridor; #2868: else the terrain as drawn
  const feed = createTileFeed({ world, view, houses, facadeMode, radius: SCAN_RADIUS, grid });
  let startToken = 0;
  const checkedLandmarks = new Set();   // #1941: checkLandmark runs once per model, the first time it reports loaded
  const viewpoints = (target) => createViewpoints(view.roadsNear(target.x, target.z, VIEW_ROADS))(target);
  let run = null;          // { route, path, cumulative, pilot, fall, centre, r }
  let paused = false;
  let parked = null;       // where the car was when the patrol paused; it goes on from there
  let findings = createFindings();
  let lastRun = null;      // { centre, r } of the patrol the findings come from, for the clipboard header
  let scanClock = 0;
  let drawn = -1;

  panel.innerHTML = panelHtml();
  const list = panel.querySelector('.patrol-list');
  const progressText = panel.querySelector('.patrol-progress');
  const pauseButton = panel.querySelector('[data-act="pause"]');
  const copied = panel.querySelector('.patrol-copied');
  let copiedTimer = 0;

  // #1547: the findings survive a reload: every new one is stored, and the panel shows the stored ones on load
  function save() {
    try {
      storage?.setItem(STORAGE_KEY, storedFindings({ run: lastRun, findings: findings.list }));
    } catch {
      // storage full or blocked: the findings stay on the page
    }
  }

  function restore() {
    let text = null;
    try {
      text = storage?.getItem(STORAGE_KEY) ?? null;
    } catch {
      return;
    }
    const kept = restoredFindings(text);
    lastRun = kept.run && { ...kept.run, r: Math.min(kept.run.r, maxPatrolRadius(load)) };
    for (const finding of [...kept.findings].reverse()) findings.add(finding);
    if (findings.size > 0) panel.hidden = false;
  }

  function clear() {
    findings = createFindings();
    lastRun = run ? { centre: run.centre, r: run.r } : null;
    drawn = -1;
    mark(null);
    try {
      storage?.removeItem(STORAGE_KEY);
    } catch {
      // nothing stored to remove
    }
  }

  /** The clipboard text of the findings so far (zuerich-patrol-report.js). */
  function report() {
    return findingsReport({ findings: findings.list, labels: KIND_LABELS, version, date: new Date(), run: lastRun });
  }

  function copyFallback(text) {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand('copy');
    area.remove();
    return done;
  }

  async function copy() {
    const text = report();
    let done = false;
    try {
      await navigator.clipboard.writeText(text);
      done = true;
    } catch {
      done = copyFallback(text);
    }
    copied.textContent = done ? 'kopiert' : 'Kopieren ging nicht';
    copied.hidden = false;
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { copied.hidden = true; }, 2000);
    return done;
  }

  function add(finding) {
    if (!finding) return;
    const view = finding.view ?? viewpoints({ x: finding.x, z: finding.z }) ?? { x: finding.x, z: finding.z, th: car.P.th };
    if (!findings.add({ ...finding, view, at: run ? Math.round(run.pilot.s) : null, mode: facadeMode() })) return;
    save();
    onFinding?.(finding, view);   // #2631: a new finding, accepted once -- the reporter takes it from here
  }

  function render() {
    progressText.textContent = run
      ? `Runde ${ringAt() + 1}/${run.route.rings} · ${km(run.pilot.s)} / ${km(run.path.length)} km`
      : 'aus';
    pauseButton.textContent = paused ? 'Weiter' : 'Pause';
    if (drawn === findings.size) return;
    drawn = findings.size;
    for (const kind of Object.keys(KIND_LABELS)) panel.querySelector(`[data-kind="${kind}"] b`).textContent = String(findings.counts[kind]);
    list.innerHTML = findings.list.slice(0, LIST_MAX).map(findingHtml).join('');
  }

  // The loop the car is on: the route's ring index at the point nearest its progress.
  function ringAt() {
    if (!run) return 0;
    const s = run.pilot.s;
    let i = 0;
    while (i < run.route.pts.length - 1 && run.cumulative[i + 1] <= s) i++;
    return run.route.ring[i];
  }

  // Counted steps (zuerich-patrol-tiles.js) until the frame's build budget is used up, like the streamer's tick: one step per frame
  // would take minutes on a slow renderer, a clock-free loop would not be bounded.
  function stepTiles() {
    const until = performance.now() + budgetMs();
    do feed.step(); while (feed.pending > 0 && performance.now() < until);
  }

  function autopilot(P, dt) {
    if (!run) return null;   // finished or stopped earlier in this frame's steps
    const { input, snap } = run.pilot.step(P, dt);
    if (snap) {
      if (snap.reason === 'stuck') add(stuckFinding(copyPose(P)));
      car.setPose(snap);
      run.fall.reset();
    }
    if (run.pilot.done) finish();
    return input;
  }

  function finish() {
    feed.stop();
    mark(null);
    say(`Patrouille fertig: ${findings.size} Funde`);
    run = null;
    paused = false;
    parked = null;
  }

  async function start({ cx = null, cz = null, r = PATROL_RADIUS } = {}) {
    const token = ++startToken;
    const radius = Math.min(r, maxPatrolRadius(load));
    const centre = { x: cx ?? car.P.x, z: cz ?? car.P.z };
    run = null;
    paused = false;
    parked = null;
    say('Patrouille: Kacheln laden …');
    if (cx !== null && cz !== null) await car.setPose({ x: cx, z: cz });   // the streamer loads around the car
    // loaded or failed counts as settled (a failed tile stays coarse), like the teleport
    await whenSettled({ world, ids: world.wanted(centre.x, centre.z, radius + ROAD_MARGIN), failed: failedIds });
    if (token !== startToken) return;
    const route = patrolRoute(view.roadsNear(centre.x, centre.z, radius + ROAD_MARGIN), { cx: centre.x, cz: centre.z, r: radius });
    if (route.pts.length < 2) return say('Hier gibt es keine Strassen für eine Patrouille');
    const path = createPath(route.pts);
    const cumulative = [0];
    for (let i = 1; i < route.pts.length; i++) {
      cumulative.push(cumulative[i - 1] + Math.hypot(route.pts[i][0] - route.pts[i - 1][0], route.pts[i][1] - route.pts[i - 1][1]));
    }
    await car.setPose(pointAt(path, 0));
    if (token !== startToken) return;
    lastRun = { centre, r: radius };   // #1547: the list goes on across runs and reloads; Ende (confirmed) or Liste leeren clears it
    drawn = -1;
    run = { route, path, cumulative, centre, r: radius, pilot: createAutopilot(path), fall: createFallWatch() };
    feed.start();
    mark(null);
    panel.hidden = false;
    say(`Patrouille: ${route.rings} Runden bis ${Math.round(radius)} m, ${km(path.length)} km`);
  }

  function stop() {
    startToken++;
    feed.stop();
    mark(null);
    run = null;
    paused = false;
    parked = null;
    say('Patrouille beendet');
  }

  function pause() {
    if (!run || paused) return;
    paused = true;
    parked = copyPose(car.P);
  }

  function resume() {
    if (!run || !paused) return;
    paused = false;
    mark(null);
    if (parked) car.setPose(parked);
    parked = null;
    run.pilot.seek(run.pilot.s);
  }

  /** Beams the car to the viewpoint of a finding (by key or by index in the newest-first list) and pauses the patrol. */
  function show(which) {
    const finding = typeof which === 'number' ? findings.list[which] : findings.list.find((f) => f.key === which);
    if (!finding) return false;
    pause();
    car.setPose({ ...finding.view, th: finding.view.th + SHOW_TURN });
    mark(finding);
    return true;
  }

  /**
   * #1547: beams the car to the viewpoint *Hin* would use for a finding that may not be in the list ({ kind, id, x, z }, e.g. a
   * line of a pasted "Funde kopieren" text) and marks it; the patrol pauses if it runs. tools/patrol_shots.py --from-list.
   */
  function showAt(finding) {
    const view = viewpoints({ x: finding.x, z: finding.z }) ?? { x: finding.x, z: finding.z, th: car.P.th };
    pause();
    car.setPose({ ...view, th: view.th + SHOW_TURN });
    mark(finding);
    return view;
  }

  panel.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    button.blur();   // a focused button would take the next Space (gas) as a click
    if (button.dataset.show) show(button.dataset.show);
    else if (button.dataset.act === 'pause') (paused ? resume : pause)();
    else if (button.dataset.act === 'stop') {
      stop();
      if (findings.size > 0 && window.confirm(`Patrouille beendet. Die ${findings.size} Funde auch aus der Liste löschen?`)) clear();
    } else if (button.dataset.act === 'copy') copy();
    else if (button.dataset.act === 'clear') clear();
  });

  restore();

  return {
    /** The car's autopilot for this frame, or null when the keys drive (patrol off or paused). */
    get drive() {
      return run && !paused ? autopilot : null;
    },
    /** After the car moved: watches it for falls and measures what lies within SCAN_RADIUS, every SCAN_EVERY seconds. */
    observe(dt) {
      if (run && !paused) {
        const { x, z, y } = car.P;
        add(run.fall.sample({ x, z, y, ground: bridges.groundAt(x, z, y) }));
        // not on the coarse ground, where the drawn ground is not what the tile will show, and not in a tunnel tube (#1590)
        if (carChecksApply({ x, z, y }, view)) {
          add(checkCarInGround({ x, z, y }, carGround));   // the car itself in the hill: its 1 m is for the hill, not the body
          add(checkCarBody({ x, z, y: y + RIDE_HEIGHT, th: car.P.th, ...car.tilt }, carGround));
        }
        stepTiles();
        scanClock += dt;
        if (scanClock >= SCAN_EVERY) {
          scanClock = 0;
          feed.indexRoofs();
          feed.scanner.near(x, z, (entry) => entry.check().forEach(add));
          for (const landmark of landmarks()) {
            if (checkedLandmarks.has(landmark.id)) continue;
            checkedLandmarks.add(landmark.id);
            checkLandmark(landmark).forEach(add);
          }
        }
      }
      render();
    },
    toggle(options) {
      if (run) stop();
      else start(options);
    },
    start,
    stop,
    /** #1547: the clipboard text, copying it ("Funde kopieren"), and emptying the list ("Liste leeren"). */
    report,
    copy,
    clear,
    showAt,
    /** #1547: the findings of a pasted "Funde kopieren" text (zuerich-patrol-report.js parseFindingsReport). */
    parseReport: parseFindingsReport,
    pause,
    resume,
    show,
    /** What the scanner has indexed: tiles done, the most in one frame, those waiting, those in the scanner (for tests). */
    get scanWork() {
      return { tiles: feed.stats.tiles, steps: feed.stats.steps, mostWork: feed.stats.mostWork, pending: feed.pending, indexed: feed.scanner.size };
    },
    get running() {
      return Boolean(run);
    },
    get paused() {
      return paused;
    },
    /** For scripts: progress { s, total, fraction, ring, rings, centre, r, start (the route's first node) } and the findings, newest first. */
    get progress() {
      if (!run) return null;
      return {
        s: run.pilot.s, total: run.path.length, fraction: run.path.length ? run.pilot.s / run.path.length : 1,
        ring: ringAt(), rings: run.route.rings, centre: run.centre, r: run.r, start: { x: run.path.pts[0][0], z: run.path.pts[0][1] }
      };
    },
    get findings() {
      return findings.list.map((f) => ({ ...f, view: { ...f.view } }));
    },
    get counts() {
      return { ...findings.counts };
    }
  };
}
