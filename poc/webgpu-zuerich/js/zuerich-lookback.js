// #1493: hold B to look back, as in the game (stepCamera, game.js:6186: s = back ? -1 : 1 flips the chase direction).
// Only the chase and near views look back; the top view ignores B. Pure: no three.js, no DOM.
const LOOK_BACK_VIEWS = new Set(['chase', 'near']);

export const lookBackActive = (down, cameraId) => down.has('KeyB') && LOOK_BACK_VIEWS.has(cameraId);

/** The game's `s`: -1 puts the camera in front of the car looking backwards. */
export const lookBackSign = (active) => (active ? -1 : 1);

/** #1780: while flying B looks back with the flying camera (the game's flyCamera, s < 0); the camera view does not matter there. */
export const flightLookBackActive = (down) => down.has('KeyB');
