"""#2458: one client process per shared GPU browser. A full-world page takes about 2 GB and the shared browsers' Chrome
is capped at 4608 MB, so a second client's pages on the same browser get it OOM-killed -- and every open page dies with
it. Each endpoint gets one lease here, an flock on a file under the user's cache directory; the kernel frees it when
the process dies, so a killed session leaves no stale lease and needs no cleanup."""
import os
import sys
import threading
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse


class Leases:
    """The leases of one client: one lock file per endpoint, shared and counted within one instance, so a process that
    opens a second browser does not block itself. Two instances (two sessions) never share."""

    def __init__(self, directory):
        self.directory = Path(directory)
        self._guard = threading.Lock()
        self._held = {}   # lock-file name -> [open lock file, share count]

    def take(self, endpoint):
        """A release callable for the endpoint, or None while another process holds it. Never blocks."""
        import fcntl   # inside the function that locks: the Windows CI runners import this module but never lease

        name = self._lock_name(endpoint)
        with self._guard:
            held = self._held.get(name)
            if held is not None:
                held[1] += 1
                return self._release(name)
            self.directory.mkdir(parents=True, exist_ok=True)
            lock = open(self.directory / name, "a+", encoding="utf-8")
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                lock.close()
                return None
            lock.seek(0)
            lock.truncate()
            lock.write(self._holder_line())
            lock.flush()
            self._held[name] = [lock, 1]
            return self._release(name)

    def holds(self, endpoint):
        with self._guard:
            return self._lock_name(endpoint) in self._held

    def holder(self, endpoint):
        """One line naming the endpoint's holder, for busy messages; "unknown" when no holder was written."""
        try:
            line = (self.directory / self._lock_name(endpoint)).read_text(encoding="utf-8")
        except OSError:
            return "unknown"
        return line.strip() or "unknown"

    def release_with(self, browser, release):
        """Release when the browser disconnects (close, crash) or when Playwright stops. A failing test leaves sync_playwright()
        without closing its browser, and then `disconnected` never fires: only the connection's own close event does."""
        browser.on("disconnected", lambda *_: release())
        browser._impl_obj._connection.on("close", lambda *_: release())

    def _release(self, name):
        """The once-only release of one `take`: the endpoint is free when the last share closes the lock file."""
        done = []

        def release():
            if done:
                return
            done.append(True)
            with self._guard:
                lock, shares = self._held[name]
                shares -= 1
                if shares:
                    self._held[name][1] = shares
                else:
                    lock.close()   # never delete the file: two processes must not end up locking two files of the same name
                    del self._held[name]

        return release

    @staticmethod
    def _lock_name(endpoint):
        target = urlparse(endpoint)
        return f"{target.hostname}_{target.port}.lock"

    @staticmethod
    def _holder_line():
        command = " ".join(sys.argv).replace("\n", " ")[:120]
        stamp = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        return f"pid {os.getpid()} since {stamp} in {os.getcwd()}: {command}"


SHARED = Leases(Path.home() / ".cache" / "rhyflitzer" / "gpu-leases")
