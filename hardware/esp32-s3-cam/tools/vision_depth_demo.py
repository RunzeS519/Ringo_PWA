"""ESP32 camera, TOF projection, target selection and haptic guidance demo."""

from __future__ import annotations

import argparse
from pathlib import Path
import threading
import time

import cv2
import numpy as np
import requests

from target_geometry import Mapping, fit_mapping
from finger_target import (FingerRay, ObjectTarget, PointingHit, first_pointed_object,
                           single_visible_object, tof_association)
from vision_models import VisionModels
from mono_depth import RelativeDepthModel, colourize_relative_depth, estimate_target_depth
from speech_output import (FoundState, SpeechObservation, SpeechPolicy,
                           VoiceCommands, WindowsSpeech)
from voice_dialogue import TargetDialogue
from hand_segmentation import HandSegmenter
from roadmap_fusion import ScoredTarget, metric_depth_from_tof, rank_targets


CALIBRATION_PATH = Path(__file__).with_name("tof_camera_calibration.json")


class DistanceReader:
    def __init__(self, url: str) -> None:
        self.url = url
        self.mm: int | None = None
        self.age_ms: int | None = None
        self.updated_at = 0.0
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=1.0)

    def snapshot(self) -> tuple[int | None, float]:
        age = time.monotonic() - self.updated_at if self.updated_at else float("inf")
        return self.mm, age + (self.age_ms or 0) / 1000.0

    def _run(self) -> None:
        session = requests.Session()
        while not self._stop.is_set():
            try:
                response = session.get(self.url, timeout=0.4)
                response.raise_for_status()
                data = response.json()
                value = int(data["mm"]) if data.get("valid") else None
                self.mm = value if value is not None and 0 < value <= 600 else None
                self.age_ms = int(data.get("age_ms", 0))
                self.updated_at = time.monotonic()
            except (requests.RequestException, ValueError, KeyError, TypeError):
                self.mm = None
            self._stop.wait(0.10)


class HapticGuide:
    """Send rate-limited direction cues to the ESP32/DRV2605L."""

    def __init__(self, url: str) -> None:
        self.url = url
        self._command = "off"
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        self._thread.join(timeout=1.0)

    def submit(self, instruction: str) -> None:
        command = "off"
        if instruction == "ALIGNED":
            command = "aligned"
        elif instruction.startswith("MOVE "):
            # Combined instructions are vertical first. Once that axis enters
            # the dead zone, the horizontal cue automatically takes over.
            direction = instruction[5:].split("-", 1)[0].lower()
            if direction in {"left", "right", "up", "down"}:
                command = direction
        with self._lock:
            self._command = command

    def _run(self) -> None:
        session = requests.Session()
        sent_command = ""
        sent_at = 0.0
        while not self._stop.is_set():
            with self._lock:
                command = self._command
            now = time.monotonic()
            repeat_after = 1.5 if command == "aligned" else 0.7
            if command != sent_command or (command not in {"off", "aligned"} and
                                           now - sent_at >= repeat_after):
                try:
                    response = session.get(self.url, params={"cmd": command}, timeout=0.35)
                    response.raise_for_status()
                    sent_command = command
                    sent_at = now
                except requests.RequestException:
                    pass
            self._stop.wait(0.05)

        try:
            session.get(self.url, params={"cmd": "off"}, timeout=0.2)
        except requests.RequestException:
            pass


def alignment_instruction(face: tuple[int, int, int, int], frame_shape: tuple[int, ...],
                          aim: tuple[float, float]) -> str:
    x, y, w, h = face
    frame_h, frame_w = frame_shape[:2]
    dx = x + w / 2 - aim[0]
    dy = y + h / 2 - aim[1]
    dead_x = max(8, min(w * 0.18, frame_w * 0.025))
    dead_y = max(8, min(h * 0.18, frame_h * 0.025))

    horizontal = "RIGHT" if dx > dead_x else "LEFT" if dx < -dead_x else ""
    vertical = "DOWN" if dy > dead_y else "UP" if dy < -dead_y else ""
    if horizontal and vertical:
        return f"MOVE {vertical}-{horizontal}"
    if horizontal or vertical:
        return f"MOVE {horizontal or vertical}"
    return "ALIGNED"


class Interaction:
    def __init__(self, calibration_mode: bool = False) -> None:
        self.calibration_mode = calibration_mode
        self.samples: list[tuple[float, float, float]] = []
        self.selected_box: tuple[int, int, int, int] | None = None
        self._drag_start: tuple[int, int] | None = None
        self.drag_end: tuple[int, int] | None = None
        self.distance_mm: int | None = None

    def mouse(self, event: int, x: int, y: int, flags: int, userdata: object) -> None:
        if self.calibration_mode:
            if event == cv2.EVENT_LBUTTONDOWN:
                if self.distance_mm is None:
                    print("Calibration sample rejected: TOF distance is invalid or stale")
                else:
                    self.samples.append((float(self.distance_mm), float(x), float(y)))
                    print(f"Sample {len(self.samples)}: {self.distance_mm} mm -> ({x}, {y})")
            return
        if event == cv2.EVENT_LBUTTONDOWN:
            self._drag_start = (x, y)
            self.drag_end = (x, y)
        elif event == cv2.EVENT_MOUSEMOVE and self._drag_start is not None:
            self.drag_end = (x, y)
        elif event == cv2.EVENT_LBUTTONUP and self._drag_start is not None:
            x0, y0 = self._drag_start
            x1, y1 = x, y
            self._drag_start = None
            self.drag_end = None
            if abs(x1 - x0) >= 12 and abs(y1 - y0) >= 12:
                self.selected_box = (min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0))

    def drag_box(self) -> tuple[int, int, int, int] | None:
        if self._drag_start is None or self.drag_end is None:
            return None
        x0, y0 = self._drag_start
        x1, y1 = self.drag_end
        return min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0)


def draw_overlay(
    frame: np.ndarray,
    objects: list[ObjectTarget],
    ray: FingerRay | None,
    hit: PointingHit | None,
    distance_mm: int | None,
    fps: float,
    mapping: Mapping,
    interaction: Interaction,
    relative_depth: np.ndarray | None = None,
    auto_target: ObjectTarget | None = None,
    speech_observations: list[SpeechObservation] | None = None,
    scored: ScoredTarget | None = None,
) -> str:
    height, width = frame.shape[:2]
    aim = mapping.project(distance_mm) if distance_mm is not None else None
    guidance_point = aim if aim is not None else (width / 2, height / 2)
    if aim is not None:
        pixel = tuple(round(coordinate) for coordinate in aim)
        cv2.drawMarker(frame, pixel, (0, 255, 255), cv2.MARKER_CROSS, 30, 2)
        radius = round(mapping.cone_radius_px(distance_mm))
        cv2.circle(frame, pixel, radius, (0, 130, 255), 1)

    if interaction.calibration_mode:
        for index, (_, u, v) in enumerate(interaction.samples):
            cv2.circle(frame, (round(u), round(v)), 5, (255, 255, 0), -1)
            cv2.putText(frame, str(index + 1), (round(u) + 8, round(v) - 5),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 0), 1)
        status = "CALIBRATION: click TOF-axis marker at 3+ distances"
        detail = f"samples={len(interaction.samples)}  M: side  S: fit/save  U: undo  C: exit"
        cv2.rectangle(frame, (0, 0), (width, 76), (18, 18, 18), -1)
        cv2.putText(frame, status, (12, 28), cv2.FONT_HERSHEY_SIMPLEX, 0.58,
                    (255, 255, 0), 2, cv2.LINE_AA)
        cv2.putText(frame, detail, (12, 60), cv2.FONT_HERSHEY_SIMPLEX, 0.55,
                    (255, 255, 255), 1, cv2.LINE_AA)
        return "NO TARGET"

    status = "POINT INDEX FINGER OR DRAG TARGET BOX"
    status_colour = (0, 165, 255)
    for obj in objects:
        x, y, w, h = obj.box
        cv2.rectangle(frame, (x, y), (x + w, y + h), (120, 120, 120), 1)
        cv2.putText(frame, f"{obj.label} {obj.confidence:.2f}", (x, max(110, y - 5)),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.45, (200, 200, 200), 1, cv2.LINE_AA)
    if ray is not None:
        tip = tuple(round(p) for p in ray.tip)
        end = (round(ray.tip[0] + 1000 * ray.direction[0]),
               round(ray.tip[1] + 1000 * ray.direction[1]))
        cv2.arrowedLine(frame, tip, end, (255, 0, 255), 2, tipLength=0.03)
        cv2.circle(frame, tip, 5, (255, 0, 255), -1)
    if hit is not None:
        cv2.circle(frame, hit.pixel, 7, (255, 0, 255), 2)

    target_obj: ObjectTarget | None = scored.target if scored else (hit.target if hit else auto_target)
    auto_selected = hit is None and auto_target is not None
    if interaction.selected_box is not None:
        x, y, w, h = interaction.selected_box
        mask = np.zeros((height, width), dtype=bool)
        mask[max(0, y):min(height, y + h), max(0, x):min(width, x + w)] = True
        target_obj = ObjectTarget("manual region", 1.0, interaction.selected_box, mask)
        auto_selected = False
    target = target_obj.box if target_obj else None
    target_distance: int | None = None
    if target:
        x, y, w, h = target
        instruction = ("NO TARGET" if auto_selected else
                       alignment_instruction(target, frame.shape, guidance_point))
        association, _coverage = tof_association(
            target_obj, aim, mapping.cone_radius_px(distance_mm) if aim else 0.0,
            mapping.calibrated)
        depth_reading = (estimate_target_depth(relative_depth, target_obj.mask, aim,
                         distance_mm, association, mapping.calibrated)
                         if relative_depth is not None else None)
        if association == "box_match":
            target_distance = distance_mm
        if speech_observations is not None:
            estimated_mm = (depth_reading.millimetres
                            if depth_reading and depth_reading.mode == "mono_estimate" else None)
            centre_x = (x + w / 2) / width
            position = ("左侧" if centre_x < 0.4 else
                        "右侧" if centre_x > 0.6 else "中央")
            speech_observations.append(SpeechObservation(
                target_obj.label,
                target_distance if target_distance is not None else estimated_mm,
                target_distance is None and estimated_mm is not None,
                position))
        colour = (0, 255, 0) if target_distance is not None else (255, 180, 0)
        cv2.rectangle(frame, (x, y), (x + w, y + h), colour, 2)
        if aim:
            cv2.line(frame, tuple(round(q) for q in aim), (x + w // 2, y + h // 2), colour, 2)
        if auto_selected:
            status = f"AUTO OBJECT: {target_obj.label} / NO FINGER GUIDANCE"
        else:
            status = instruction if instruction != "ALIGNED" else (
                "ALIGNED / TOF BOX MATCH" if target_distance is not None else
                "ALIGNED / TOF CANDIDATE" if association == "candidate" else
                "ALIGNED / RANGE NOT ATTRIBUTED")
            if depth_reading and depth_reading.mode == "mono_estimate":
                status += " / MONO ESTIMATE"
            status = f"{target_obj.label}: {status}"
        if scored is not None:
            status += f" / SCORE {scored.score:.2f}"
        status_colour = colour
        if target_distance is not None:
            cv2.putText(frame, f"{target_obj.label}: TOF {target_distance} mm", (x, max(115, y - 12)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2, cv2.LINE_AA)
        elif association == "candidate":
            cv2.putText(frame, f"{target_obj.label}: TOF candidate {distance_mm} mm", (x, max(115, y - 12)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 190, 255), 2, cv2.LINE_AA)
        elif depth_reading and depth_reading.mode == "mono_estimate":
            cv2.putText(frame, f"{target_obj.label}: MONO~ {depth_reading.millimetres} mm", (x, max(115, y - 12)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 220, 0), 2, cv2.LINE_AA)
        elif depth_reading and depth_reading.mode == "relative":
            cv2.putText(frame, f"{target_obj.label}: relative {depth_reading.relation}", (x, max(115, y - 12)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 220, 0), 2, cv2.LINE_AA)
    else:
        instruction = "NO TARGET"
        status = ("OBJECTS DETECTED / POINT OR DRAG TO SELECT" if objects else
                  "POINT INDEX FINGER OR DRAG TARGET BOX")

    drag = interaction.drag_box()
    if drag:
        x, y, w, h = drag
        cv2.rectangle(frame, (x, y), (x + w, y + h), (255, 255, 0), 1)
    distance_text = f"TOF: {distance_mm} mm" if distance_mm is not None else "TOF: INVALID"
    geometry_text = ("GEOMETRY: SAMPLED" if mapping.calibrated else "GEOMETRY: APPROXIMATE")
    if not mapping.intrinsics_calibrated:
        geometry_text += " / FOV ASSUMED"
    cv2.rectangle(frame, (0, 0), (width, 95), (18, 18, 18), -1)
    cv2.putText(frame, status, (16, 31), cv2.FONT_HERSHEY_SIMPLEX, 0.65,
                status_colour, 2, cv2.LINE_AA)
    cv2.putText(frame, distance_text, (16, 63), cv2.FONT_HERSHEY_SIMPLEX, 0.72,
                (255, 255, 255), 2, cv2.LINE_AA)
    cv2.putText(frame, geometry_text, (16, 87), cv2.FONT_HERSHEY_SIMPLEX, 0.50,
                (0, 200, 255), 1, cv2.LINE_AA)
    cv2.putText(frame, f"FPS {fps:.1f} | C: calibrate | X: clear manual | Q: quit", (12, height - 12),
                cv2.FONT_HERSHEY_SIMPLEX, 0.48, (220, 220, 220), 1, cv2.LINE_AA)
    return instruction


def iter_mjpeg_frames(url: str):
    """Read MJPEG continuously, yielding the newest decoded frame only."""
    condition = threading.Condition()
    stop = threading.Event()
    state: dict[str, object] = {"frame": None, "sequence": 0}

    def receive() -> None:
        while not stop.is_set():
            try:
                with requests.get(url, stream=True, timeout=(3.0, 10.0)) as response:
                    response.raise_for_status()
                    buffer = bytearray()
                    for chunk in response.iter_content(chunk_size=4096):
                        if stop.is_set():
                            break
                        if not chunk:
                            continue
                        buffer.extend(chunk)
                        newest_jpeg = None
                        while True:
                            start = buffer.find(b"\xff\xd8")
                            end = buffer.find(b"\xff\xd9", start + 2) if start >= 0 else -1
                            if start < 0 or end < 0:
                                break
                            newest_jpeg = bytes(buffer[start:end + 2])
                            del buffer[:end + 2]
                        if newest_jpeg is not None:
                            frame = cv2.imdecode(np.frombuffer(newest_jpeg, dtype=np.uint8),
                                                 cv2.IMREAD_COLOR)
                            if frame is not None:
                                with condition:
                                    state["frame"] = frame
                                    state["sequence"] = int(state["sequence"]) + 1
                                    condition.notify()
                        if len(buffer) > 2_000_000:
                            buffer.clear()
            except requests.RequestException as error:
                print(f"Video reconnecting: {error}")
            stop.wait(0.5)

    receiver = threading.Thread(target=receive, daemon=True)
    receiver.start()
    last_sequence = 0
    try:
        while True:
            with condition:
                condition.wait_for(lambda: int(state["sequence"]) > last_sequence,
                                   timeout=1.0)
                if int(state["sequence"]) == last_sequence:
                    continue
                last_sequence = int(state["sequence"])
                frame = state["frame"]
            if frame is not None:
                yield frame
    finally:
        stop.set()
        receiver.join(timeout=1.0)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="192.168.4.1")
    parser.add_argument("--hfov-deg", type=float, default=60.0,
                        help="Provisional camera horizontal FOV until intrinsic calibration")
    parser.add_argument("--side", choices=("left", "right"), default="right",
                        help="Starting side of TOF window as seen from camera view")
    parser.add_argument("--calibrate", action="store_true", help="Start in calibration mode")
    parser.add_argument("--preview", action="store_true",
                        help="Run vision preview before TOF geometry calibration")
    parser.add_argument("--object-conf", type=float, default=0.35,
                        help="Minimum object segmentation confidence")
    parser.add_argument("--no-depth", action="store_true",
                        help="Disable the monocular depth model for faster visual debugging")
    parser.add_argument("--depth-size", type=int, default=392,
                        help="Depth model input size (multiple of 14, default 392)")
    parser.add_argument("--no-speech", action="store_true",
                        help="Disable PC voice announcements")
    parser.add_argument("--no-voice-control", action="store_true",
                        help="Start detection immediately without microphone commands")
    args = parser.parse_args()
    stream_url = f"http://{args.host}:81/stream"
    distance_url = f"http://{args.host}/distance"
    haptic_url = f"http://{args.host}/haptic"

    models = VisionModels(object_confidence=args.object_conf)
    hand_segmenter = HandSegmenter()
    depth_model = None if args.no_depth else RelativeDepthModel(input_size=args.depth_size)

    distance = DistanceReader(distance_url)
    haptic = HapticGuide(haptic_url)
    speech = None if args.no_speech else WindowsSpeech()
    speech_policy = SpeechPolicy()
    voice = None if args.no_voice_control else VoiceCommands()
    dialogue = TargetDialogue()
    found_state = FoundState()
    detecting = voice is None
    search_notice_at = time.monotonic()
    distance.start()
    haptic.start()
    if speech is not None:
        speech.start()
    if voice is not None:
        voice.start()
    needs_calibration = True
    if CALIBRATION_PATH.exists():
        try:
            needs_calibration = not Mapping.load(CALIBRATION_PATH).calibrated
        except (OSError, ValueError, TypeError, KeyError):
            pass
    interaction = Interaction(calibration_mode=args.calibrate or
                              (needs_calibration and not args.preview))
    if needs_calibration and args.preview and not args.calibrate:
        print("Preview mode: TOF geometry is approximate; target millimetres require calibration")
    mapping: Mapping | None = None
    objects: list[ObjectTarget] = []
    frame_index = 0
    fps = 0.0
    fps_started = time.monotonic()
    fps_frames = 0

    print(f"Video: {stream_url}")
    print(f"Depth: {distance_url}")
    print(f"Haptic: {haptic_url}")
    print(f"PC speech: {'off' if speech is None else 'Windows system voice'}")
    print("Voice dialogue: ask 杯子在哪里 / 它多远 / 再说一遍 / 停止寻找")
    print(f"Monocular depth: {'off' if depth_model is None else 'Depth Anything V2 Small, relative inverse depth'}")
    print(f"Hand segmentation: {hand_segmenter.mode}; 3D confirmation requires camera calibration and ToF target coverage")
    print("Point your index finger at a detected object, or drag a box for small targets.")
    print("C: calibrate, M: flip TOF side, S: fit/save, U: undo, X: clear manual target, Q: quit")
    cv2.namedWindow("ESP32 Vision + TOF Depth", cv2.WINDOW_AUTOSIZE)
    cv2.setMouseCallback("ESP32 Vision + TOF Depth", interaction.mouse)
    try:
        for frame in iter_mjpeg_frames(stream_url):
            if voice is not None:
                for command in voice.poll():
                    if command.startswith("HEARD:"):
                        utterance = command[6:]
                        previous_target = dialogue.target
                        reply = dialogue.handle(utterance)
                        if reply.action in {"search", "stop"}:
                            detecting = dialogue.target is not None
                        if previous_target != dialogue.target or reply.action == "stop":
                            found_state.reset()
                            speech_policy = SpeechPolicy()
                            search_notice_at = time.monotonic()
                            haptic.submit("NO TARGET")
                            interaction.selected_box = None
                        if reply.phrase and speech is not None:
                            speech.submit(reply.phrase)
                        if reply.action != "ignore":
                            print(f"Voice: {utterance} -> {reply.action} {dialogue.target}")
                    elif command != "READY":
                        print(f"Voice control: {command}")
            height, width = frame.shape[:2]
            if mapping is None:
                if CALIBRATION_PATH.exists():
                    try:
                        mapping = Mapping.load(CALIBRATION_PATH).scaled(width, height)
                        print(f"Loaded calibration: {CALIBRATION_PATH}")
                    except (OSError, ValueError, TypeError, KeyError) as error:
                        print(f"Could not load calibration: {error}")
                if mapping is None:
                    mapping = Mapping.approximate(width, height, args.hfov_deg, args.side)
                    print(f"Provisional camera FOV {args.hfov_deg} deg; TOF x-offset {mapping.offset_x_mm:+.1f} mm")
            frame_index += 1
            fps_frames += 1
            mm, distance_age = distance.snapshot()
            if distance_age > 0.4:
                mm = None
            interaction.distance_mm = mm
            ray = None
            hit = None
            auto_target = None
            relative_depth = None
            scored = None
            if detecting and not interaction.calibration_mode:
                ray = models.detect_hand(frame)
                objects = models.detect_objects(frame)
                selectable = ([obj for obj in objects if obj.label == dialogue.target]
                              if voice is not None else objects)
                if depth_model is not None:
                    relative_depth = depth_model.infer(frame)
                aim = mapping.project(mm) if mm is not None else None
                hand_mask = hand_segmenter.segment(frame, ray.landmarks if ray else None)
                metric_depth = metric_depth_from_tof(relative_depth, aim, mm)
                ranking = rank_targets(selectable, ray, hand_mask, metric_depth,
                                       mapping, aim, mm)
                if ranking:
                    scored = ranking[0]
                elif ray is not None:
                    hit = first_pointed_object(ray, selectable, width, height)
                if scored is None and hit is None:
                    auto_target = single_visible_object(selectable)
            else:
                objects = []

            now = time.monotonic()
            elapsed = now - fps_started
            if elapsed >= 1.0:
                fps = fps_frames / elapsed
                fps_started = now
                fps_frames = 0

            speech_observations: list[SpeechObservation] = []
            instruction = draw_overlay(frame, objects, ray, hit, mm, fps, mapping,
                                       interaction, relative_depth, auto_target,
                                       speech_observations, scored)
            if detecting and not interaction.calibration_mode:
                selected_label = speech_observations[0].label if speech_observations else None
                if voice is not None and selected_label != dialogue.target:
                    selected_label = None
                found_state.observe(selected_label if scored and scored.confirmed else None)
                haptic.submit("ALIGNED" if found_state.found else "NO TARGET")
                if voice is not None and found_state.found and speech_observations:
                    dialogue.last_observation = speech_observations[0]
            else:
                found_state.reset()
                haptic.submit("NO TARGET")
            if speech is not None and detecting and not interaction.calibration_mode:
                phrase = speech_policy.observe(
                    speech_observations[0] if speech_observations else None, now)
                if phrase:
                    speech.submit(phrase)
                    if voice is not None and speech_observations:
                        dialogue.remember(speech_observations[0], phrase)
                    search_notice_at = now
                elif not found_state.found and now - search_notice_at >= 8.0:
                    speech.submit("尚未找到目标，请调整方向")
                    search_notice_at = now
            if not detecting:
                cv2.putText(frame, "ASK: WHERE IS THE CUP?", (12, 125),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 220, 255), 2, cv2.LINE_AA)
            cv2.imshow("ESP32 Vision + TOF Depth", frame)
            if relative_depth is not None:
                depth_visual = colourize_relative_depth(relative_depth)
                cv2.putText(depth_visual, "RELATIVE DEPTH: warm = near", (12, 28),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 2, cv2.LINE_AA)
                cv2.imshow("Relative Depth (not millimetres)", depth_visual)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27):
                break
            if key == ord("c"):
                interaction.calibration_mode = not interaction.calibration_mode
                interaction.samples.clear()
                print("Calibration mode", "ON" if interaction.calibration_mode else "OFF")
            elif key == ord("m") and interaction.calibration_mode:
                mapping.offset_x_mm = -mapping.offset_x_mm
                mapping.calibrated = False
                interaction.samples.clear()
                print(f"Provisional TOF side: {'right' if mapping.offset_x_mm > 0 else 'left'}")
            elif key == ord("u") and interaction.calibration_mode and interaction.samples:
                print("Removed sample", interaction.samples.pop())
            elif key == ord("s") and interaction.calibration_mode:
                try:
                    fitted = fit_mapping(mapping, interaction.samples)
                    if fitted.rms_px is None or fitted.rms_px > 20:
                        raise ValueError(f"Fit residual {fitted.rms_px:.1f} px is too high")
                    fitted.save(CALIBRATION_PATH)
                    mapping = fitted
                    interaction.calibration_mode = False
                    print(f"Saved {CALIBRATION_PATH}: x={mapping.offset_x_mm:+.1f} mm, "
                          f"y={mapping.offset_y_mm:+.1f} mm, yaw={mapping.yaw_deg:+.2f} deg, "
                          f"pitch={mapping.pitch_deg:+.2f} deg, RMS={mapping.rms_px:.1f} px")
                except (ValueError, OSError) as error:
                    print(f"Calibration not saved: {error}")
            elif key == ord("x"):
                interaction.selected_box = None
    finally:
        models.close()
        if speech is not None:
            speech.stop()
        if voice is not None:
            voice.stop()
        haptic.stop()
        distance.stop()
        cv2.destroyAllWindows()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
