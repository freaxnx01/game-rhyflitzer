"""#2406: the fixture HTTP server keeps a deep listen backlog, so a page loading many files at once is never refused.
#2388: its handler keeps connections open (HTTP/1.1), so a page load needs a few connections, not one per file."""
import socket
import threading
from functools import partial
from urllib.parse import urlsplit

import http.client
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


class CountingServer(fixture_server.FixtureHTTPServer):
    """Counts the TCP connections it accepts."""
    accepted = 0

    def get_request(self):
        self.accepted += 1
        return super().get_request()


@pytest.fixture
def counting(tmp_path):
    (tmp_path / "a.js").write_text("a")
    httpd = CountingServer(("127.0.0.1", 0), partial(fixture_server.KeepAliveHandler, directory=str(tmp_path)))
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    client = http.client.HTTPConnection("127.0.0.1", httpd.server_address[1], timeout=5)
    yield httpd, client
    client.close()
    httpd.shutdown()
    httpd.server_close()


def fetch(client, path):
    client.request("GET", path)
    answer = client.getresponse()
    return answer, answer.read()


def test_many_files_share_one_connection(counting):
    httpd, client = counting
    for _ in range(30):
        answer, body = fetch(client, "/a.js")
        assert (answer.status, body) == (200, b"a")
    assert httpd.accepted == 1


def test_a_missing_file_does_not_break_the_next_request(counting):
    _, client = counting
    assert fetch(client, "/missing.js")[0].status == 404
    assert fetch(client, "/a.js")[1] == b"a"


def test_small_answers_are_not_held_back():
    assert fixture_server.KeepAliveHandler.disable_nagle_algorithm is True


def test_the_game_server_fixture_speaks_http_1_1(server):
    client = http.client.HTTPConnection(urlsplit(server).netloc, timeout=5)
    answer, _ = fetch(client, "/version.js")
    client.close()
    assert (answer.status, answer.version) == (200, 11)


def test_the_world_host_speaks_http_1_1_and_allows_other_origins(world_host):
    url, root = world_host
    (root / "w.json").write_text("{}")
    client = http.client.HTTPConnection(urlsplit(url).netloc, timeout=5)
    answer, _ = fetch(client, "/w.json")
    client.close()
    assert (answer.version, answer.getheader("Access-Control-Allow-Origin")) == (11, "*")
