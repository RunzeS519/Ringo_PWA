"""Robust camera–single-ray TOF calibration from checkerboard planes.

Each synchronized image/range pair supplies a plane in camera coordinates.
The invisible TOF ray must meet that plane at the measured range. This
avoids asking a user to click an unseen infrared spot in the RGB image.
"""

from __future__ import annotations

from dataclasses import dataclass
import math

import numpy as np
from scipy.optimize import least_squares

from target_geometry import Mapping


@dataclass(frozen=True)
class PlaneSample:
    range_mm: float
    normal: tuple[float, float, float]
    plane_offset_mm: float  # normal · X + offset = 0


@dataclass(frozen=True)
class PlaneFit:
    mapping: Mapping
    train_rmse_mm: float
    validation_rmse_mm: float
    validation_p95_mm: float
    sample_count: int


def _residuals(parameters: np.ndarray, samples: list[PlaneSample]) -> np.ndarray:
    offset = parameters[:3]
    yaw, pitch = parameters[3:]
    direction = np.array([math.sin(yaw) * math.cos(pitch), math.sin(pitch),
                          math.cos(yaw) * math.cos(pitch)])
    normals = np.asarray([sample.normal for sample in samples], dtype=float)
    ranges = np.asarray([sample.range_mm for sample in samples], dtype=float)
    plane_offsets = np.asarray([sample.plane_offset_mm for sample in samples], dtype=float)
    return np.einsum("ij,ij->i", normals, offset + ranges[:, None] * direction) + plane_offsets


def fit_tof_to_planes(initial: Mapping, samples: list[PlaneSample]) -> PlaneFit:
    """Fit 3-D origin + two beam angles; validate on held-out board poses."""
    if not initial.intrinsics_calibrated:
        raise ValueError("Camera intrinsics must be calibrated first")
    if len(samples) < 20:
        raise ValueError("Use at least 20 synchronized board poses")
    ranges = np.asarray([s.range_mm for s in samples], dtype=float)
    normals = np.asarray([s.normal for s in samples], dtype=float)
    offsets = np.asarray([s.plane_offset_mm for s in samples], dtype=float)
    if (not np.all(np.isfinite(ranges)) or not np.all(np.isfinite(normals)) or
            not np.all(np.isfinite(offsets)) or np.any(ranges <= 0) or
            np.ptp(ranges) < 80):
        raise ValueError("Invalid samples or insufficient range variation")
    if np.max(np.abs(np.linalg.norm(normals, axis=1) - 1)) > 0.02:
        raise ValueError("Plane normals must be unit vectors")
    if np.linalg.matrix_rank(np.column_stack((normals, ranges[:, None] * normals[:, :2]))) < 5:
        raise ValueError("Board orientations do not constrain all five parameters")

    train = [s for i, s in enumerate(samples) if i % 5]
    validation = [s for i, s in enumerate(samples) if not i % 5]
    start = np.array([initial.offset_x_mm, initial.offset_y_mm, initial.offset_z_mm,
                      math.radians(initial.yaw_deg), math.radians(initial.pitch_deg)])
    angle = math.radians(20)
    bounds = ([-60, -60, -60, -angle, -angle], [60, 60, 60, angle, angle])
    result = least_squares(_residuals, np.clip(start, np.array(bounds[0]) + 1e-6,
                                           np.array(bounds[1]) - 1e-6),
                           args=(train,), bounds=bounds, loss="soft_l1", f_scale=2.0,
                           x_scale=[20, 20, 20, 0.1, 0.1], max_nfev=3000)
    if not result.success:
        raise ValueError(f"Plane fit did not converge: {result.message}")
    singular = np.linalg.svd(result.jac * np.array([20, 20, 20, 0.1, 0.1]),
                             compute_uv=False)
    if singular[-1] / singular[0] < 1e-3:
        raise ValueError("Board poses are poorly conditioned; add more tilts")
    train_error = _residuals(result.x, train)
    validation_error = np.abs(_residuals(result.x, validation))
    mapping = Mapping(**vars(initial))
    mapping.offset_x_mm, mapping.offset_y_mm, mapping.offset_z_mm = map(float, result.x[:3])
    mapping.yaw_deg, mapping.pitch_deg = map(lambda a: math.degrees(float(a)), result.x[3:])
    mapping.calibrated = False  # Caller decides whether held-out error is acceptable.
    mapping.rms_px = None  # Plane residuals are millimetres, not pixel reprojection error.
    return PlaneFit(mapping, float(np.sqrt(np.mean(train_error ** 2))),
                    float(np.sqrt(np.mean(validation_error ** 2))),
                    float(np.percentile(validation_error, 95)), len(samples))
