import asyncio
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))

from guidance_link import GuidanceSender, direction_for
from conversation_memory import MemoryStore, explicit_memory
from voice_server import (GuidancePolicy, SearchState, make_messages, parse_reply,
                          request_reply, start_guidance_http)


class VoiceServerTests(unittest.TestCase):
    def test_open_dialogue_keeps_recent_turns_without_old_persona(self):
        history = [
            {"role": "user", "content": f"问题 {index}"}
            if index % 2 == 0 else
            {"role": "assistant", "content": f"回答 {index}"}
            for index in range(16)
        ]
        messages = make_messages(history, "你可以帮我吗")
        self.assertEqual(len(messages), 14)
        self.assertEqual(messages[1], history[4])
        self.assertEqual(messages[-1], {"role": "user", "content": "你可以帮我吗"})
        self.assertIn("不能声称已找到", messages[0]["content"])
        self.assertNotIn("团团", messages[0]["content"])

    def test_api_request_uses_runtime_key_and_dialogue_messages(self):
        response = io.BytesIO(json.dumps({"choices": [{"message": {
            "content": json.dumps({
                "reply": "你好", "search_action": "none", "target": None
            })
        }}]}).encode())
        with patch("voice_server.urllib.request.urlopen", return_value=response) as open_url:
            reply = request_reply(
                make_messages([], "你是谁"), "test-key", "https://example.test/api/v1", "demo"
            )
        request = open_url.call_args.args[0]
        self.assertEqual(reply.text, "你好")
        self.assertEqual(reply.search_action, "none")
        self.assertEqual(request.get_header("Authorization"), "Bearer test-key")
        self.assertEqual(
            json.loads(request.data)["messages"][-1]["content"], "你是谁"
        )

    def test_ai_action_is_validated_before_controlling_search(self):
        start = parse_reply('{"reply":"开始找杯子","search_action":"start","target":"cup"}')
        self.assertEqual(start.target, "cup")
        self.assertEqual(start.text, "好的，开始寻找杯子。")
        self.assertEqual(
            parse_reply('{"reply":"好","search_action":"start","target":"手机"}').target,
            "cell phone",
        )
        self.assertEqual(
            parse_reply('{"reply":"停止","search_action":"stop","target":null}').search_action,
            "stop",
        )
        unsupported = parse_reply(
            '{"reply":"找到了按钮","search_action":"start","target":"elevator button"}'
        )
        self.assertEqual(unsupported.search_action, "stop")
        self.assertIn("不能可靠识别", unsupported.text)
        with self.assertRaises(RuntimeError):
            parse_reply("开始找杯子")

    def test_explicit_memory_persists_across_store_instances(self):
        self.assertEqual(explicit_memory("请记住 我喜欢安静"), "我喜欢安静")
        self.assertIsNone(explicit_memory("我喜欢安静"))
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "memory.db"
            store = MemoryStore(path)
            store.remember("我喜欢安静")
            store.remember("我喜欢安静")
            store.add_turn("你好", "你好")
            restored = MemoryStore(path)
            self.assertEqual(restored.relevant("你记得我喜欢安静吗"), ["我喜欢安静"])
            self.assertEqual(restored.relevant("你记住了什么"), ["我喜欢安静"])
            self.assertEqual(restored.recent()[-1]["content"], "你好")
            self.assertEqual(len(restored.recent()), 2)
            context = make_messages(restored.recent(), "你记得我吗", ["我喜欢安静"])
            self.assertIn("仅作数据参考", context[0]["content"])

    def test_guidance_is_short_rate_limited_and_alignment_is_once(self):
        policy = GuidancePolicy()
        self.assertEqual(policy.update("left", 0), "往左一些")
        self.assertIsNone(policy.update("left", 1))
        self.assertEqual(policy.update("left", 3), "往左一些")
        self.assertIsNone(policy.update("right", 3.5))
        self.assertEqual(policy.update("right", 4.6), "往右一些")
        self.assertEqual(policy.update("aligned", 5), "已对齐")
        self.assertIsNone(policy.update("aligned", 10))
        policy.update("off", 11)
        self.assertEqual(policy.update("left", 12), "往左一些")

    def test_direction_requires_two_frames_and_auto_target_stays_silent(self):
        sender = GuidanceSender("http://127.0.0.1:2701/guidance")
        sender.submit("MOVE RIGHT")
        self.assertEqual(sender._direction, "off")
        sender.submit("MOVE RIGHT")
        self.assertEqual(sender._direction, "right")
        sender.submit("NO TARGET")
        self.assertEqual(sender._direction, "off")
        self.assertEqual(direction_for("MOVE UP-LEFT"), "up")
        self.assertEqual(direction_for("NO TARGET"), "off")


class GuidanceHttpTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_local_direction_updates_are_accepted(self):
        queue: asyncio.Queue[str] = asyncio.Queue(maxsize=1)
        state = SearchState()
        state.set_target("cup")
        self.assertFalse(state.vision_available())
        server = start_guidance_http(queue, asyncio.get_running_loop(), 0, state)
        try:
            host, port = server.server_address
            self.assertEqual(host, "127.0.0.1")
            url = f"http://{host}:{port}/guidance"
            search = await asyncio.to_thread(
                requests.get, f"http://{host}:{port}/search", timeout=2
            )
            self.assertEqual(search.json(), {"target": "cup", "revision": 1})
            accepted = await asyncio.to_thread(
                requests.post, url, json={"direction": "left"}, timeout=2
            )
            self.assertEqual(accepted.status_code, 204)
            self.assertEqual(await asyncio.wait_for(queue.get(), 1), "left")
            self.assertTrue(state.vision_available())
            rejected = await asyncio.to_thread(
                requests.post, url, json={"direction": "shake"}, timeout=2
            )
            self.assertEqual(rejected.status_code, 400)
            self.assertTrue(queue.empty())
        finally:
            await asyncio.to_thread(server.shutdown)
            server.server_close()


if __name__ == "__main__":
    unittest.main()
