"""Serve the local dashboard and collect quotes every four hours."""

import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Lock, Thread
from time import sleep

from collect import DIST, REFRESH_SECONDS, update

collection_lock = Lock()


def refresh():
    with collection_lock:
        return update()


def watch():
    while True:
        try:
            refresh()
        except (OSError, ValueError) as error:
            print(f"Refresh failed: {error}", flush=True)
        sleep(REFRESH_SECONDS)


class DashboardHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_HEAD(self):
        if self.path == "/__refresh":
            self.send_response(204)
            self.end_headers()
        else:
            super().do_HEAD()

    def do_POST(self):
        if self.path != "/__refresh":
            self.send_error(404)
            return
        allowed = {f"http://127.0.0.1:{self.server.server_port}",
                   f"http://localhost:{self.server.server_port}"}
        if self.headers.get("Origin") not in allowed or self.headers.get("X-Tracker-Refresh") != "1":
            self.send_error(403)
            return
        try:
            success = refresh()
        except (OSError, ValueError) as error:
            print(f"Refresh failed: {error}", flush=True)
            self.send_error(500)
            return
        self.send_response(204 if success else 502)
        self.end_headers()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", default=8766, type=int)
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", args.port), partial(DashboardHandler, directory=DIST)) as server:
        print(f"Dashboard at http://127.0.0.1:{server.server_port}/", flush=True)
        Thread(target=watch, daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
