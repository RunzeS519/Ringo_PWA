"""Relative monocular depth and a deliberately low-confidence TOF anchor.

Depth Anything V2 Small returns relative inverse depth: larger values are
nearer. A single TOF observation fixes only a scale if zero shift is assumed;
the resulting millimetres are a rough demonstration, never a measured range.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np


MODEL_PATH = Path(__file__).resolve().parents[1] / "models" / "depth-anything-v2-small"


class RelativeDepthModel:
    def __init__(self, model_path: Path = MODEL_PATH, input_size: int = 392) -> None:
        if input_size < 196 or input_size % 14:
            raise ValueError("Depth input size must be >=196 and divisible by 14")
        if not (model_path / "model.safetensors").is_file():
            raise FileNotFoundError(f"Depth model missing: {model_path}")
        import torch
        from transformers import AutoImageProcessor, AutoModelForDepthEstimation

        self.torch = torch
        self.processor = AutoImageProcessor.from_pretrained(
            str(model_path), local_files_only=True, use_fast=False)
        self.model = AutoModelForDepthEstimation.from_pretrained(
            str(model_path), local_files_only=True).eval()
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.model.to(self.device)
        self.input_size = input_size

    def infer(self, bgr_frame: np.ndarray) -> np.ndarray:
        height, width = bgr_frame.shape[:2]
        rgb = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
        inputs = self.processor(images=rgb, return_tensors="pt",
                                size={"height": self.input_size, "width": self.input_size})
        inputs = {name: value.to(self.device) for name, value in inputs.items()}
        with self.torch.inference_mode():
            output = self.model(**inputs)
            depth = self.processor.post_process_depth_estimation(
                output, target_sizes=[(height, width)])[0]["predicted_depth"]
        return depth.detach().cpu().numpy().astype(np.float32)


@dataclass(frozen=True)
class DepthEstimate:
    mode: str  # measured, candidate, mono_estimate, relative, invalid
    millimetres: int | None
    relation: str  # nearer, similar, farther, unknown relative to frame median
    target_inverse_depth: float | None
    anchor_inverse_depth: float | None


def _positive_median(values: np.ndarray, minimum_count: int) -> float | None:
    valid = values[np.isfinite(values) & (values > 0.02)]
    if valid.size < minimum_count:
        return None
    return float(np.median(valid))


def _target_value(relative_depth: np.ndarray, mask: np.ndarray) -> float | None:
    if mask.shape != relative_depth.shape:
        return None
    core = cv2.erode(mask.astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
    if np.count_nonzero(core) < 30:
        core = mask.astype(bool)
    return _positive_median(relative_depth[core], 30)


def _anchor_value(relative_depth: np.ndarray, aim: tuple[float, float] | None) -> float | None:
    if aim is None:
        return None
    height, width = relative_depth.shape
    x, y = map(round, aim)
    if not (9 <= x < width - 9 and 9 <= y < height - 9):
        return None
    patch = relative_depth[y - 7:y + 8, x - 7:x + 8]
    value = _positive_median(patch, 100)
    if value is None:
        return None
    valid = patch[np.isfinite(patch) & (patch > 0.02)]
    spread = np.percentile(valid, 90) - np.percentile(valid, 10)
    if (np.median(np.abs(valid - value)) / value > 0.15 or
            spread / value > 0.30):
        return None  # Depth discontinuity: the TOF footprint is ambiguous.
    return value


def estimate_target_depth(relative_depth: np.ndarray, target_mask: np.ndarray,
                          aim: tuple[float, float] | None, tof_mm: int | None,
                          tof_association: str, geometry_calibrated: bool) -> DepthEstimate:
    """Prefer TOF; otherwise scale relative inverse depth with one TOF point.

    The single-point result assumes zero inverse-depth intercept and only
    supports ratios between 0.5 and 2.0. It is intentionally labelled rough.
    """
    target = _target_value(relative_depth, target_mask)
    if target is None:
        return DepthEstimate("invalid", None, "unknown", None, None)
    scene = _positive_median(relative_depth, 30)
    if scene is None:
        relation = "unknown"
    elif target > scene * 1.1:
        relation = "nearer"
    elif target < scene * 0.9:
        relation = "farther"
    else:
        relation = "similar"

    if tof_mm is not None and tof_association == "box_match":
        return DepthEstimate("measured", tof_mm, relation, target, None)
    if tof_mm is not None and tof_association == "candidate":
        return DepthEstimate("candidate", tof_mm, relation, target, None)
    if tof_mm is None or not geometry_calibrated:
        return DepthEstimate("relative", None, relation, target, None)
    anchor = _anchor_value(relative_depth, aim)
    if anchor is None:
        return DepthEstimate("relative", None, relation, target, None)
    ratio = anchor / target
    if not 0.5 <= ratio <= 2.0:
        return DepthEstimate("relative", None, relation, target, anchor)
    estimate_mm = round(tof_mm * ratio)
    return DepthEstimate("mono_estimate", estimate_mm, relation, target, anchor)


def colourize_relative_depth(relative_depth: np.ndarray) -> np.ndarray:
    valid = relative_depth[np.isfinite(relative_depth)]
    if valid.size == 0:
        return np.zeros((*relative_depth.shape, 3), np.uint8)
    low, high = np.percentile(valid, [5, 95])
    normalized = np.clip((relative_depth - low) / max(high - low, 1e-6), 0, 1)
    return cv2.applyColorMap((normalized * 255).astype(np.uint8), cv2.COLORMAP_TURBO)
