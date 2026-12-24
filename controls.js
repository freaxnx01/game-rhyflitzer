// controls.js (#535): which input triggers which action in which context. The single source of truth for the key bar,
// the phone ☰ menu and the keydown dispatcher's signal and context keys. Pure: no DOM, no three.js (node --test imports it).
// Labels are strings.js keys. `cap` is what the key bar shows on the key cap. `cmd` of a menu entry = its first key code,
// the same format as a help row's data-cmd (helpfilter.js), so a tap runs exactly what the key does.
export const CONTEXTS = ['car', 'foot', 'indoors', 'heli', 'train', 'lift', 'plane'];

const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const SHIFT = ['ShiftLeft', 'ShiftRight'];
const entry = (action, keys, o = {}) => ({ action, keys, hold: !!o.hold, core: !!o.core, touch: o.touch ?? null, label: o.label ?? null, cap: o.cap ?? null });
const help = () => entry('help', ['F1'], { core: true, label: 'barAllKeys', cap: 'F1' });
const jumpTo = () => entry('jump', ['KeyJ'], { core: true, touch: 'menu', label: 'barJumpTo', cap: 'J' });
const camera = () => entry('camera', ['KeyC'], { core: true, touch: 'menu', label: 'barCamera', cap: 'C' });
const menu = (action, keys, label) => entry(action, keys, { touch: 'menu', label });
// #735: the car radio on the top-row digits 5-0, in every run context (the lift pad's floors take precedence while it is open)
const radio = () => [
  entry('radioPower', ['Digit5'], { label: 'keyRadioPower' }), entry('radioStation', ['Digit6'], { label: 'keyRadioStation' }),
  entry('radioTrack', ['Digit7', 'Digit8'], { label: 'keyRadioTrack' }), entry('radioVolume', ['Digit9', 'Digit0'], { label: 'keyRadioVolume' }),
];

// #900: the camera path on ü ö ä (BracketLeft · Semicolon · Quote), in every run context -- a waypoint stores whatever
// the rendered camera shows, so the car chase, hover, the heli chase and the train cab all author the same path
const camPath = () => [
  entry('camPathAdd', ['BracketLeft'], { label: 'keyCamPathAdd' }),
  entry('camPathUndo', ['Semicolon'], { label: 'keyCamPathUndo' }),
  entry('camPathPlay', ['Quote'], { label: 'keyCamPathPlay' }),
];

const wireframe = () => menu('wireframe', ['ctrl+KeyG'], 'keyWireframe');
const mono = () => menu('mono', ['ctrl+KeyB'], 'menuMono');   // #2562: the black-and-white look (#530) is also a row of the phone menu; 'ctrl+KeyB' is a helpfilter.js command like the wireframe's   // #2438: 'ctrl+KeyG' is a helpfilter.js command, never an e.code, so actionFor's bare G stays the boundaries

const CAR = [
  entry('drive', [...MOVE, 'Space'], { hold: true, core: true, touch: 'button', label: 'barDrive', cap: 'WASD' }),
  entry('nitro', ['KeyN'], { hold: true, core: true, label: 'barNitro', cap: 'N' }),
  entry('getOut', ['KeyZ'], { core: true, touch: 'menu', label: 'barGetOut', cap: 'Z' }),
  jumpTo(), camera(), help(),
  entry('handbrake', ['ControlLeft', 'ControlRight'], { hold: true, touch: 'button', label: 'keyHandbrake' }),
  entry('lookBack', ['KeyB'], { hold: true, label: 'keyLookBack' }),
  entry('fullMap', ['Tab'], { hold: true, label: 'keyTab' }),
  menu('signalLeft', ['Comma'], 'menuSignalLeft'), menu('signalRight', ['Period'], 'menuSignalRight'),
  menu('lights', ['KeyL'], 'keyLights'), menu('hazard', ['Digit1'], 'keyHazard'), menu('horn', ['KeyH', 'Enter', 'NumpadEnter'], 'keyHorn'),
  menu('autopilot', ['KeyO'], 'keyAuto'), menu('navi', ['KeyI'], 'keyNavi'), menu('heli', ['KeyF'], 'keyHeli'), menu('pontoon', ['KeyU'], 'keyPontoon'),
  menu('hideCar', ['KeyV'], 'keyCar'), menu('bounds', ['KeyG'], 'keyBounds'), menu('borders', ['KeyY'], 'keyBorders'),
  menu('trip', ['KeyK'], 'keyTrip'), menu('reset', ['KeyR'], 'keyReset'), menu('style', ['KeyT'], 'keyStyle'), menu('photo', ['KeyX'], 'keyPhoto'), menu('mute', ['KeyM'], 'keyMute'),
  wireframe(), mono(),
  menu('record', ['Backquote'], 'keyRecord'),   // #749: the literal stays -- controls.js does not import record.js, so the modules stay independent
  entry('pause', ['Escape', 'KeyP'], { label: 'keyPause' }),
  ...radio(), ...camPath(),
];
const WALK = [
  entry('walk', MOVE, { hold: true, core: true, touch: 'button', label: 'barWalk', cap: 'WASD' }),
  entry('jumpUp', ['Space'], { hold: true, core: true, touch: 'button', label: 'barJumpUp', cap: 'Space' }),
  entry('getIn', ['KeyZ'], { core: true, touch: 'menu', label: 'barGetIn', cap: 'Z' }),
  jumpTo(), help(),
  entry('context', ['KeyE'], {}),
  entry('down', SHIFT, { hold: true }),
  entry('footNitro', ['KeyN'], { hold: true }),
  entry('website', ['KeyV'], { label: 'keyWebsite' }),   // #914: the Verein's site from the Plattform deck; no touch entry, the plate's link is the tap
  entry('lookBack', ['KeyB'], { hold: true, label: 'keyLookBack' }),
  menu('bounds', ['KeyG'], 'keyBounds'), menu('borders', ['KeyY'], 'keyBorders'), menu('style', ['KeyT'], 'keyStyle'), menu('photo', ['KeyX'], 'keyPhoto'), menu('mute', ['KeyM'], 'keyMute'),
  wireframe(), mono(),
  menu('record', ['Backquote'], 'keyRecord'),   // #749: also in the indoor / foot contexts, so § records there too
  ...radio(), ...camPath(),
];
const TABLE = {
  car: CAR,
  foot: [...WALK, menu('hover', ['KeyF'], 'menuHover')],
  indoors: WALK,
  heli: [entry('fly', MOVE, { hold: true, core: true, label: 'barFly', cap: 'WASD' }), entry('climb', ['Space'], { hold: true, core: true, label: 'barClimb', cap: 'Space' }),
    entry('sink', SHIFT, { hold: true, core: true, label: 'barSink', cap: 'Shift' }), entry('heliNitro', ['KeyN'], { hold: true }),
    entry('strafe', ['KeyQ', 'KeyE'], { hold: true, label: 'keyHeliStrafe' }), entry('lookBack', ['KeyB'], { hold: true, label: 'keyLookBack' }),   // #762: slide sideways, B looks back -- neither core, so the key bar stays as it was
    entry('land', ['KeyF'], { core: true, touch: 'menu', label: 'barLand', cap: 'F' }), entry('leaveHeli', ['KeyZ'], { touch: 'menu', label: 'barGetOut' }), wireframe(), mono(), ...radio(), ...camPath(), help()],   // the bar says how to land: a hint can put a new player in the air
  train: [entry('steam', ['KeyW'], { hold: true, core: true, label: 'barSteam', cap: 'W' }), entry('trainBrake', ['KeyS'], { hold: true, core: true, label: 'barBrake', cap: 'S' }), entry('trainNitro', ['KeyN'], { hold: true, core: true, label: 'barNitro', cap: 'N' }), menu('switchLeft', ['KeyQ'], 'menuSwitchLeft'), menu('switchRight', ['KeyE'], 'menuSwitchRight'),
    menu('whistle', ['KeyH'], 'menuWhistle'), menu('trainReset', ['KeyR'], 'keyReset'), wireframe(), mono(), entry('trainCamera', ['KeyC'], {}), entry('turnLeft', ['KeyA'], {}), entry('turnRight', ['KeyD'], {}), entry('leaveTrain', ['KeyZ'], { core: true, touch: 'menu', label: 'barGetOut', cap: 'Z' }), ...radio(), ...camPath(), help()],
  // #1955: the Super Cub, flight-sim style -- Space/Alt throttle (Alt at idle brakes), ↓/S nose up, ↑/W nose down, A/D bank; E or Z gets out once stopped, R back to the stand
  plane: [entry('throttleUp', ['Space'], { hold: true, core: true, label: 'barThrottleUp', cap: 'Space' }),
    entry('throttleDown', ['AltLeft', 'AltRight'], { hold: true, core: true, label: 'barThrottleDown', cap: 'Alt' }),
    entry('bank', ['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight'], { hold: true, core: true, label: 'barBank', cap: 'A D' }),
    entry('pullUp', ['ArrowDown', 'KeyS'], { hold: true, core: true, label: 'barPullUp', cap: '↓' }), entry('pushDown', ['ArrowUp', 'KeyW'], { hold: true, core: true, label: 'barPushDown', cap: '↑' }),
    entry('leavePlane', ['KeyE', 'KeyZ'], { core: true, touch: 'menu', label: 'barGetOut', cap: 'E' }), camera(),   // #1676: C cycles the Cub's views, cockpit included
    menu('planeReset', ['KeyR'], 'keyReset'),
    entry('catapult', ['KeyK'], { label: 'barCatapult' }),   // #2140: only on the carrier deck; the key bar adds it there (stepKeybar)
    wireframe(), mono(),
    entry('lookBack', ['KeyB'], { hold: true, label: 'keyLookBack' }),   // #1675: B looks back, not core, so the key bar stays as it was
    entry('planeNitro', ['KeyN'], { hold: true, label: 'keyNitro' }),    // #1867: a held N boosts the thrust from the plane's own tank
    ...radio(), ...camPath(), help()],
  lift: [entry('floor', ['Digit0', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'], {}), entry('roof', ['KeyD'], {}), entry('context', ['KeyE'], {}), help()],
};

export const entriesFor = (context) => TABLE[context] || [];

export function actionFor(context, code) {
  const hit = entriesFor(context).find(e => e.keys.includes(code));
  return hit ? hit.action : null;
}

const CONTEXT_LABELS = { enter: 'barEnter', leave: 'barLeave', lift: 'barLift', up: 'barHopUp', down: 'barHopDown', board: 'barBoard', timetable: 'barTimetable', advent: 'barAdvent', computer: 'barComputer' };   // #553, #801, #1422, #2129
export const contextLabel = (action) => CONTEXT_LABELS[action] ?? null;

export function barEntries(context, contextAction = null) {
  const core = entriesFor(context).filter(e => e.core).map(e => ({ action: e.action, cap: e.cap, label: e.label, highlight: false }));
  const label = contextLabel(contextAction);
  return label ? [{ action: 'context', cap: 'E', label, highlight: true }, ...core] : core;
}

// #2390: one icon per menu action, keyed by `action` so every context that lists it shows the same glyph.
// Emoji are fine if they render on Android and iPad; an action without an entry here falls back to no icon (never a broken glyph).
const MENU_ICONS = {
  getOut: '🚪', getIn: '🚪', leaveHeli: '🚪', leaveTrain: '🚪', leavePlane: '🚪',
  jump: '📍', camera: '🎥', land: '🛬', hover: '🛸',
  switchLeft: '⇦', switchRight: '⇨', signalLeft: '⇦', signalRight: '⇨',
  whistle: '📯', horn: '📯',
  lights: '💡', hazard: '⚠️', autopilot: '🤖', navi: '🧭', heli: '🚁', pontoon: '🌉',
  hideCar: '🙈', bounds: '⬚', borders: '🗺️', trip: '🧾',
  reset: '↺', trainReset: '↺', planeReset: '↺',
  style: '🎨', photo: '📷', mute: '🔇', record: '⏺',
  wireframe: '🔺', mono: '◐',
};

// #2562: the phone menu says it short -- the full labels carry key hints ("O again", "Space climbs") that mean nothing on a touch screen
const TOUCH_LABELS = {
  keyAuto: 'tmAuto', keyNavi: 'tmNavi', keyHeli: 'tmHeli', keyPontoon: 'tmPontoon', keyBounds: 'tmBounds', keyBorders: 'tmBorders',
  keyPhoto: 'tmPhoto', keyMute: 'tmMute', keyWireframe: 'tmWireframe', keyRecord: 'tmRecord',
};

export function menuEntries(context) {
  return entriesFor(context).filter(e => e.touch === 'menu')
    .map(e => ({ action: e.action, label: e.label, touchLabel: TOUCH_LABELS[e.label] || e.label, cmd: e.keys[0], icon: MENU_ICONS[e.action] || '' }));
}

export function conflicts() {
  const out = [];
  for (const context of CONTEXTS) {
    const byKey = new Map();
    for (const e of entriesFor(context)) for (const k of e.keys) byKey.set(k, [...(byKey.get(k) || []), e.action]);
    for (const [key, actions] of byKey) if (actions.length > 1) out.push({ context, key, actions });
  }
  return out;
}

// E on foot: the lift (inside, at the lift gap) wins over leaving, leaving over a hop (#701: up / down the Plattform) over a glowing door
// over a parked depot vehicle (#553) over a stop's timetable board (#801)
export function contextKeyAction({ liftPrompt, indoors, doorPrompt, hop = null, boardPrompt, stopPrompt = false, computerPrompt = false }) {
  if (liftPrompt) return 'lift';
  if (indoors) return 'leave';
  if (hop) return hop;
  if (doorPrompt) return 'enter';
  if (boardPrompt) return 'board';
  if (stopPrompt) return 'timetable';
  if (computerPrompt) return 'computer';   // #2129: the SisselnOS box at the info boards, after the stop's board
  return null;
}

export const KEYBAR_KEY = 'mm.keybar';
export const keybarOnFrom = (stored) => stored !== '0';