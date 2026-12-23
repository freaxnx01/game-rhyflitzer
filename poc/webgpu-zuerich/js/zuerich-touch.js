// #2217: the PoC's touch controls -- the joystick bottom left, ▲ gas and ▼ brake bottom right, ↺ reset above them.
// The joystick is the game's own (bindStick, touch.js); the hold buttons are this module's, as game.js keeps its own
// holdButton (game.js:5225). No three.js and no global DOM: every element is passed in, so node --test can drive it.
import { bindStick } from '../../../touch.js';

/** What driveInput reads while nothing is touched: the stick's x/y and the two buttons. */
export const NO_TOUCH = Object.freeze({ x: 0, y: 0, g: 0, b: 0 });

// #2162's pattern: only the controls' accessible names are translated, the rest of the PoC stays German.
const STRINGS = {
  de: { stick: 'Lenken', gas: 'Gas', brake: 'Bremsen', reset: 'Auf die Strasse zurücksetzen' },
  en: { stick: 'Steer', gas: 'Accelerate', brake: 'Brake', reset: 'Reset to the road' }
};

/** The controls' accessible names in `lang` ('de' / 'en'; anything else falls back to en). */
export function touchStrings(lang) {
  return lang === 'de' ? STRINGS.de : STRINGS.en;
}

/**
 * A button that is held: `onChange(1)` on press, `onChange(0)` as soon as the press ends -- the finger lifted, the
 * system took the gesture (`pointercancel`) or the capture was lost. Nothing may stay pressed, so any of the three ends it.
 */
export function bindHold(button, onChange) {
  let held = false;
  const press = (event) => {
    event.preventDefault();
    // the capture is a nicety, not a requirement: a pointer id that is not actually down (a synthetic event) makes it throw
    try { button.setPointerCapture?.(event.pointerId); } catch (error) { }
    if (held) return;
    held = true;
    onChange(1);
  };
  const release = () => {
    if (!held) return;
    held = false;
    onChange(0);
  };
  button.addEventListener('pointerdown', press);
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, release);
}

/**
 * Binds the four controls and returns `{ state, clear() }`. `state` is one object, mutated in place, in the shape
 * driveInput reads; `clear()` zeroes it (and parks the knob) when the page loses the input -- a window blur, a dialog.
 */
export function createTouchControls({ stick, gas, brake, reset, onReset }) {
  const state = { ...NO_TOUCH };
  const knob = stick.firstElementChild;
  bindStick(stick, knob, (vector) => {
    state.x = vector.x;
    state.y = vector.y;
  });
  bindHold(gas, (on) => { state.g = on; });
  bindHold(brake, (on) => { state.b = on; });
  reset.addEventListener('click', () => {
    onReset();
    reset.blur();   // Space is gas: a focused button would be pressed again by the next gameplay key
  });
  return {
    state,
    clear() {
      Object.assign(state, NO_TOUCH);
      knob.style.transform = '';
    }
  };
}
