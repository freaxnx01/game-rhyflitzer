// #2419: the sending half of the Zürich anomaly report (key X). The canvas is only readable in the task that drew it, so
// `sendAnomaly` must be called right after renderPipeline.render() -- canvas.toBlob starts here, before the first await.
// The PNG and the fact sheet travel as one JSON envelope, so a set reaches the receiver whole or not at all. When the
// service cannot be reached (network error, timeout, 5xx) or refuses the press twice (401), the pair is downloaded
// instead -- the report is never lost.

const SEND_TIMEOUT_MS = 5000;

/**
 * The canvas snapshot as base64. The canvas is only readable in the task that drew it, so the toBlob must start
 * right after renderPipeline.render() -- #2631: the patrol reporter's lazy `snapshot()` calls this in that task.
 */
export async function canvasBase64(canvas) {
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  return await toBase64(blob);
}

/** A PNG blob as base64, read through a data URL (no Node-only Buffer in the browser). */
function toBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function savedLocally(stem, pngBlob, report) {
  download(`${stem}.png`, pngBlob);
  download(`${stem}.json`, new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  return 'downloaded';
}

function postReport(url, body, token) {
  return fetch(`${url}/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS)
  });
}

/**
 * Sends one report set to the service and answers 'sent' or 'downloaded'. The `canvas` snapshot starts here (the caller's
 * task); `stem`, the base64 PNG and `report` form the envelope. 201 and 409 (the same second pressed twice) count as
 * sent. A 401 asks once -- `ask()` returns the token to retry with, or null -- and retries once; a network error, a
 * timeout, a 5xx and a second 401 save `<stem>.png` and `<stem>.json` as downloads instead.
 */
export async function sendAnomaly(canvas, stem, report, { url, token, ask }) {
  const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const body = { stem, png: await toBase64(pngBlob), report };
  let auth = token ?? null;
  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await postReport(url, body, auth);
    } catch {
      return await savedLocally(stem, pngBlob, report);   // unreachable or timed out
    }
    if (response.status === 201 || response.status === 409) return 'sent';
    if (response.status === 401 && attempt === 0) {
      const entered = ask?.();
      if (entered) {
        auth = entered;
        continue;   // retried once with the token just asked for
      }
    }
    // a 4xx/5xx the page can do nothing about, the second 401, or a cancelled prompt: save locally
    return await savedLocally(stem, pngBlob, report);
  }
}
