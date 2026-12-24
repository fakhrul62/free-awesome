"""Local server for the icon picker: python serve.py [--open]

Python's built-in "http.server" command refuses connections when many icons load at once,
which leaves blank tiles. This one queues them, and sends the same security headers as the
live site so problems show up here first.
"""

import json
import sys
import webbrowser
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = 5177
URL = f"http://127.0.0.1:{PORT}/"
RULES = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))["headers"]
SITE_HEADERS = next(rule["headers"] for rule in RULES if rule["source"] == "/(.*)")


class Server(ThreadingHTTPServer):
    request_queue_size = 256
    # On Windows, address reuse would let two copies share the port
    allow_reuse_address = sys.platform != "win32"


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".svg": "image/svg+xml"}

    def end_headers(self):
        for header in SITE_HEADERS:
            self.send_header(header["key"], header["value"])
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_request(self, code="-", size="-"):
        if str(getattr(code, "value", code)) >= "400":
            super().log_request(code, size)


if __name__ == "__main__":
    should_open = "--open" in sys.argv
    try:
        server = Server(("127.0.0.1", PORT), partial(Handler, directory=str(ROOT)))
    except OSError:
        print(f"Port {PORT} is already in use. The site may already be running at {URL}")
        if should_open:
            webbrowser.open(URL)
        sys.exit(0 if should_open else 1)
    print(f"Icon picker is running at {URL}  (Ctrl+C to stop)", flush=True)
    if should_open:
        webbrowser.open(URL)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
