"""Confidence-gated pointing and camera/ToF association for the Ringo demo.

The single ToF sample anchors an otherwise relative monocular depth map. This
is a provisional 3-D reconstruction, not independently measured metric depth.
Only a calibrated ToF footprint fully covered by a target may confirm range.
"""
from __future__ import annotations

from dataclasses import dataclass
import math

import cv2
import numpy as np

from finger_target import FingerRay, ObjectTarget, tof_association
from target_geometry import Mapping


@dataclass(frozen=True)
class ScoredTarget:
    target: ObjectTarget
    score: float
    angular: float
    ray_proximity: float
    fingertip_proximity: float
    fingertip_distance_mm: float | None
    tof_association: str
    tof_coverage: float
    confirmed: bool


def hand_mask_from_landmarks(landmarks: np.ndarray | None, shape: tuple[int, int]) -> np.ndarray:
    """Conservative landmark hull fallback when MobileSAM is unavailable."""
    height, width = shape
    mask = np.zeros((height, width), np.uint8)
    if landmarks is None or landmarks.shape != (21, 2):
        return mask.astype(bool)
    pts = np.rint(landmarks * [width, height]).astype(np.int32)
    if not np.all(np.isfinite(landmarks)):
        return mask.astype(bool)
    cv2.fillConvexPoly(mask, cv2.convexHull(pts), 1)
    return (cv2.dilate(mask, np.ones((9, 9), np.uint8)) > 0)


def metric_depth_from_tof(inverse_depth: np.ndarray | None,
                          aim: tuple[float, float] | None,
                          tof_mm: int | None) -> np.ndarray | None:
    if inverse_depth is None or aim is None or tof_mm is None:
        return None
    height, width = inverse_depth.shape
    x, y = map(round, aim)
    if not (8 <= x < width - 8 and 8 <= y < height - 8):
        return None
    patch = inverse_depth[y-7:y+8, x-7:x+8]
    valid = patch[np.isfinite(patch) & (patch > 0.02)]
    if valid.size < 100:
        return None
    anchor = float(np.median(valid))
    if np.median(np.abs(valid-anchor))/anchor > 0.15:
        return None
    result = np.full_like(inverse_depth, np.nan, dtype=np.float32)
    good = np.isfinite(inverse_depth) & (inverse_depth > 0.02)
    result[good] = tof_mm * anchor / inverse_depth[good]
    result[(result < 40) | (result > 4000)] = np.nan
    return result


def _point(mapping: Mapping, u: float, v: float, z: float) -> np.ndarray:
    return np.array([(u-mapping.cx)*z/mapping.fx,
                     (v-mapping.cy)*z/mapping.fy, z], dtype=float)


def rank_targets(objects: list[ObjectTarget], ray: FingerRay | None,
                 hand_mask: np.ndarray | None, metric_depth: np.ndarray | None,
                 mapping: Mapping, aim: tuple[float, float] | None,
                 tof_mm: int | None, threshold: float = 0.72) -> list[ScoredTarget]:
    """Rank segmented objects by 3-D ray geometry; require evidence to confirm.

    If the finger is not visible or its depth cannot be reconstructed, return
    no pointing selection. Object-only voice search remains a separate mode.
    """
    if ray is None or metric_depth is None or not mapping.intrinsics_calibrated:
        return []
    height, width = metric_depth.shape
    if hand_mask is None:
        hand_mask = np.zeros((height, width), bool)
    if hand_mask.shape != (height, width):
        return []
    def at(pixel):
        x, y = map(round, pixel)
        if not (3 <= x < width-3 and 3 <= y < height-3):
            return None
        patch = metric_depth[y-3:y+4, x-3:x+4]
        valid = patch[np.isfinite(patch)]
        return float(np.median(valid)) if valid.size >= 15 else None
    tip_z, pip_z = at(ray.tip), at(ray.pip)
    if tip_z is None or pip_z is None:
        return []
    tip = _point(mapping, *ray.tip, tip_z)
    pip = _point(mapping, *ray.pip, pip_z)
    direction = tip-pip
    length = np.linalg.norm(direction)
    if length < 5:
        return []
    direction /= length
    ranked = []
    for obj in objects:
        if obj.mask.shape != (height, width):
            continue
        visible = obj.mask & ~hand_mask & np.isfinite(metric_depth)
        yy, xx = np.where(visible)
        if len(xx) < 30:
            continue
        stride = max(1, len(xx)//1500)
        xx, yy = xx[::stride], yy[::stride]
        z = metric_depth[yy, xx]
        cloud = np.column_stack(((xx-mapping.cx)*z/mapping.fx,
                                 (yy-mapping.cy)*z/mapping.fy, z))
        displacement = cloud-tip
        along = displacement @ direction
        ahead = along > 0
        if not np.any(ahead):
            continue
        cloud, displacement, along = cloud[ahead], displacement[ahead], along[ahead]
        perpendicular = np.linalg.norm(displacement-along[:, None]*direction, axis=1)
        index = int(np.argmin(perpendicular))
        ray_mm = float(perpendicular[index])
        tip_mm = float(np.linalg.norm(displacement[index]))
        angle = math.degrees(math.atan2(ray_mm, max(float(along[index]), 1.0)))
        angular = math.exp(-0.5*(angle/12.0)**2)
        ray_score = math.exp(-0.5*(ray_mm/80.0)**2)
        fingertip = math.exp(-tip_mm/700.0)
        score = 0.45*angular + 0.40*ray_score + 0.15*fingertip
        association, coverage = tof_association(
            obj, aim, mapping.cone_radius_px(tof_mm) if tof_mm else 0,
            mapping.calibrated) if aim is not None else ("offline", 0.0)
        confirmed = bool(score >= threshold and association == "box_match"
                         and tof_mm is not None)
        ranked.append(ScoredTarget(obj, score, angular, ray_score, fingertip,
                                   tip_mm, association, coverage, confirmed))
    return sorted(ranked, key=lambda item: item.score, reverse=True)
