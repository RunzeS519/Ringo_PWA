"""Select the first segmented object intersected by a visible index-finger ray.

All pointing calculations are 2D image geometry. They do not infer a 3D
finger ray or fingertip-to-object distance.
"""

from __future__ import annotations

from dataclasses import dataclass
import math

import numpy as np


@dataclass
class ObjectTarget:
    label: str
    confidence: float
    box: tuple[int, int, int, int]
    mask: np.ndarray  # H x W, boolean at the original frame resolution.


@dataclass
class FingerRay:
    tip: tuple[float, float]
    direction: tuple[float, float]
    pip: tuple[float, float]
    landmarks: np.ndarray | None = None


@dataclass
class PointingHit:
    target: ObjectTarget
    pixel: tuple[int, int]
    pixels_from_tip: float


def index_finger_ray(landmarks: np.ndarray, width: int, height: int) -> FingerRay | None:
    """Use MediaPipe landmarks 5/6/7/8; reject a clearly curled finger."""
    if landmarks.shape != (21, 2) or not np.all(np.isfinite(landmarks)):
        return None
    pixels = landmarks * np.array([width, height], dtype=float)
    mcp, pip, dip, tip = pixels[[5, 6, 7, 8]]
    proximal = pip - mcp
    distal = tip - pip
    a, b = np.linalg.norm(proximal), np.linalg.norm(distal)
    if a < 5 or b < 8:
        return None
    if float(np.dot(proximal, distal) / (a * b)) < 0.55:
        return None
    if np.linalg.norm(tip - mcp) < 1.5 * a:
        return None
    # DIP-to-tip has a very short pixel baseline. PIP-to-tip is more stable.
    direction = distal / b
    return FingerRay(tuple(map(float, tip)), tuple(map(float, direction)),
                     tuple(map(float, pip)), landmarks.copy())


def first_pointed_object(ray: FingerRay, objects: list[ObjectTarget],
                         width: int, height: int, min_ahead_px: float = 8.0,
                         step_px: float = 2.0) -> PointingHit | None:
    """Walk outward from the fingertip and return the first mask hit."""
    if not objects:
        return None
    max_distance = math.hypot(width, height)
    for distance in np.arange(min_ahead_px, max_distance, step_px):
        x = round(ray.tip[0] + distance * ray.direction[0])
        y = round(ray.tip[1] + distance * ray.direction[1])
        if not (0 <= x < width and 0 <= y < height):
            break
        hits = [obj for obj in objects if obj.mask.shape == (height, width) and obj.mask[y, x]]
        if hits:
            chosen = max(hits, key=lambda obj: obj.confidence)
            return PointingHit(chosen, (x, y), float(distance))
    return None


def single_visible_object(objects: list[ObjectTarget],
                          min_confidence: float = 0.50) -> ObjectTarget | None:
    """Fallback target when no finger hit exists and exactly one object is clear."""
    if len(objects) != 1:
        return None
    target = objects[0]
    if target.confidence < min_confidence:
        return None
    height, width = target.mask.shape
    if np.count_nonzero(target.mask) < max(100, round(height * width * 0.005)):
        return None
    return target


def tof_association(target: ObjectTarget, aim: tuple[float, float] | None,
                    cone_radius_px: float, calibrated: bool) -> tuple[str, float]:
    """Report candidate/covered status for a projected TOF optical footprint.

    Coverage checks only the image mask. It cannot exclude an occluder at a
    different depth, and the cone is an approximate projection.
    """
    if aim is None:
        return "offline", 0.0
    height, width = target.mask.shape
    u, v = aim
    if not (0 <= u < width and 0 <= v < height):
        return "outside", 0.0
    cx, cy = min(width - 1, round(u)), min(height - 1, round(v))
    if not target.mask[cy, cx]:
        return "outside", 0.0
    radius = max(1, round(cone_radius_px))
    x0, x1 = max(0, round(u) - radius), min(width, round(u) + radius + 1)
    y0, y1 = max(0, round(v) - radius), min(height, round(v) + radius + 1)
    yy, xx = np.ogrid[y0:y1, x0:x1]
    disk = (xx - u) ** 2 + (yy - v) ** 2 <= cone_radius_px ** 2
    total = int(disk.sum())
    coverage = float(np.count_nonzero(target.mask[y0:y1, x0:x1] & disk) / total) if total else 0.0
    entire_cone_visible = (u - cone_radius_px >= 0 and v - cone_radius_px >= 0
                           and u + cone_radius_px < width and v + cone_radius_px < height)
    if calibrated and entire_cone_visible and coverage >= 0.85:
        return "box_match", coverage
    return "candidate", coverage
