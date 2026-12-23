// #535: the controls table -- one source of truth for the key bar, the phone menu and the dispatcher's signal / context keys
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTEXTS, entriesFor, actionFor, barEntries, menuEntries, conflicts, contextKeyAction, contextLabel, keybarOnFrom } from '../controls.js';
import { translate } from '../strings.js';

test('conflicts_Table_IsEmpty', () => {
  assert.deepEqual(conflicts(), []);
});

test('entriesFor_EveryContext_HasEntries', () => {
  for (const c of CONTEXTS) assert.ok(entriesFor(c).length > 0, c);
});

test('coreKeys_Car_HaveZJCAndF1', () => {
  const keys = entriesFor('car').filter(e => e.core).flatMap(e => e.keys);
  for (const k of ['KeyZ', 'KeyJ', 'KeyC', 'F1']) assert.ok(keys.includes(k), k);
});

test('coreKeys_FootAndIndoors_HaveZJAndF1_NoCamera', () => {
  for (const c of ['foot', 'indoors']) {
    const keys = entriesFor(c).filter(e => e.core).flatMap(e => e.keys);
    for (const k of ['KeyZ', 'KeyJ', 'F1']) assert.ok(keys.includes(k), `${c} ${k}`);
    assert.ok(!entriesFor(c).some(e => e.keys.includes('KeyC') || e.action === 'camera'), `${c} has no KeyC entry`);
  }
});

test('actionFor_Car_OnlyNIsNitro_ShiftIsNothing', () => {
  assert.equal(actionFor('car', 'KeyN'), 'nitro');
  for (const k of ['ShiftLeft', 'ShiftRight']) assert.equal(actionFor('car', k), null, k);
});

test('nitro_EveryContext_OnNAndNeverOnShift', () => {
  const nitro = { car: 'nitro', foot: 'footNitro', indoors: 'footNitro', heli: 'heliNitro' };
  for (const [ctx, action] of Object.entries(nitro)) {
    assert.equal(actionFor(ctx, 'KeyN'), action, ctx);
    for (const k of ['ShiftLeft', 'ShiftRight']) assert.notEqual(actionFor(ctx, k), action, `${ctx} ${k}`);
  }
});

test('actionFor_FootAndHeli_ShiftIsDownAndNStaysNitro', () => {
  assert.equal(actionFor('foot', 'ShiftLeft'), 'down');
  assert.equal(actionFor('foot', 'KeyN'), 'footNitro');
  assert.equal(actionFor('heli', 'ShiftRight'), 'sink');
  assert.equal(actionFor('heli', 'KeyN'), 'heliNitro');
});

test('actionFor_Car_CommaPeriodAreTheSignals_QEAreFree', () => {
  assert.equal(actionFor('car', 'Comma'), 'signalLeft');
  assert.equal(actionFor('car', 'Period'), 'signalRight');
  assert.equal(actionFor('car', 'KeyQ'), null);
  assert.equal(actionFor('car', 'KeyE'), null);
});

test('actionFor_E_IsTheContextKeyOnFootAndIndoors', () => {
  for (const c of ['foot', 'indoors', 'lift']) assert.equal(actionFor(c, 'KeyE'), 'context', c);
});

test('actionFor_B_IsOnlyLookBack', () => {
  for (const c of ['car', 'foot', 'indoors']) assert.equal(actionFor(c, 'KeyB'), 'lookBack', c);
  for (const c of CONTEXTS) assert.ok([null, 'lookBack'].includes(actionFor(c, 'KeyB')), c);
});

test('actionFor_Train_QEStayTheSwitches', () => {
  assert.equal(actionFor('train', 'KeyQ'), 'switchLeft');
  assert.equal(actionFor('train', 'KeyE'), 'switchRight');
  assert.equal(actionFor('train', 'Comma'), null);
});

test('actionFor_Train_NIsNitro', () => {   // #499
  assert.equal(actionFor('train', 'KeyN'), 'trainNitro');
  for (const k of ['ShiftLeft', 'ShiftRight']) assert.notEqual(actionFor('train', k), 'trainNitro', k);
});

test('barEntries_Car_SpecOrder', () => {
  assert.deepEqual(barEntries('car').map(e => e.cap), ['WASD', 'N', 'Z', 'J', 'C', 'F1']);
  assert.deepEqual(barEntries('car').map(e => translate('de', e.label)), ['fahren', 'Nitro', 'aussteigen', 'springen', 'Kamera', 'alle Tasten']);
});

test('barEntries_Foot_SpecOrder', () => {
  assert.deepEqual(barEntries('foot').map(e => e.cap), ['WASD', 'Space', 'Z', 'J', 'F1']);
  assert.deepEqual(barEntries('foot').map(e => translate('de', e.label)).slice(0, 3), ['gehen', 'springen', 'einsteigen']);
  assert.ok(!barEntries('foot').some(e => e.cap === 'C'), 'no camera entry on foot');
});

test('barEntries_WithContextAction_HighlightedEFirst', () => {
  for (const [a, de] of [['enter', 'eintreten'], ['leave', 'hinaus'], ['lift', 'Lift']]) {
    const first = barEntries('indoors', a)[0];
    assert.deepEqual([first.cap, first.highlight, translate('de', first.label)], ['E', true, de], a);
  }
  assert.ok(barEntries('car', null).every(e => !e.highlight));
});

test('barEntries_HopActions_HighlightedEWithTheirLabels', () => {   // #701
  for (const [a, en, de] of [['up', 'up to the deck', 'hinauf'], ['down', 'down', 'hinunter']]) {
    const first = barEntries('foot', a)[0];
    assert.deepEqual([first.cap, first.highlight, translate('en', first.label), translate('de', first.label)], ['E', true, en, de], a);
  }
});

test('barEntries_Heli_FlyClimbSinkLandAndAllKeys', () => {   // a player who took off must see how to land again
  const bar = barEntries('heli');
  assert.deepEqual(bar.map(e => e.cap), ['WASD', 'Space', 'Shift', 'F', 'F1']);
  assert.deepEqual(bar.map(e => translate('de', e.label)), ['fliegen', 'steigen', 'sinken', 'landen', 'alle Tasten']);
});

test('barEntries_Train_SteamBrakeGetOutAndAllKeys', () => {
  const bar = barEntries('train');
  assert.deepEqual(bar.map(e => e.cap), ['W', 'S', 'N', 'Z', 'F1']);   // #499: N nitro joined the core bar
  assert.deepEqual(bar.map(e => translate('de', e.label)), ['Dampf', 'bremsen', 'Nitro', 'aussteigen', 'alle Tasten']);
});

test('barEntries_Lift_OnlyAllKeys', () => {
  assert.deepEqual(barEntries('lift').map(e => e.cap), ['F1']);
});

test('menuEntries_Car_ListsTheRestNotTheCore', () => {
  const cmds = menuEntries('car').map(e => e.cmd);
  for (const k of ['Comma', 'Period', 'KeyL', 'Digit1', 'KeyH', 'KeyO', 'KeyI', 'KeyF', 'KeyX', 'KeyM', 'KeyT', 'KeyR', 'Backquote']) assert.ok(cmds.includes(k), k);
  for (const k of ['KeyZ', 'KeyJ', 'KeyC']) assert.ok(cmds.includes(k), k);   // #1181: the phone has no Z / J / C buttons, the menu carries them
});

test('menuEntries_ZJC_LiveInTheMenuOfEveryContext (#1181)', () => {
  const cmds = (c) => menuEntries(c).map(e => e.cmd);
  for (const k of ['KeyZ', 'KeyJ', 'KeyC']) assert.ok(cmds('car').includes(k), `car ${k}`);
  for (const c of ['foot', 'indoors']) for (const k of ['KeyZ', 'KeyJ']) assert.ok(cmds(c).includes(k), `${c} ${k}`);   // get in, jump to
  for (const c of ['heli', 'train']) assert.ok(cmds(c).includes('KeyZ'), `${c} KeyZ`);
});

test('entriesFor_NoEntry_IsAPhoneButtonForZJC (#1181)', () => {
  for (const c of CONTEXTS) for (const e of entriesFor(c)) if (['KeyZ', 'KeyJ', 'KeyC'].includes(e.keys[0])) assert.notEqual(e.touch, 'button', `${c} ${e.action}`);
});

test('barEntries_StillListZJCAsCoreCaps_OnTheDesktopKeyBar (#1181)', () => {
  assert.deepEqual(barEntries('car').map(e => e.cap), ['WASD', 'N', 'Z', 'J', 'C', 'F1']);
});

test('actionFor_Backquote_IsRecordInEveryRunContext (#749)', () => {
  for (const c of ['car', 'foot', 'indoors']) assert.equal(actionFor(c, 'Backquote'), 'record', c);
});

test('labels_EveryLabelExistsInBothLanguages', () => {
  for (const c of CONTEXTS) for (const e of entriesFor(c)) if (e.label) for (const l of ['en', 'de']) assert.notEqual(translate(l, e.label), e.label, `${c} ${e.action} ${l}`);
});

test('contextKeyAction_BoardOnlyWhenNothingElseIsUp', () => {   // #553
  assert.equal(contextKeyAction({ boardPrompt: true }), 'board');
  assert.equal(contextKeyAction({ doorPrompt: true, boardPrompt: true }), 'enter');   // a door beats a parked car
  assert.equal(contextKeyAction({ indoors: true, boardPrompt: true }), 'leave');
  assert.equal(contextKeyAction({}), null);
  assert.equal(contextLabel('board'), 'barBoard');
});

test('contextKeyAction_TimetableOnlyWhenNothingElseIsUp', () => {   // #801
  assert.equal(contextKeyAction({ stopPrompt: true }), 'timetable');
  assert.equal(contextKeyAction({ boardPrompt: true, stopPrompt: true }), 'board');
  assert.equal(contextKeyAction({ doorPrompt: true, stopPrompt: true }), 'enter');
  assert.equal(contextKeyAction({ hop: 'up', stopPrompt: true }), 'up');
  assert.equal(contextKeyAction({ indoors: true, stopPrompt: true }), 'leave');
  assert.equal(contextLabel('timetable'), 'barTimetable');
  for (const l of ['en', 'de']) for (const k of ['barTimetable', 'ttPrompt', 'ttPauseBtn', 'ttDepartures', 'ttNone', 'keyTimetable', 'ttEarlier', 'ttLater', 'ttBus']) assert.notEqual(translate(l, k), k, `${l} ${k}`);
  assert.equal(translate('de', 'ttLine', '143'), 'Linie 143');
  assert.equal(translate('en', 'ttIn', 5), "in 5'");
});

test('contextKeyAction_ComputerOnlyWhenNothingElseIsUp', () => {   // #2129
  assert.equal(contextKeyAction({ computerPrompt: true }), 'computer');
  assert.equal(contextKeyAction({ stopPrompt: true, computerPrompt: true }), 'timetable');   // the two never overlap in practice
  assert.equal(contextKeyAction({ boardPrompt: true, computerPrompt: true }), 'board');
  assert.equal(contextKeyAction({ doorPrompt: true, computerPrompt: true }), 'enter');
  assert.equal(contextKeyAction({}), null);
  assert.equal(contextKeyAction({ computerPrompt: false }), null);
  assert.equal(contextLabel('computer'), 'barComputer');
  for (const l of ['en', 'de']) assert.notEqual(translate(l, 'barComputer'), 'barComputer', l);
});

test('contextKeyAction_LiftWinsOverLeave_LeaveOverEnter', () => {
  assert.equal(contextKeyAction({ liftPrompt: true, indoors: true, doorPrompt: true }), 'lift');
  assert.equal(contextKeyAction({ liftPrompt: false, indoors: true, doorPrompt: true }), 'leave');
  assert.equal(contextKeyAction({ liftPrompt: false, indoors: false, doorPrompt: true }), 'enter');
  assert.equal(contextKeyAction({ liftPrompt: false, indoors: false, doorPrompt: false }), null);
});

test('contextKeyAction_HopWinsOverEnter_LiftAndLeaveWinOverHop', () => {   // #701
  assert.equal(contextKeyAction({ liftPrompt: false, indoors: false, doorPrompt: true, hop: 'up' }), 'up');
  assert.equal(contextKeyAction({ liftPrompt: false, indoors: false, doorPrompt: false, hop: 'down' }), 'down');
  assert.equal(contextKeyAction({ liftPrompt: false, indoors: true, doorPrompt: false, hop: 'up' }), 'leave');
  assert.equal(contextKeyAction({ liftPrompt: true, indoors: true, doorPrompt: false, hop: 'up' }), 'lift');
  assert.equal(contextKeyAction({ liftPrompt: false, indoors: false, doorPrompt: true }), 'enter', 'hop is optional');
});

// #914: the Verein's website is on V, never on E
test('contextKeyAction_OnDeckNothingElse_IsNull', () => {
  assert.equal(contextKeyAction({ onDeck: true }), null);
});
test('contextKeyAction_HopDownOnDeck_StaysDown', () => {
  assert.equal(contextKeyAction({ hop: 'down', onDeck: true }), 'down');
  assert.equal(contextKeyAction({ stopPrompt: true, onDeck: true }), 'timetable');
});
test('actionFor_FootAndIndoorsKeyV_IsWebsite', () => {
  assert.equal(actionFor('foot', 'KeyV'), 'website');
  assert.equal(actionFor('indoors', 'KeyV'), 'website');
});
test('actionFor_CarKeyV_StillHidesTheCar', () => {
  assert.equal(actionFor('car', 'KeyV'), 'hideCar');
});
test('contextLabel_Website_IsGone', () => {
  assert.equal(contextLabel('website'), null);
});

test('contextLabel_KnownAndUnknown', () => {
  assert.equal(contextLabel('leave'), 'barLeave');
  assert.equal(contextLabel(null), null);
});

test('keybarOnFrom_DefaultOn_ZeroIsOff', () => {
  assert.equal(keybarOnFrom(null), true);
  assert.equal(keybarOnFrom('1'), true);
  assert.equal(keybarOnFrom('0'), false);
  assert.equal(keybarOnFrom('garbage'), true);
});
test('actionFor_Digits5To0_AreTheRadioInEveryRunContext_ButNotTheLiftPad', () => {
  const want = { Digit5: 'radioPower', Digit6: 'radioStation', Digit7: 'radioTrack', Digit8: 'radioTrack', Digit9: 'radioVolume', Digit0: 'radioVolume' };
  for (const c of ['car', 'foot', 'indoors', 'heli', 'train']) for (const [k, a] of Object.entries(want)) assert.equal(actionFor(c, k), a, `${c} ${k}`);
  assert.equal(actionFor('lift', 'Digit5'), 'floor');
  assert.equal(actionFor('car', 'KeyM'), 'mute');   // M stays the global mute
});

test('radioEntries_AreNotTouchMenuEntries', () => {
  for (const c of CONTEXTS) assert.ok(!menuEntries(c).some(e => e.action.startsWith('radio')), c);   // the phone has its own 📻 panel
});

test('actionFor_CamPathKeys_InEveryRunContext (#900)', () => {
  const want = { BracketLeft: 'camPathAdd', Semicolon: 'camPathUndo', Quote: 'camPathPlay' };
  for (const c of ['car', 'foot', 'indoors', 'heli', 'train']) for (const [k, a] of Object.entries(want)) assert.equal(actionFor(c, k), a, `${c} ${k}`);
  assert.equal(actionFor('lift', 'Quote'), null);   // the lift pad has its own keys, the path keys stay out
});

test('camPathEntries_AreLabelledAndNotOnThePhone (#900)', () => {
  for (const c of ['car', 'foot', 'indoors', 'heli', 'train']) {
    for (const e of entriesFor(c).filter(e => e.action.startsWith('camPath'))) {
      assert.ok(translate('en', e.label) !== e.label, `${c} ${e.label} en`);
      assert.ok(translate('de', e.label) !== e.label, `${c} ${e.label} de`);
      assert.equal(e.touch, null, `${c} ${e.action}`);   // too rare for the key bar or the ☰ menu
    }
  }
});

test('contextLabel_Advent_NamesTheCalendarInTheKeyBar', () => {
  assert.equal(contextLabel('advent'), 'barAdvent');
  for (const l of ['en', 'de']) assert.notEqual(translate(l, 'barAdvent'), 'barAdvent', l);
});

test('plane context (#1955): flight-sim throttle, bank, pull up / push down, get out, back to the stand', () => {
  assert.ok(CONTEXTS.includes('plane'));
  const by = (a) => entriesFor('plane').find(e => e.action === a);
  assert.equal(by('throttle'), undefined);
  assert.deepEqual(by('throttleUp').keys, ['Space']);
  assert.deepEqual(by('throttleDown').keys, ['AltLeft', 'AltRight']);
  assert.deepEqual(by('pullUp').keys.slice().sort(), ['ArrowDown', 'KeyS']);
  assert.deepEqual(by('pushDown').keys.slice().sort(), ['ArrowUp', 'KeyW']);
  for (const a of ['throttleUp', 'throttleDown', 'pullUp', 'pushDown']) assert.equal(by(a).core, true, a);
  assert.equal(by('throttleDown').cap, 'Alt');
  assert.equal(actionFor('plane', 'ShiftLeft'), null);   // #1955: Shift is no plane key any more
  assert.deepEqual(by('bank').keys.slice().sort(), ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD']);
  assert.equal(by('bank').core, true);
  assert.deepEqual(by('leavePlane').keys, ['KeyE', 'KeyZ']);
  assert.equal(by('leavePlane').core, true);
  assert.equal(by('leavePlane').touch, 'menu');
  assert.deepEqual(by('planeReset').keys, ['KeyR']);
  assert.equal(actionFor('plane', 'KeyF'), null);   // no landing key: the plane lands on the runway
  assert.equal(actionFor('plane', 'KeyB'), 'lookBack');   // #1675: B looks back, but not as a core bar entry
  assert.ok(!menuEntries('plane').some(e => e.action === 'lookBack'));
  assert.deepEqual(by('planeNitro').keys, ['KeyN']);      // #1867: N boosts, held, neither core nor in the ☰ menu
  assert.equal(by('planeNitro').hold, true);
  assert.equal(by('planeNitro').core, false);
  assert.equal(by('planeNitro').label, 'keyNitro');
  assert.ok(!menuEntries('plane').some(e => e.action === 'planeNitro'));
  assert.deepEqual(conflicts(), []);
});

test('plane camera (#1676): C cycles the views, on the key bar and in the phone menu', () => {
  assert.ok(entriesFor('plane').some(e => e.action === 'camera' && e.keys.includes('KeyC')));
  assert.equal(actionFor('plane', 'KeyC'), 'camera');
  assert.deepEqual(barEntries('plane').map(e => e.cap), ['Space', 'Alt', 'A D', '↓', '↑', 'E', 'C', 'F1']);
  assert.ok(menuEntries('plane').map(e => e.cmd).includes('KeyC'));
  assert.deepEqual(conflicts(), []);
});

test('actionFor_Heli_QEStrafe_BLooksBack (#762)', () => {
  assert.equal(actionFor('heli', 'KeyQ'), 'strafe');
  assert.equal(actionFor('heli', 'KeyE'), 'strafe');
  assert.equal(actionFor('heli', 'KeyB'), 'lookBack');
  for (const l of ['en', 'de']) assert.notEqual(translate(l, 'keyHeliStrafe'), 'keyHeliStrafe', l);
  assert.ok(!menuEntries('heli').some(e => ['strafe', 'lookBack'].includes(e.action)));
  assert.deepEqual(conflicts().filter(c => c.context === 'heli'), []);
});

// #2390: every ☰ menu row carries a small icon in front of its label, so the list reads at a glance on a tablet
test('menuEntries_EveryRow_HasANonEmptyIcon (#2390)', () => {
  for (const c of CONTEXTS) {
    for (const e of menuEntries(c)) {
      assert.equal(typeof e.icon, 'string', `${c} ${e.action} icon is a string`);
      assert.ok(e.icon.length > 0, `${c} ${e.action} icon is non-empty`);
    }
  }
});

test('menuEntries_IconIsStablePerAction_SameActionSameIcon (#2390)', () => {
  // an action that shows up in more than one context (getOut, jump, camera, ...) keeps one icon across them
  const byAction = new Map();
  for (const c of CONTEXTS) for (const e of menuEntries(c)) {
    if (byAction.has(e.action)) assert.equal(e.icon, byAction.get(e.action), `${e.action} same icon in ${c}`);
    else byAction.set(e.action, e.icon);
  }
  assert.ok(byAction.size > 0, 'there is at least one menu action');
});

test('menuEntries_IconIsASingleGlyphOrShortEmoji_ClampedWidth (#2390)', () => {
  // an icon is one code point (an emoji or a single arrow) -- the icon column stays fixed-width
  for (const c of CONTEXTS) for (const e of menuEntries(c)) {
    const cps = [...e.icon];
    assert.ok(cps.length >= 1 && cps.length <= 2, `${c} ${e.action} icon length: ${e.icon}`);
    assert.ok(e.icon.length <= 8, `${c} ${e.action} icon byte length: ${e.icon.length}`);
  }
});

test('menuEntries_Wireframe_InEveryRunContext (#2438)', () => {
  for (const c of ['car', 'foot', 'indoors', 'heli', 'train', 'plane']) {
    const e = menuEntries(c).find(x => x.action === 'wireframe');
    assert.equal(e?.cmd, 'ctrl+KeyG', c);
    for (const lang of ['en', 'de']) assert.notEqual(translate(lang, e.label), e.label, `${lang} ${e.label}`);
  }
  assert.equal(actionFor('car', 'KeyG'), 'bounds');   // a bare G is unchanged
});

test('menuEntries_Mono_InEveryRunContext (#2562)', () => {
  for (const c of ['car', 'foot', 'indoors', 'heli', 'train', 'plane']) {
    const e = menuEntries(c).find(x => x.action === 'mono');
    assert.equal(e?.cmd, 'ctrl+KeyB', c);
    for (const lang of ['en', 'de']) assert.notEqual(translate(lang, e.label), e.label, `${lang} ${e.label}`);
  }
  assert.equal(actionFor('car', 'KeyB'), 'lookBack');   // a bare B stays look-back
  for (const lang of ['en', 'de']) for (const k of ['menuStateOn', 'menuStateOff']) assert.notEqual(translate(lang, k), k, `${lang}.${k}`);
});

test('menuEntries_TouchLabel_ShortAndTranslated (#2562)', () => {
  let shortened = 0;
  for (const c of CONTEXTS) for (const e of menuEntries(c)) {
    for (const lang of ['en', 'de']) {
      const t = translate(lang, e.touchLabel);
      assert.notEqual(t, e.touchLabel, `${lang} ${e.touchLabel}`);
      assert.ok(t.length <= translate(lang, e.label).length, `${c} ${e.action} ${lang}`);
      assert.ok(t.length <= 40, `${c} ${e.action} ${lang}: ${t}`);
    }
    if (e.touchLabel !== e.label) shortened++;
  }
  assert.ok(shortened > 0);
  assert.equal(translate('de', menuEntries('car').find(e => e.action === 'autopilot').touchLabel), 'Autopilot');
});
