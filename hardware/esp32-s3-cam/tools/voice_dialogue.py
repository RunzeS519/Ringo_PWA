"""Small, explicit dialogue state for voice target queries."""

from __future__ import annotations

from dataclasses import dataclass
import re

from speech_output import SpeechObservation, phrase_for


ALIASES = {
    "杯子": "cup", "水杯": "cup", "杯": "cup",
    "瓶子": "bottle", "水瓶": "bottle", "键盘": "keyboard",
    "手机": "cell phone", "椅子": "chair", "桌子": "dining table",
    "电脑": "laptop", "笔记本电脑": "laptop", "书": "book",
    "鼠标": "mouse", "遥控器": "remote", "水槽": "sink",
}


@dataclass(frozen=True)
class DialogueReply:
    action: str
    phrase: str


class TargetDialogue:
    def __init__(self) -> None:
        self.target: str | None = None
        self.last_observation: SpeechObservation | None = None
        self.last_phrase: str | None = None

    def remember(self, observation: SpeechObservation, phrase: str) -> None:
        self.last_observation = observation
        self.last_phrase = phrase

    def handle(self, utterance: str) -> DialogueReply:
        words = re.sub(r"[\s，。！？,.!?]", "", utterance).lower()
        if not words:
            return DialogueReply("ignore", "")
        if words.startswith(("好的正在寻找", "正在继续寻找", "识别到", "尚未找到目标",
                             "还没有找到目标", "请说要找的物体", "我可以帮你找")):
            return DialogueReply("ignore", "")
        if any(phrase in words for phrase in ("停止寻找", "不用找了", "停止检测", "暂停检测")):
            self.target = None
            self.last_observation = None
            return DialogueReply("stop", "好的，已停止寻找")
        if any(phrase in words for phrase in ("再说一遍", "重复一下", "你刚才说什么")):
            return DialogueReply("repeat", self.last_phrase or "请先告诉我要找什么")
        matched = next(((alias, label) for alias, label in
                        sorted(ALIASES.items(), key=lambda item: -len(item[0]))
                        if alias in words), None)
        asks_location = any(token in words for token in ("哪里", "在哪", "找", "看见", "有没有"))
        asks_distance = any(token in words for token in ("多远", "距离", "多少米", "多少厘米"))
        if matched and (asks_location or asks_distance):
            alias, label = matched
            if label == self.target and self.last_observation:
                return DialogueReply("answer", phrase_for(self.last_observation))
            if label != self.target:
                self.last_observation = None
                self.last_phrase = None
            self.target = label
            return DialogueReply("search", f"好的，正在寻找{alias}")
        if asks_distance and self.target:
            if self.last_observation and self.last_observation.label == self.target:
                return DialogueReply("answer", phrase_for(self.last_observation))
            return DialogueReply("answer", "还没有找到目标，距离未确认")
        if asks_location and self.target:
            return DialogueReply("search", "正在继续寻找")
        if asks_location or asks_distance:
            return DialogueReply("clarify", "请说要找的物体，例如杯子在哪里")
        return DialogueReply("clarify", "我可以帮你找杯子、瓶子、手机等物体，请问要找什么")
