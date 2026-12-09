// keyboardhint.js (#547): when the start screen says "best played on a keyboard". No DOM, so node --test imports it.

// touch-only: a coarse primary pointer and no fine pointer anywhere (a touchscreen laptop or a tablet with a trackpad has one)
export function isTouchOnly({ coarse, anyFine }) {
  return !!coarse && !anyFine;
}

// shown until × dismisses it for good, or until a real key press says a keyboard is attached (this session)
export function shouldShowKeyboardHint({ coarse, anyFine, dismissed, keyboardSeen }) {
  return isTouchOnly({ coarse, anyFine }) && !dismissed && !keyboardSeen;
}

export const KB_HINT_KEY = 'mm.kbHintDismissed';
