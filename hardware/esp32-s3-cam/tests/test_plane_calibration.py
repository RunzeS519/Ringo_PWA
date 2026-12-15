import math
import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from plane_calibration import PlaneSample, fit_tof_to_planes
from target_geometry import Mapping


class PlaneCalibrationTests(unittest.TestCase):
    def test_robust_fit_recovers_invisible_beam_with_outliers(self):
        rng = np.random.default_rng(4)
        origin = np.array([13.0, -4.0, 7.0])
        yaw, pitch = math.radians(3), math.radians(-2)
        direction = np.array([math.sin(yaw) * math.cos(pitch), math.sin(pitch),
                              math.cos(yaw) * math.cos(pitch)])
        samples = []
        for i in range(50):
            normal = np.array([rng.uniform(-0.55, 0.55), rng.uniform(-0.45, 0.45), 1.0])
            normal /= np.linalg.norm(normal)
            distance = float(rng.uniform(110, 460))
            offset = -float(normal @ (origin + distance * direction))
            offset += float(rng.normal(0, 0.8))
            if i in (7, 18, 33):
                offset += 22.0
            samples.append(PlaneSample(distance, tuple(normal), offset))
        initial = Mapping.approximate(800, 600)
        initial.intrinsics_calibrated = True
        fitted = fit_tof_to_planes(initial, samples)
        self.assertLess(abs(fitted.mapping.offset_x_mm - origin[0]), 3.0)
        self.assertLess(abs(fitted.mapping.offset_y_mm - origin[1]), 3.0)
        self.assertLess(abs(fitted.mapping.offset_z_mm - origin[2]), 3.0)
        self.assertLess(abs(fitted.mapping.yaw_deg - 3), 1.0)
        self.assertLess(abs(fitted.mapping.pitch_deg + 2), 1.0)
        self.assertLess(fitted.validation_rmse_mm, 10.0)
        self.assertFalse(fitted.mapping.calibrated)

    def test_rejects_uninformative_parallel_boards(self):
        initial = Mapping.approximate(800, 600)
        initial.intrinsics_calibrated = True
        samples = [PlaneSample(float(100 + i * 12), (0.0, 0.0, 1.0), -float(100 + i * 12))
                   for i in range(20)]
        with self.assertRaises(ValueError):
            fit_tof_to_planes(initial, samples)


if __name__ == "__main__":
    unittest.main()
