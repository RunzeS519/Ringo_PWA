"""Camera/TOF geometry and a small multi-distance extrinsic calibration.

Coordinates: camera x points image-right, y points image-down, z points
forward. The TOF range is approximated as forward z; the fit is valid for
small mounting angles and short camera-to-TOF offsets.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
import json
import math
from pathlib import Path

import numpy as np
import cv2


@dataclass
class Mapping:
    image_width: int
    image_height: int
    fx: float
    fy: float
    cx: float
    cy: float
    offset_x_mm: float = 13.0
    offset_y_mm: float = 0.0
    offset_z_mm: float = 0.0
    yaw_deg: float = 0.0
    pitch_deg: float = 0.0
    distortion: list[float] = field(default_factory=list)
    intrinsics_calibrated: bool = False
    calibrated: bool = False
    rms_px: float | None = None

    @classmethod
    def approximate(cls, width: int, height: int, hfov_deg: float = 60.0,
                    side: str = "right") -> "Mapping":
        if not 20.0 < hfov_deg < 150.0:
            raise ValueError("Horizontal field of view must be between 20 and 150 degrees")
        fx = width / (2.0 * math.tan(math.radians(hfov_deg) / 2.0))
        # Square pixels; fy should ultimately come from camera calibration.
        return cls(image_width=width, image_height=height,
                   fx=fx, fy=fx, cx=width / 2.0, cy=height / 2.0,
                   offset_x_mm=13.0 if side == "right" else -13.0)

    @classmethod
    def load(cls, path: Path) -> "Mapping":
        return cls(**json.loads(path.read_text(encoding="utf-8")))

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(asdict(self), ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8")

    def scaled(self, width: int, height: int) -> "Mapping":
        data = asdict(self)
        sx, sy = width / self.image_width, height / self.image_height
        data.update(fx=self.fx * sx, fy=self.fy * sy,
                    cx=self.cx * sx, cy=self.cy * sy,
                    image_width=width, image_height=height)
        return Mapping(**data)

    def project(self, range_mm: float) -> tuple[float, float]:
        if not math.isfinite(range_mm) or range_mm <= 0:
            raise ValueError("TOF range must be positive and finite")
        yaw, pitch = math.radians(self.yaw_deg), math.radians(self.pitch_deg)
        # TOF ray in camera coordinates. Positive yaw points image-right.
        x = self.offset_x_mm + range_mm * math.sin(yaw) * math.cos(pitch)
        y = self.offset_y_mm + range_mm * math.sin(pitch)
        z = self.offset_z_mm + range_mm * math.cos(yaw) * math.cos(pitch)
        if z <= 0:
            raise ValueError("Projected point is behind the camera")
        xn, yn = x / z, y / z
        if self.distortion:
            k1, k2, p1, p2, k3 = (self.distortion + [0.0] * 5)[:5]
            r2 = xn * xn + yn * yn
            radial = 1 + k1 * r2 + k2 * r2 * r2 + k3 * r2 * r2 * r2
            xn, yn = (xn * radial + 2 * p1 * xn * yn + p2 * (r2 + 2 * xn * xn),
                      yn * radial + p1 * (r2 + 2 * yn * yn) + 2 * p2 * xn * yn)
        return self.cx + self.fx * xn, self.cy + self.fy * yn

    def cone_radius_px(self, range_mm: float, half_angle_deg: float = 15.0) -> float:
        # Conservative approximation around the projected optical axis.
        depth = max(1.0, range_mm + self.offset_z_mm)
        footprint_mm = range_mm * math.tan(math.radians(half_angle_deg))
        return max(self.fx, self.fy) * footprint_mm / depth


def fit_mapping(initial: Mapping, samples: list[tuple[float, float, float]]) -> Mapping:
    """Fit x/y offset and small yaw/pitch from (range_mm, image_u, image_v).

    This assumes known camera intrinsics and a fixed z offset. A regression on
    inverse range separates mounting translation from angular misalignment.
    """
    if len(samples) < 3:
        raise ValueError("At least three samples at different distances are required")
    ranges = np.array([s[0] for s in samples], dtype=float)
    u = np.array([s[1] for s in samples], dtype=float)
    v = np.array([s[2] for s in samples], dtype=float)
    if not np.all(np.isfinite([ranges, u, v])) or np.min(ranges) <= 0:
        raise ValueError("Samples contain invalid range or pixel coordinates")
    if np.ptp(ranges) < 80.0:
        raise ValueError("Samples must span at least 80 mm of range")
    if np.unique(np.round(ranges / 10.0)).size < 3:
        raise ValueError("Use at least three distinct distances")
    depth = ranges + initial.offset_z_mm
    if np.min(depth) <= 0:
        raise ValueError("Camera-space depth must be positive")
    design = np.column_stack((np.ones_like(depth), 1.0 / depth))
    if initial.distortion:
        pixels = np.column_stack((u, v)).reshape(-1, 1, 2)
        camera_matrix = np.array([[initial.fx, 0.0, initial.cx],
                                  [0.0, initial.fy, initial.cy],
                                  [0.0, 0.0, 1.0]])
        normalized = cv2.undistortPoints(pixels, camera_matrix,
                                         np.array(initial.distortion)).reshape(-1, 2)
        ux, vy = normalized[:, 0], normalized[:, 1]
    else:
        ux = (u - initial.cx) / initial.fx
        vy = (v - initial.cy) / initial.fy
    x_coeff, *_ = np.linalg.lstsq(design, ux, rcond=None)
    y_coeff, *_ = np.linalg.lstsq(design, vy, rcond=None)
    yaw = math.degrees(math.atan(float(x_coeff[0])))
    pitch = math.degrees(math.atan(float(y_coeff[0])))
    if abs(yaw) > 20 or abs(pitch) > 20:
        raise ValueError("Fitted angle exceeds 20 degrees; check clicked points")
    result = Mapping(**asdict(initial))
    result.offset_x_mm = float(x_coeff[1])
    result.offset_y_mm = float(y_coeff[1])
    result.yaw_deg = yaw
    result.pitch_deg = pitch
    if abs(result.offset_x_mm) > 60 or abs(result.offset_y_mm) > 60:
        raise ValueError("Fitted optical offset exceeds 60 mm; check target alignment")
    result.calibrated = True
    predicted = np.array([result.project(distance) for distance in ranges])
    errors = predicted - np.column_stack((u, v))
    result.rms_px = float(np.sqrt(np.mean(np.sum(errors ** 2, axis=1))))
    return result


def point_inside_box(point: tuple[float, float], box: tuple[int, int, int, int],
                     margin: float = 0.0) -> bool:
    x, y, w, h = box
    u, v = point
    return x + margin <= u <= x + w - margin and y + margin <= v <= y + h - margin
