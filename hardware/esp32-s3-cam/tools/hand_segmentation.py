"""MobileSAM hand mask prompted by MediaPipe landmarks, with explicit fallback."""
from pathlib import Path
import cv2
import numpy as np

from roadmap_fusion import hand_mask_from_landmarks

CHECKPOINT = Path(__file__).resolve().parents[1] / "models" / "mobile_sam.pt"


class HandSegmenter:
    def __init__(self, checkpoint: Path = CHECKPOINT) -> None:
        self.predictor = None
        self.mode = "landmark_hull"
        if checkpoint.is_file():
            try:
                import torch
                from mobile_sam import SamPredictor, sam_model_registry
                model = sam_model_registry["vit_t"](checkpoint=str(checkpoint))
                model.to(device="cuda" if torch.cuda.is_available() else "cpu").eval()
                self.predictor = SamPredictor(model)
                self.mode = "MobileSAM"
            except ImportError as error:
                raise RuntimeError("MobileSAM checkpoint found but mobile_sam is not installed") from error

    def segment(self, frame: np.ndarray, landmarks: np.ndarray | None) -> np.ndarray:
        height, width = frame.shape[:2]
        fallback = hand_mask_from_landmarks(landmarks, (height, width))
        if self.predictor is None or landmarks is None:
            return fallback
        points = np.rint(landmarks * [width, height]).astype(np.float32)
        x0, y0 = np.maximum(np.min(points, axis=0)-20, 0)
        x1, y1 = np.minimum(np.max(points, axis=0)+20, [width-1, height-1])
        self.predictor.set_image(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
        masks, scores, _ = self.predictor.predict(
            point_coords=points[[0, 5, 8, 17]],
            point_labels=np.ones(4, dtype=np.int32),
            box=np.array([x0, y0, x1, y1], dtype=np.float32),
            multimask_output=True)
        result = masks[int(np.argmax(scores))].astype(bool)
        return result if np.count_nonzero(result & fallback) > 20 else fallback
