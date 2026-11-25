import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import threading
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))
from device_bridge import find_device, make_handler


class DeviceBridgeTests(unittest.TestCase):
    def setUp(self):
        class FakeEsp(BaseHTTPRequestHandler):
            identity = {"type": "ringo-esp32-s3-cam", "protocol": 1, "name": "Ringo-0374"}

            def do_GET(self):
                if self.path != "/identity":
                    self.send_error(404)
                    return
                body = json.dumps(self.identity).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, format, *args):
                pass

        self.fake = FakeEsp
        self.esp = ThreadingHTTPServer(("127.0.0.1", 0), FakeEsp)
        self.thread = threading.Thread(target=self.esp.serve_forever)
        self.thread.start()
        self.host = f"127.0.0.1:{self.esp.server_port}"

    def tearDown(self):
        self.esp.shutdown()
        self.thread.join()
        self.esp.server_close()

    def test_valid_identity_and_wrong_service(self):
        self.assertEqual(find_device(self.host), {
            "online": True, "name": "Ringo-0374", "url": f"http://{self.host}/"
        })
        self.fake.identity = {"type": "other-device", "protocol": 1, "name": "Ringo-0374"}
        self.assertEqual(find_device(self.host), {"online": False})

    def test_bridge_limits_browser_origins(self):
        bridge = ThreadingHTTPServer(("127.0.0.1", 0),
                                     make_handler(self.host, {"https://example.netlify.app"}))
        thread = threading.Thread(target=bridge.serve_forever)
        thread.start()
        try:
            url = f"http://127.0.0.1:{bridge.server_port}/device"
            request = Request(url, headers={"Origin": "https://example.netlify.app"})
            with urlopen(request) as response:
                result = json.load(response)
                self.assertTrue(result["online"])
                self.assertEqual(result["url"], f"http://{self.host}/")
                self.assertEqual(response.headers["Access-Control-Allow-Origin"],
                                 "https://example.netlify.app")
            with self.assertRaises(HTTPError) as error:
                urlopen(Request(url, headers={"Origin": "https://untrusted.example"}))
            self.assertEqual(error.exception.code, 403)
        finally:
            bridge.shutdown()
            thread.join()
            bridge.server_close()


if __name__ == "__main__":
    unittest.main()
