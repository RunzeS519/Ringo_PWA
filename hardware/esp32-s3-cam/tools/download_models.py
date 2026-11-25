"""Download the PC-side hand and object models."""

from __future__ import annotations

from pathlib import Path
from urllib.request import urlretrieve

from ultralytics.utils.downloads import attempt_download_asset


MODEL_DIR = Path(__file__).resolve().parents[1] / "models"
HAND_URL = (
    "https://storage.googleapis.com/mediapipe-models/hand_landmarker/"
    "hand_landmarker/float16/1/hand_landmarker.task"
)


def main() -> None:
    MODEL_DIR.mkdir(exist_ok=True)

    hand = MODEL_DIR / "hand_landmarker.task"
    if not hand.is_file():
        partial = hand.with_suffix(".download")
        print(f"Downloading MediaPipe hand model to {hand}")
        urlretrieve(HAND_URL, partial)
        partial.replace(hand)

    objects = MODEL_DIR / "yolo11n-seg.pt"
    if not objects.is_file():
        print(f"Downloading Ultralytics segmentation model to {objects}")
        attempt_download_asset(objects)
        if not objects.is_file():
            raise RuntimeError(f"Object model download failed: {objects}")

    print("Both vision models are ready in", MODEL_DIR)


if __name__ == "__main__":
    main()
