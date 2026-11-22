import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from finger_target import ObjectTarget
from speech_output import FoundState, SpeechObservation, SpeechPolicy, phrase_for
from target_geometry import Mapping
from vision_depth_demo import Interaction, draw_overlay


class SpeechOutputTests(unittest.TestCase):
    def test_phrase_marks_unconfirmed_and_estimated_distance(self):
        self.assertEqual(phrase_for(SpeechObservation("杯子")), "识别到杯子，距离未确认")
        self.assertEqual(phrase_for(SpeechObservation("杯子", 180)), "识别到杯子，距离约18厘米")
        self.assertEqual(phrase_for(SpeechObservation("杯子", 180, True)),
                         "识别到杯子，估计距离约18厘米")
        self.assertEqual(phrase_for(SpeechObservation("keyboard")), "识别到键盘，距离未确认")

    def test_stability_and_rate_limit(self):
        policy = SpeechPolicy()
        cup = SpeechObservation("杯子", 180)
        self.assertIsNone(policy.observe(cup, 0))
        self.assertIsNotNone(policy.observe(cup, 1))
        self.assertIsNone(policy.observe(SpeechObservation("杯子", 190), 10))
        self.assertIsNone(policy.observe(SpeechObservation("杯子", 300), 10.5))
        self.assertIsNotNone(policy.observe(SpeechObservation("杯子", 300), 11))
        self.assertIsNone(policy.observe(None, 12))
        self.assertIsNone(policy.observe(None, 14))
        self.assertIsNone(policy.observe(cup, 20))
        self.assertIsNotNone(policy.observe(cup, 21))

    def test_overlay_only_speaks_confirmed_distance_after_calibration(self):
        frame = np.zeros((200, 200, 3), dtype=np.uint8)
        mask = np.zeros((200, 200), dtype=bool)
        mask[20:180, 20:180] = True
        cup = ObjectTarget("cup", 0.9, (20, 20, 160, 160), mask)
        mapping = Mapping.approximate(200, 200, 60, "right")
        observations = []
        draw_overlay(frame.copy(), [cup], None, None, 180, 0, mapping,
                     Interaction(), auto_target=cup, speech_observations=observations)
        self.assertEqual(observations[0].distance_mm, None)
        mapping.calibrated = True
        observations = []
        draw_overlay(frame.copy(), [cup], None, None, 180, 0, mapping,
                     Interaction(), auto_target=cup, speech_observations=observations)
        self.assertEqual(observations[0].distance_mm, 180)

    def test_found_confirmation_is_one_shot_and_ignores_short_dropout(self):
        found = FoundState()
        self.assertFalse(found.observe("cup"))
        self.assertTrue(found.observe("cup"))
        self.assertFalse(found.observe("cup"))
        self.assertFalse(found.observe(None))
        self.assertFalse(found.observe("cup"))
        self.assertFalse(found.observe(None))
        self.assertFalse(found.observe(None))
        self.assertFalse(found.observe(None))
        self.assertFalse(found.found)
        self.assertFalse(found.observe("cup"))
        self.assertTrue(found.observe("cup"))


if __name__ == "__main__":
    unittest.main()
