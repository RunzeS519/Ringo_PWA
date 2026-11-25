"""Local device presence check for the Ringo web preview."""

from __future__ import annotations

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import urlopen


def find_device(host: str) -> dict[str, bool | str]:
    try:
        with urlopen(f"http://{host}/identity", timeout=1.5) as response:
            if response.status != 200 or response.headers.get_content_type() != "application/json":
                return {"online": False}
            identity = json.load(response)
    except (HTTPError, URLError, TimeoutError, ValueError, OSError):
        return {"online": False}
    if not isinstance(identity, dict) or identity.get("type") != "ringo-esp32-s3-cam":
        return {"online": False}
    if identity.get("protocol") != 1 or not isinstance(identity.get("name"), str):
        return {"online": False}
    if not re.fullmatch(r"Ringo-[0-9A-F]{4}", identity["name"]):
        return {"online": False}
    return {"online": True, "name": identity["name"], "url": f"http://{host}/"}


def make_handler(esp_host: str, allowed_origins: set[str]) -> type[BaseHTTPRequestHandler]:
    class DeviceHandler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            if self.path != "/device":
                self.send_error(404)
                return
            origin = self.headers.get("Origin")
            if origin and origin not in allowed_origins:
                self.send_error(403)
                return
            body = json.dumps(find_device(esp_host)).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            if origin:
                self.send_header("Access-Control-Allow-Origin", origin)
                self.send_header("Vary", "Origin")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: object) -> None:
            pass

    return DeviceHandler


def main() -> None:
    parser = argparse.ArgumentParser(description="Local Ringo device presence service")
    parser.add_argument("--esp-host", required=True, help="ESP address on the computer's local network")
    parser.add_argument("--port", type=int, default=2702)
    parser.add_argument("--origin", action="append", default=[], help="Exact allowed web origin; repeat as needed")
    args = parser.parse_args()
    server = ThreadingHTTPServer(("127.0.0.1", args.port),
                                 make_handler(args.esp_host, set(args.origin)))
    print(f"Device bridge on 127.0.0.1:{args.port}; ESP at {args.esp_host}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
