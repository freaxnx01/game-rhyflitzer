"""#2406: the fixture HTTP server keeps a deep listen backlog, so a page loading many files at once is never refused."""
import socket
from functools import partial

import http.server
import pytest

import fixture_server


def test_fixture_server_backlog_is_deeper_than_the_stdlib_default():
    assert fixture_server.FixtureHTTPServer.request_queue_size >= 128
    assert http.server.ThreadingHTTPServer.request_queue_size < 128


def test_fixture_server_accepts_a_burst_of_connections_without_refusal(tmp_path):
    (tmp_path / "a.txt").write_text("a")
    httpd = fixture_server.FixtureHTTPServer(("127.0.0.1", 0), partial(http.server.SimpleHTTPRequestHandler, directory=str(tmp_path)))
    port = httpd.server_address[1]
    try:
        # the serve loop is not running yet: every connection queues in the kernel backlog
        socks = []
        for _ in range(64):
            s = socket.socket()
            s.settimeout(5)
            s.connect(("127.0.0.1", port))   # ConnectionRefusedError / timeout here = backlog overflow
            socks.append(s)
        for s in socks:
            s.close()
    finally:
        httpd.server_close()
