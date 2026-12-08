// #1537: the video recording of the Zürich PoC. The rules (key, formats, bitrate, clock, state machine) are the game's own
// record.js; this file names the download and runs the recorder over the page's canvas. The game's sound is not recorded:
// the PoC has its own engine sound on a separate context.
import {
  RECORD_KEY, MAX_SECONDS, pickRecordFormat, recordFileName, recordBitrate, recordKeyAction, recordNext, recordElapsed, formatClock
} from '../../../record.js';

export { RECORD_KEY, recordKeyAction };

/** The game's name with the city in it: rhyflitzer-zuerich-YYYYMMDD-hhmmss.<ext>. */
export function zuerichRecordFileName(date, ext) {
  return recordFileName(date, ext).replace('rhyflitzer-', 'rhyflitzer-zuerich-');
}

/**
 * MediaRecorder over canvas.captureStream (60 fps, the game's bitrate); `indicator` is the REC badge with a `#rec-out`
 * child, `say(text)` the page's fading label. Stops by itself after MAX_SECONDS: the chunks live in RAM.
 */
export function createRecorder({ canvas, indicator, say }) {
  const out = indicator.querySelector('#rec-out');
  let state = 'idle';
  let recorder = null;
  let chunks = [];
  let format = null;
  let clock = null;
  let timer = 0;
  let saved = 0;
  let bytes = 0;       // so far in this recording
  let savedBytes = 0;  // of the last saved video

  function cleanup() {
    clearInterval(timer);
    if (recorder && recorder.stream) for (const track of recorder.stream.getTracks()) track.stop();
    recorder = null;
    chunks = [];
    clock = null;
    state = recordNext(state, state === 'stopping' ? 'stopped' : 'fail');
    indicator.hidden = true;
  }

  function download(blob, ext) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = zuerichRecordFileName(new Date(), ext);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 40000);
  }

  function finish() {
    const kept = chunks;
    const used = format;
    cleanup();
    if (!kept.length) return say('Aufnahme fehlgeschlagen');
    const blob = new Blob(kept, { type: used.mime.split(';')[0] });
    download(blob, used.ext);
    saved++;
    savedBytes = blob.size;
    say('Video gespeichert');
  }

  function start() {
    if (state !== 'idle') return;
    format = typeof MediaRecorder === 'undefined' ? null : pickRecordFormat((mime) => MediaRecorder.isTypeSupported(mime));
    if (!format) return say('Aufnahme wird hier nicht unterstützt');
    try {
      recorder = new MediaRecorder(canvas.captureStream(60), { mimeType: format.mime, videoBitsPerSecond: recordBitrate(canvas.width, canvas.height) });
    } catch {
      return say('Aufnahme fehlgeschlagen');
    }
    chunks = [];
    bytes = 0;
    clock = { startedAt: performance.now(), pausedAt: null, pausedTotal: 0 };
    recorder.ondataavailable = (event) => {
      if (!event.data || !event.data.size) return;
      chunks.push(event.data);
      bytes += event.data.size;
    };
    recorder.onstop = finish;
    recorder.onerror = () => {
      cleanup();
      say('Aufnahme fehlgeschlagen');
    };
    recorder.start(1000);
    state = recordNext(state, 'start');
    indicator.hidden = false;
    out.textContent = formatClock(0);
    timer = setInterval(() => {
      const seconds = recordElapsed(clock, performance.now());
      out.textContent = formatClock(seconds);
      if (seconds >= MAX_SECONDS) {
        stop();
        say('Aufnahme nach 10 Minuten beendet');
      }
    }, 250);
    say('Aufnahme läuft');
  }

  function stop() {
    if (state !== 'recording' && state !== 'paused') return;
    state = recordNext(state, 'stop');
    recorder.stop();
  }

  return {
    toggle: () => (state === 'idle' ? start() : stop()),
    start,
    stop,
    get state() {
      return state;
    },
    get recording() {
      return state === 'recording' || state === 'paused';
    },
    get saved() {
      return saved;
    },
    get bytes() {
      return bytes;
    },
    get savedBytes() {
      return savedBytes;
    },
    get mime() {
      return format ? format.mime : null;
    }
  };
}
