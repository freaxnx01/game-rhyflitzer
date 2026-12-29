// The "Meldedienst" block of the debug window: where the anomaly reports go (URL + bearer token) and whether that works.
// The decisions are pure (reportStatus, planSave); checkReportService adds the two requests, with `fetch` injected, so
// `node --test` covers it. The token only ever travels in the Authorization header: never in a URL, a log or the status text.
// The receiver's contract is tools/anomaly-receiver/README.md.

export const HEALTH_PATH = '/health';                 // no token needed
export const CHECK_PATH = '/reports/check%3Atoken%3A0'; // a fingerprint nobody files: 401 = token wrong, 404 = token fine
const CHECK_TIMEOUT_MS = 5000;

const STATES = {
  off: 'aus',
  'no-token': 'Token fehlt',
  unreachable: 'nicht erreichbar',
  'bad-token': 'Token falsch',
  connected: 'verbunden'
};
const status = (state) => ({ state, text: STATES[state] });

/** The status line from what is known: the URL, the token, whether /health answered, the status of the token check. */
export function reportStatus({ url, token, healthOk = false, authStatus = null }) {
  if (!url) return status('off');
  if (!token) return status('no-token');
  if (!healthOk) return status('unreachable');
  if (authStatus === 401) return status('bad-token');
  if (authStatus === 404 || authStatus === 200) return status('connected');
  return status('unreachable');
}

/**
 * What Save does with the two inputs. `validate(url)` is serviceUrl('', url, null): the accepted URL or null. An empty
 * URL removes the service; a rejected one stores nothing; an empty token keeps the stored one (token: null).
 */
export function planSave({ url, token }, validate) {
  const typed = (url ?? '').trim();
  if (!typed) return { remove: true, url: null, token: null };
  const accepted = validate(typed);
  if (!accepted) return { error: 'Adresse nicht erlaubt', url: null, token: null };
  return { url: accepted, token: token ? token : null };
}

const join = (base, path) => base.replace(/\/+$/, '') + path;

async function statusOf(fetchImpl, address, headers) {
  try {
    const response = await fetchImpl(address, { headers, signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    return response.status;
  } catch {   // network error, timeout, CORS refusal: nothing answered
    return null;
  }
}

/** Looks at the service: nothing is requested without a URL and a token; then /health, then the token check. */
export async function checkReportService({ url, token, fetch: fetchImpl = globalThis.fetch }) {
  if (!url || !token) return reportStatus({ url, token });
  const health = await statusOf(fetchImpl, join(url, HEALTH_PATH), undefined);
  if (health !== 200) return reportStatus({ url, token, healthOk: false });
  const authStatus = await statusOf(fetchImpl, join(url, CHECK_PATH), { Authorization: `Bearer ${token}` });
  return reportStatus({ url, token, healthOk: true, authStatus });
}
