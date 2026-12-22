"""The threaded HTTP server every test fixture uses (#2406)."""
import http.server


class FixtureHTTPServer(http.server.ThreadingHTTPServer):
    """The stdlib listen backlog is 5. A page that loads dozens of module and tile files at once overflows it, and
    on the Windows GPU runners the overflow surfaces as net::ERR_CONNECTION_REFUSED."""

    request_queue_size = 128
    daemon_threads = True
