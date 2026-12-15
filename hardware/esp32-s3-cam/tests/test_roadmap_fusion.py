import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from finger_target import FingerRay, ObjectTarget
from roadmap_fusion import metric_depth_from_tof, rank_targets
from target_geometry import Mapping


class RoadmapFusionTests(unittest.TestCase):
    def setUp(self):
        self.mapping = Mapping(200, 100, 100, 100, 100, 50,
                               intrinsics_calibrated=True, calibrated=True)
        self.inverse = np.ones((100, 200), np.float32)
        self.mask = np.zeros((100, 200), bool)
        self.mask[10:90, 50:140] = True
        self.target = ObjectTarget("cup", 0.9, (50, 10, 90, 80), self.mask)
        self.ray = FingerRay((20.0, 50.0), (1.0, 0.0), (10.0, 50.0))

    def test_aligned_3d_target_requires_calibrated_tof_coverage(self):
        depth = metric_depth_from_tof(self.inverse, (90, 50), 200)
        ranked = rank_targets([self.target], self.ray, None, depth,
                              self.mapping, (90, 50), 200)
        self.assertEqual(len(ranked), 1)
        self.assertGreater(ranked[0].score, 0.72)
        self.assertTrue(ranked[0].confirmed)
        self.mapping.calibrated = False
        self.assertFalse(rank_targets([self.target], self.ray, None, depth,
                                      self.mapping, (90, 50), 200)[0].confirmed)

    def test_no_intrinsics_or_missing_hand_ray_cannot_confirm(self):
        depth = metric_depth_from_tof(self.inverse, (90, 50), 200)
        self.mapping.intrinsics_calibrated = False
        self.assertEqual(rank_targets([self.target], self.ray, None, depth,
                                      self.mapping, (90, 50), 200), [])
        self.mapping.intrinsics_calibrated = True
        self.assertEqual(rank_targets([self.target], None, None, depth,
                                      self.mapping, (90, 50), 200), [])

    def test_hand_mask_subtracted_before_3d_object_scoring(self):
        depth = metric_depth_from_tof(self.inverse, (90, 50), 200)
        self.assertEqual(rank_targets([self.target], self.ray, self.mask,
                                      depth, self.mapping, (90, 50), 200), [])


if __name__ == "__main__":
    unittest.main()
