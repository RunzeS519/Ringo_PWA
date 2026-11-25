"""ESP32 camera, TOF projection, target selection and voice guidance demo."""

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
from guidance_link import GuidanceSender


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
        self.distance_mm: int | None = None

    def mouse(self, event: int, x: int, y: int, flags: int, userdata: object) -> None:
        if self.calibration_mode and event == cv2.EVENT_LBUTTONDOWN:
            if self.distance_mm is None:
                print("Calibration sample rejected: TOF distance is invalid or stale")
            else:
                self.samples.append((float(self.distance_mm), float(x), float(y)))
                print(f"Sample {len(self.samples)}: {self.distance_mm} mm -> ({x}, {y})")


def draw_overlay(
    frame: np.ndarray,
    objects: list[ObjectTarget],
    ray: FingerRay | None,
    hit: PointingHit | None,
    distance_mm: int | None,
    fps: float,
    mapping: Mapping,
    interaction: Interaction,
    auto_target: ObjectTarget | None = None,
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

    status = "WAITING FOR SEARCH TARGET"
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

    target_obj: ObjectTarget | None = hit.target if hit else auto_target
    auto_selected = hit is None and auto_target is not None
    target = target_obj.box if target_obj else None
    target_distance: int | None = None
    if target:
        x, y, w, h = target
        instruction = alignment_instruction(target, frame.shape, guidance_point)
        association, _coverage = tof_association(
            target_obj, aim, mapping.cone_radius_px(distance_mm) if aim else 0.0,
            mapping.calibrated)
        if association == "box_match":
            target_distance = distance_mm
        colour = (0, 255, 0) if target_distance is not None else (255, 180, 0)
        cv2.rectangle(frame, (x, y), (x + w, y + h), colour, 2)
        if aim:
            cv2.line(frame, tuple(round(q) for q in aim), (x + w // 2, y + h // 2), colour, 2)
        if auto_selected:
            status = f"AUTO OBJECT: {target_obj.label} / CAMERA GUIDANCE"
        else:
            status = instruction if instruction != "ALIGNED" else (
                "ALIGNED / TOF BOX MATCH" if target_distance is not None else
                "ALIGNED / TOF CANDIDATE" if association == "candidate" else
                "ALIGNED / RANGE NOT ATTRIBUTED")
            status = f"{target_obj.label}: {status}"
        status_colour = colour
        if target_distance is not None:
            cv2.putText(frame, f"{target_obj.label}: TOF {target_distance} mm", (x, max(115, y - 12)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2, cv2.LINE_AA)
        elif association == "candidate":
            cv2.putText(frame, f"{target_obj.label}: TOF candidate {distance_mm} mm", (x, max(115, y - 12)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 190, 255), 2, cv2.LINE_AA)
    else:
        instruction = "NO TARGET"
        status = "TARGET NOT SELECTED" if objects else "TARGET NOT VISIBLE"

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
    cv2.putText(frame, f"FPS {fps:.1f} | C: calibrate | Q: quit", (12, height - 12),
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
    parser.add_argument("--guidance-url", default="http://127.0.0.1:2701/guidance",
                        help="Local voice server guidance endpoint")
    args = parser.parse_args()
    stream_url = f"http://{args.host}:81/stream"
    distance_url = f"http://{args.host}/distance"
    models = VisionModels(object_confidence=args.object_conf)

    distance = DistanceReader(distance_url)
    guidance = GuidanceSender(args.guidance_url)
    distance.start()
    guidance.start()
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
    fps = 0.0
    fps_started = time.monotonic()
    fps_frames = 0
    last_search_revision = -1

    print(f"Video: {stream_url}")
    print(f"Depth: {distance_url}")
    print(f"Device voice guidance: {args.guidance_url}")
    print("Point your index finger at a requested object when multiple are visible.")
    print("C: calibrate, M: flip TOF side, S: fit/save, U: undo, Q: quit")
    window = "ESP32 Vision + TOF"
    cv2.namedWindow(window, cv2.WINDOW_AUTOSIZE)
    cv2.setMouseCallback(window, interaction.mouse)
    try:
        for frame in iter_mjpeg_frames(stream_url):
            search_target, search_revision = guidance.target_snapshot()
            if search_revision != last_search_revision:
                print(f"Search target: {search_target or 'off'}")
                last_search_revision = search_revision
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
            fps_frames += 1
            mm, distance_age = distance.snapshot()
            if distance_age > 0.4:
                mm = None
            interaction.distance_mm = mm
            ray = None
            hit = None
            auto_target = None
            if not interaction.calibration_mode:
                ray = models.detect_hand(frame)
                objects = models.detect_objects(frame)
                selectable = [obj for obj in objects if obj.label == search_target]
                if ray is not None:
                    hit = first_pointed_object(ray, selectable, width, height)
                if hit is None:
                    auto_target = single_visible_object(selectable)
            else:
                objects = []

            elapsed = time.monotonic() - fps_started
            if elapsed >= 1.0:
                fps = fps_frames / elapsed
                fps_started = time.monotonic()
                fps_frames = 0

            instruction = draw_overlay(frame, objects, ray, hit, mm, fps, mapping,
                                       interaction, auto_target)
            guidance.submit(
                instruction if search_target and mapping.calibrated and mm is not None
                else "NO TARGET"
            )
            cv2.imshow(window, frame)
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
    finally:
        models.close()
        guidance.stop()
        distance.stop()
        cv2.destroyAllWindows()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
