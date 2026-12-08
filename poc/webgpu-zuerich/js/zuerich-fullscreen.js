// The fullscreen button top right (after the game's #fs-toggle): puts the whole page into fullscreen and back.
// Hidden where the browser has no fullscreen API (e.g. iPhone Safari).

function fullscreenElement(doc) {
  return doc.fullscreenElement || doc.webkitFullscreenElement || null;
}

function enter(doc) {
  const root = doc.documentElement;
  return (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
}

function leave(doc) {
  return (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc);
}

function showState(button, doc) {
  const on = fullscreenElement(doc) !== null;
  button.textContent = on ? '✕' : '⛶';
  button.title = on ? 'Vollbild verlassen' : 'Vollbild';
  button.setAttribute('aria-label', button.title);
  button.setAttribute('aria-pressed', on ? 'true' : 'false');
}

function toggle(doc) {
  const request = fullscreenElement(doc) ? leave(doc) : enter(doc);
  request?.catch?.((error) => console.warn(`Vollbild wurde abgelehnt: ${error.message}`));
}

export function createFullscreenButton(button, doc = document) {
  if (!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled)) {
    button.hidden = true;
    return;
  }
  button.addEventListener('click', () => {
    toggle(doc);
    button.blur();   // a focused button would toggle again on Space/Enter, which are drive keys
  });
  doc.addEventListener('fullscreenchange', () => showState(button, doc));
  doc.addEventListener('webkitfullscreenchange', () => showState(button, doc));
  showState(button, doc);
}
