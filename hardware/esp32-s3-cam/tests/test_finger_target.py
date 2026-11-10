import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from finger_target import ObjectTarget, first_pointed_object, index_finger_ray, tof_association


class FingerTargetTests(unittest.TestCase):
    def test_straight_finger_hits_first_mask_not_nearest_box_centre(self):
        points = np.zeros((21, 2), dtype=float)
        points[5] = (0.15, 0.50)
        points[6] = (0.25, 0.50)
        points[7] = (0.35, 0.50)
        points[8] = (0.45, 0.50)
        ray = index_finger_ray(points, 200, 100)
        self.assertIsNotNone(ray)
        near = np.zeros((100, 200), dtype=bool)
        far = np.zeros_like(near)
        near[40:60, 110:130] = True
        far[40:60, 150:180] = True
        objects = [ObjectTarget("far", 0.95, (150, 40, 30, 20), far),
                   ObjectTarget("near", 0.70, (110, 40, 20, 20), near)]
        hit = first_pointed_object(ray, objects, 200, 100)
        self.assertIsNotNone(hit)
        self.assertEqual(hit.target.label, "near")

    def test_curled_finger_rejected(self):
        points = np.zeros((21, 2), dtype=float)
        points[5] = (0.20, 0.50)
        points[6] = (0.40, 0.50)
        points[7] = (0.35, 0.50)
        points[8] = (0.25, 0.50)
        self.assertIsNone(index_finger_ray(points, 200, 100))

    def test_tof_match_requires_calibration_and_cone_coverage(self):
        mask = np.zeros((100, 100), dtype=bool)
        mask[20:80, 20:80] = True
        target = ObjectTarget("cup", 0.9, (20, 20, 60, 60), mask)
        self.assertEqual(tof_association(target, (50, 50), 20, False)[0], "candidate")
        self.assertEqual(tof_association(target, (50, 50), 20, True)[0], "box_match")
        self.assertEqual(tof_association(target, (25, 50), 20, True)[0], "candidate")
        self.assertEqual(tof_association(target, (5, 50), 20, True)[0], "outside")


if __name__ == "__main__":
    unittest.main()
