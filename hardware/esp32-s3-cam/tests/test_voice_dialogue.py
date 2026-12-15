import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from speech_output import SpeechObservation
from voice_dialogue import TargetDialogue


class VoiceDialogueTests(unittest.TestCase):
    def test_query_followup_switch_and_stop(self):
        dialogue = TargetDialogue()
        self.assertEqual(dialogue.handle("杯子在哪里？").action, "search")
        self.assertEqual(dialogue.target, "cup")
        dialogue.remember(SpeechObservation("cup", 180, position="左侧"),
                          "识别到杯子，在相机画面左侧，距离约18厘米")
        self.assertIn("18厘米", dialogue.handle("它有多远？").phrase)
        self.assertIn("左侧", dialogue.handle("杯子在哪里？").phrase)
        self.assertIn("18厘米", dialogue.handle("再说一遍").phrase)
        self.assertEqual(dialogue.handle("瓶子在哪里？").action, "search")
        self.assertEqual(dialogue.target, "bottle")
        self.assertEqual(dialogue.handle("停止寻找").action, "stop")
        self.assertIsNone(dialogue.target)

    def test_unsupported_object_and_speaker_echo(self):
        dialogue = TargetDialogue()
        self.assertEqual(dialogue.handle("电梯按钮在哪里？").action, "clarify")
        self.assertEqual(dialogue.handle("好的，正在寻找杯子").action, "ignore")
        self.assertIsNone(dialogue.target)


if __name__ == "__main__":
    unittest.main()
