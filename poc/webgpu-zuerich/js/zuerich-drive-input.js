// The held keys of the car and the flight (zuerich-drive.js and zuerich-fly.js read them). No three.js, so node --test can load it.
import { isDebugKey } from '../../../debug.js';

const CAPTURED_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyN', 'KeyB', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft'];

// Alt sinks the flight: held, it would turn the other keys into browser shortcuts (Alt+D the address bar, Alt+Left back).
const browserWouldAct = (event) => event.code === 'Space' || event.code === 'AltLeft' || event.code.startsWith('Arrow') || event.altKey;

/** The set of drive and flight keys currently held. Handlers only write it; the fixed-step loop reads it with driveInput. */
export function createDriveInput(target = window) {
  const down = new Set();
  target.addEventListener('keydown', (event) => {
    if (isDebugKey(event)) return;   // F3 / Ctrl+D belong to the debug window, not to the handbrake and steering
    if (!CAPTURED_CODES.includes(event.code)) return;
    if (browserWouldAct(event)) event.preventDefault();
    down.add(event.code);
  });
  target.addEventListener('keyup', (event) => {
    if (event.code === 'AltLeft') event.preventDefault();   // releasing a lone Alt opens the browser menu
    down.delete(event.code);
  });
  target.addEventListener('blur', () => down.clear());
  return down;
}
