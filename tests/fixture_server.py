"""The threaded HTTP server every test fixture uses (#2406)."""
import http.server


class FixtureHTTPServer(http.server.ThreadingHTTPServer):
    """The stdlib listen backlog is 5. A page that loads dozens of module and tile files at once overflows it, and
    on the Windows GPU runners the overflow surfaces as net::ERR_CONNECTION_REFUSED."""

    request_queue_size = 128
    daemon_threads = True


class KeepAliveHandler(http.server.SimpleHTTPRequestHandler):
    """One TCP connection per file lost requests on the Windows runners (#2388, #2466): a page load opened about 240
    of them and Windows ran out of socket buffers or ports. HTTP/1.1 serves the whole load over a few kept connections;
    without disable_nagle_algorithm every small answer waits for the browser's delayed ACK before it is sent."""

    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True
