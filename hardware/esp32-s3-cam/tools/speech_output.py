"""Rate-limited, non-blocking speech for the PC vision demo on Windows."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
import queue
import subprocess
import threading
import time


@dataclass(frozen=True)
class SpeechObservation:
    label: str
    distance_mm: int | None = None
    estimated: bool = False
    position: str | None = None


_CHINESE_LABELS = {
    "person": "人", "cup": "杯子", "bottle": "瓶子", "keyboard": "键盘",
    "cell phone": "手机", "chair": "椅子", "dining table": "桌子",
    "laptop": "笔记本电脑", "book": "书", "mouse": "鼠标",
    "remote": "遥控器", "sink": "水槽", "toilet": "马桶",
    "manual region": "手动选择区域",
}


def phrase_for(observation: SpeechObservation) -> str:
    label = _CHINESE_LABELS.get(observation.label, observation.label)
    where = f"，在相机画面{observation.position}" if observation.position else ""
    if observation.distance_mm is None:
        return f"识别到{label}{where}，距离未确认"
    centimetres = round(observation.distance_mm / 10)
    qualifier = "估计距离约" if observation.estimated else "距离约"
    return f"识别到{label}{where}，{qualifier}{centimetres}厘米"


class SpeechPolicy:
    """Require a stable target and suppress small or frequent updates."""

    def __init__(self, stable_frames: int = 2, repeat_seconds: float = 8.0) -> None:
        self.stable_frames = stable_frames
        self.repeat_seconds = repeat_seconds
        self._candidate: SpeechObservation | None = None
        self._frames = 0
        self._last: SpeechObservation | None = None
        self._last_at = float("-inf")
        self._missing_since: float | None = None

    def observe(self, current: SpeechObservation | None, now: float) -> str | None:
        if current is None:
            if self._missing_since is None:
                self._missing_since = now
            elif now - self._missing_since >= 2.0:
                self._last = None
            self._candidate = None
            self._frames = 0
            return None
        self._missing_since = None
        old = self._candidate
        same_distance = (old is not None and
                         ((old.distance_mm is None and current.distance_mm is None) or
                          (old.distance_mm is not None and current.distance_mm is not None and
                           abs(old.distance_mm - current.distance_mm) <
                           max(100, old.distance_mm * 0.15))))
        if (old and old.label == current.label and old.estimated == current.estimated and
                old.position == current.position and same_distance):
            self._frames += 1
        else:
            self._frames = 1
        self._candidate = current
        if self._frames < self.stable_frames:
            return None
        if now - self._last_at < self.repeat_seconds:
            return None
        changed = self._last is None or self._last.label != current.label
        if self._last and self._last.label == current.label:
            old_mm, new_mm = self._last.distance_mm, current.distance_mm
            changed = (self._last.position != current.position or
                       (old_mm is None) != (new_mm is None) or
                       self._last.estimated != current.estimated or
                       (old_mm is not None and new_mm is not None and
                        abs(new_mm - old_mm) >= max(100, old_mm * 0.15)))
        if not changed:
            return None
        self._last = current
        self._last_at = now
        return phrase_for(current)


class FoundState:
    """Emit one confirmation when the selected object is stable."""

    def __init__(self, stable_frames: int = 2) -> None:
        self.stable_frames = stable_frames
        self._label: str | None = None
        self._frames = 0
        self._misses = 0
        self.found = False

    def reset(self) -> None:
        self._label = None
        self._frames = 0
        self._misses = 0
        self.found = False

    def observe(self, label: str | None) -> bool:
        if label is None:
            self._misses += 1
            if self._misses >= 3:
                self.reset()
            return False
        self._misses = 0
        if label != self._label:
            self._label = label
            self._frames = 0
            self.found = False
        self._frames += 1
        if self._frames >= self.stable_frames and not self.found:
            self.found = True
            return True
        return False


_SPEAK_SCRIPT = r"""
Add-Type -AssemblyName System.Speech
$speaker = [System.Speech.Synthesis.SpeechSynthesizer]::new()
try {
    $voice = $speaker.GetInstalledVoices() | Where-Object {
        $_.VoiceInfo.Culture.Name -eq 'zh-CN'
    } | Select-Object -First 1
    if ($voice) { $speaker.SelectVoice($voice.VoiceInfo.Name) }
    $speaker.Speak([Console]::In.ReadToEnd())
} finally { $speaker.Dispose() }
"""


class WindowsSpeech:
    """Speak the latest message in a worker so inference never waits for audio."""

    def __init__(self) -> None:
        self._event = threading.Event()
        self._stop = threading.Event()
        self._lock = threading.Lock()
        self._pending: str | None = None
        self._process: subprocess.Popen[str] | None = None
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self) -> None:
        self._thread.start()

    def submit(self, phrase: str) -> None:
        with self._lock:
            self._pending = phrase
        self._event.set()

    def stop(self) -> None:
        self._stop.set()
        self._event.set()
        with self._lock:
            if self._process and self._process.poll() is None:
                self._process.terminate()
        self._thread.join(timeout=2.0)

    def _run(self) -> None:
        while not self._stop.is_set():
            self._event.wait()
            self._event.clear()
            if self._stop.is_set():
                return
            with self._lock:
                phrase, self._pending = self._pending, None
            if not phrase:
                continue
            process = None
            try:
                process = subprocess.Popen(
                    ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", _SPEAK_SCRIPT],
                    stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                    stderr=subprocess.PIPE, text=True, encoding="utf-8")
                with self._lock:
                    self._process = process
                _, error = process.communicate(input=phrase, timeout=15)
                if process.returncode and not self._stop.is_set():
                    print(f"Speech unavailable: {error.strip()}")
            except (OSError, subprocess.TimeoutExpired) as error:
                if process and process.poll() is None:
                    process.kill()
                print(f"Speech unavailable: {error}")
            finally:
                with self._lock:
                    self._process = None


class VoiceCommands:
    """Listen for short Chinese start/stop commands on the PC microphone."""

    def __init__(self) -> None:
        self._commands: queue.Queue[str] = queue.Queue()
        self._process: subprocess.Popen[str] | None = None
        self._thread = threading.Thread(target=self._read, daemon=True)

    def start(self) -> None:
        script = Path(__file__).with_name("voice_commands.ps1")
        try:
            self._process = subprocess.Popen(
                ["powershell.exe", "-NoProfile", "-NonInteractive",
                 "-ExecutionPolicy", "Bypass", "-File", str(script)],
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                text=True, encoding="utf-8", errors="replace", bufsize=1)
        except OSError as error:
            self._commands.put(f"ERROR: {error}")
            return
        self._thread.start()

    def poll(self) -> list[str]:
        commands = []
        while True:
            try:
                commands.append(self._commands.get_nowait())
            except queue.Empty:
                return commands

    def stop(self) -> None:
        if self._process and self._process.poll() is None:
            self._process.terminate()
        if self._thread.is_alive():
            self._thread.join(timeout=2.0)

    def _read(self) -> None:
        assert self._process and self._process.stdout
        for line in self._process.stdout:
            message = line.strip()
            if message:
                self._commands.put(message)
