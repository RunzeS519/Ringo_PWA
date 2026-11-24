"""Non-blocking local guidance updates from the vision demo to the voice server."""

from __future__ import annotations

import threading

import requests


def direction_for(instruction: str) -> str:
    if instruction == "ALIGNED":
        return "aligned"
    if instruction.startswith("MOVE "):
        direction = instruction[5:].split("-", 1)[0].lower()
        if direction in {"left", "right", "up", "down"}:
            return direction
    return "off"


class GuidanceSender:
    def __init__(self, url: str) -> None:
        self.url = url
        self.search_url = url.rsplit("/", 1)[0] + "/search"
        self._direction = "off"
        self._target: str | None = None
        self._revision = 0
        self._candidate = "off"
        self._frames = 0
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self) -> None:
        self._thread.start()

    def submit(self, instruction: str) -> None:
        direction = direction_for(instruction)
        with self._lock:
            if direction == "off":
                self._direction = "off"
                self._candidate = "off"
                self._frames = 0
                return
            self._frames = self._frames + 1 if direction == self._candidate else 1
            self._candidate = direction
            if self._frames >= 2:
                self._direction = direction

    def target_snapshot(self) -> tuple[str | None, int]:
        with self._lock:
            return self._target, self._revision

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=1.5)

    def _run(self) -> None:
        session = requests.Session()
        while not self._stop.is_set():
            try:
                response = session.get(self.search_url, timeout=0.35)
                response.raise_for_status()
                state = response.json()
                target = state.get("target")
                revision = state.get("revision")
                if (target is None or isinstance(target, str)) and isinstance(revision, int):
                    with self._lock:
                        if revision != self._revision:
                            self._direction = "off"
                            self._candidate = "off"
                            self._frames = 0
                        self._target = target
                        self._revision = revision
            except (requests.RequestException, ValueError, TypeError):
                with self._lock:
                    self._target = None
                    self._direction = "off"
            with self._lock:
                direction = self._direction
            try:
                session.post(self.url, json={"direction": direction}, timeout=0.35)
            except requests.RequestException:
                pass
            self._stop.wait(0.5)
        try:
            session.post(self.url, json={"direction": "off"}, timeout=0.35)
        except requests.RequestException:
            pass
