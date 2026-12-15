import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from target_geometry import Mapping, fit_mapping, point_inside_box


class GeometryTests(unittest.TestCase):
    def test_parallel_right_sensor_moves_toward_image_centre_with_range(self):
        mapping = Mapping.approximate(800, 600, side="right")
        near_x, near_y = mapping.project(100)
        far_x, far_y = mapping.project(400)
        self.assertGreater(near_x, far_x)
        self.assertGreater(far_x, mapping.cx)
        self.assertEqual(near_y, mapping.cy)
        self.assertEqual(far_y, mapping.cy)

    def test_multidistance_fit_recovers_offset_and_angle(self):
        truth = Mapping.approximate(800, 600)
        truth.offset_x_mm = -13.0
        truth.offset_y_mm = 4.0
        truth.yaw_deg = 2.0
        truth.pitch_deg = -1.0
        distances = (100.0, 150.0, 220.0, 310.0, 400.0)
        samples = [(d, *truth.project(d)) for d in distances]
        estimated = fit_mapping(Mapping.approximate(800, 600), samples)
        self.assertTrue(estimated.calibrated)
        self.assertLess(abs(estimated.offset_x_mm - truth.offset_x_mm), 0.2)
        self.assertLess(abs(estimated.offset_y_mm - truth.offset_y_mm), 0.1)
        self.assertLess(abs(estimated.yaw_deg - truth.yaw_deg), 0.1)
        self.assertLess(abs(estimated.pitch_deg - truth.pitch_deg), 0.1)
        self.assertLess(estimated.rms_px, 0.5)

    def test_fit_rejects_single_distance_and_cone_boundary(self):
        mapping = Mapping.approximate(800, 600)
        with self.assertRaises(ValueError):
            fit_mapping(mapping, [(100, 400, 300), (105, 400, 300), (110, 400, 300)])
        with self.assertRaises(ValueError):
            fit_mapping(mapping, [(100, 400, 300), (100, 400, 300), (250, 400, 300)])
        self.assertTrue(point_inside_box((50, 50), (0, 0, 100, 100), margin=20))
        self.assertFalse(point_inside_box((15, 50), (0, 0, 100, 100), margin=20))

    def test_distorted_projection_is_recovered_by_fit(self):
        truth = Mapping.approximate(800, 600)
        truth.distortion = [0.18, -0.09, 0.003, -0.002, 0.01]
        truth.offset_x_mm = 13.0
        truth.yaw_deg = -2.0
        samples = [(d, *truth.project(d)) for d in (90.0, 140.0, 220.0, 320.0, 450.0)]
        estimated = fit_mapping(Mapping(**vars(truth)), samples)
        self.assertLess(abs(estimated.offset_x_mm - truth.offset_x_mm), 0.2)
        self.assertLess(abs(estimated.yaw_deg - truth.yaw_deg), 0.1)


if __name__ == "__main__":
    unittest.main()
