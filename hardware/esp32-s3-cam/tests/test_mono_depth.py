import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from mono_depth import estimate_target_depth


class MonoDepthTests(unittest.TestCase):
    def setUp(self):
        self.depth = np.full((100, 100), 4.0, dtype=np.float32)
        self.target = np.zeros((100, 100), dtype=bool)
        self.target[40:80, 60:90] = True
        self.depth[self.target] = 2.0  # Smaller inverse depth means farther.

    def test_single_tof_anchor_is_labelled_estimate(self):
        reading = estimate_target_depth(self.depth, self.target, (25, 25),
                                        200, "outside", True)
        self.assertEqual(reading.mode, "mono_estimate")
        self.assertEqual(reading.millimetres, 400)
        self.assertEqual(reading.relation, "farther")

    def test_direct_tof_preferred_to_monocular_and_candidate_remains_candidate(self):
        direct = estimate_target_depth(self.depth, self.target, (25, 25),
                                       200, "box_match", True)
        self.assertEqual((direct.mode, direct.millimetres), ("measured", 200))
        candidate = estimate_target_depth(self.depth, self.target, (25, 25),
                                          200, "candidate", True)
        self.assertEqual((candidate.mode, candidate.millimetres), ("candidate", 200))

    def test_no_tof_or_calibration_keeps_relative_only(self):
        for mm, calibrated in ((None, True), (200, False)):
            reading = estimate_target_depth(self.depth, self.target, (25, 25),
                                            mm, "outside", calibrated)
            self.assertEqual(reading.mode, "relative")
            self.assertIsNone(reading.millimetres)

    def test_unstable_anchor_rejected(self):
        self.depth[18:33, 18:33] = np.indices((15, 15)).sum(axis=0) % 2 + 1.0
        reading = estimate_target_depth(self.depth, self.target, (25, 25),
                                        200, "outside", True)
        self.assertEqual(reading.mode, "relative")


if __name__ == "__main__":
    unittest.main()
