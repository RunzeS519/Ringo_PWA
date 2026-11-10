"""MediaPipe hand landmarks and Ultralytics instance masks on PC frames."""

from __future__ import annotations

from pathlib import Path
import time

import cv2
import numpy as np

from finger_target import FingerRay, ObjectTarget, index_finger_ray


MODEL_DIR = Path(__file__).resolve().parents[1] / "models"


class VisionModels:
    def __init__(self, hand_model: Path | None = None, object_model: Path | None = None,
                 object_confidence: float = 0.35) -> None:
        import mediapipe as mp
        from ultralytics import YOLO

        self.mp = mp
        self.hand_model = hand_model or MODEL_DIR / "hand_landmarker.task"
        self.object_model = object_model or MODEL_DIR / "yolo11n-seg.pt"
        for path in (self.hand_model, self.object_model):
            if not path.is_file():
                raise FileNotFoundError(f"Vision model missing: {path}")
        options = mp.tasks.vision.HandLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(model_asset_path=str(self.hand_model)),
            running_mode=mp.tasks.vision.RunningMode.VIDEO,
            num_hands=1,
        )
        self.hands = mp.tasks.vision.HandLandmarker.create_from_options(options)
        self.objects = YOLO(str(self.object_model))
        self.object_confidence = object_confidence
        self._last_timestamp_ms = 0

    def close(self) -> None:
        self.hands.close()

    def detect_hand(self, frame: np.ndarray) -> FingerRay | None:
        height, width = frame.shape[:2]
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        image = self.mp.Image(image_format=self.mp.ImageFormat.SRGB,
                              data=np.ascontiguousarray(rgb))
        timestamp = max(int(time.monotonic() * 1000), self._last_timestamp_ms + 1)
        self._last_timestamp_ms = timestamp
        result = self.hands.detect_for_video(image, timestamp)
        if not result.hand_landmarks:
            return None
        landmarks = np.array([(p.x, p.y) for p in result.hand_landmarks[0]], dtype=float)
        return index_finger_ray(landmarks, width, height)

    def detect_objects(self, frame: np.ndarray) -> list[ObjectTarget]:
        height, width = frame.shape[:2]
        result = self.objects.predict(frame, conf=self.object_confidence,
                                      imgsz=640, retina_masks=True, verbose=False)[0]
        if result.boxes is None or result.masks is None:
            return []
        masks = result.masks.data.cpu().numpy()
        boxes = result.boxes.xyxy.cpu().numpy()
        classes = result.boxes.cls.cpu().numpy().astype(int)
        scores = result.boxes.conf.cpu().numpy()
        detected: list[ObjectTarget] = []
        for index, (coords, class_id, score) in enumerate(zip(boxes, classes, scores)):
            label = result.names[int(class_id)]
            if label == "person":
                continue  # Avoid selecting the wearer's arm or body.
            mask = masks[index] > 0.5
            if mask.shape != (height, width):
                mask = cv2.resize(mask.astype(np.uint8), (width, height),
                                  interpolation=cv2.INTER_NEAREST).astype(bool)
            x0, y0, x1, y1 = map(int, coords)
            detected.append(ObjectTarget(label, float(score),
                                         (x0, y0, x1 - x0, y1 - y0), mask))
        return detected
