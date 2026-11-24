"""Local conversation history and explicitly requested long-term memories."""

from __future__ import annotations

from contextlib import closing, contextmanager
from datetime import datetime
from pathlib import Path
import re
import sqlite3


MEMORY_TRIGGERS = ("请你记住", "帮我记住", "请记住", "你要记得", "记住")


def explicit_memory(text: str) -> str | None:
    normalized = re.sub(r"\s+", "", text)
    for trigger in MEMORY_TRIGGERS:
        if normalized.startswith(trigger):
            content = normalized[len(trigger):].strip("，,。.!！?？：:；;、 ")
            return content[:200] if len(content) >= 2 else None
    return None


def features(text: str) -> set[str]:
    normalized = re.sub(r"\s+", "", text).lower()
    result = set(re.findall(r"[a-z0-9]+", normalized))
    for segment in re.findall(r"[\u4e00-\u9fff]+", normalized):
        result.update(segment[index:index + 2] for index in range(len(segment) - 1))
    return result


class MemoryStore:
    def __init__(self, path: Path) -> None:
        self.path = path
        with self._connect() as connection:
            connection.execute(
                "CREATE TABLE IF NOT EXISTS turns ("
                "id INTEGER PRIMARY KEY, user_text TEXT NOT NULL, "
                "assistant_text TEXT NOT NULL, created_at TEXT NOT NULL)"
            )
            connection.execute(
                "CREATE TABLE IF NOT EXISTS memories ("
                "id INTEGER PRIMARY KEY, content TEXT NOT NULL UNIQUE, "
                "created_at TEXT NOT NULL)"
            )

    @contextmanager
    def _connect(self):
        with closing(sqlite3.connect(self.path, timeout=10)) as connection:
            with connection:
                yield connection

    def remember(self, content: str) -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT OR IGNORE INTO memories (content, created_at) VALUES (?, ?)",
                (content, datetime.now().isoformat(timespec="seconds")),
            )

    def add_turn(self, user_text: str, assistant_text: str) -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO turns (user_text, assistant_text, created_at) "
                "VALUES (?, ?, ?)",
                (user_text, assistant_text, datetime.now().isoformat(timespec="seconds")),
            )

    def recent(self, limit: int = 6) -> list[dict[str, str]]:
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT user_text, assistant_text FROM turns ORDER BY id DESC LIMIT ?",
                (limit,),
            ).fetchall()
        messages: list[dict[str, str]] = []
        for user_text, assistant_text in reversed(rows):
            messages.extend([
                {"role": "user", "content": user_text},
                {"role": "assistant", "content": assistant_text},
            ])
        return messages

    def relevant(self, query: str, limit: int = 3) -> list[str]:
        query_features = features(query)
        recall_all = any(phrase in query for phrase in ("记得什么", "记住了什么", "我的记忆"))
        if not query_features and not recall_all:
            return []
        with self._connect() as connection:
            rows = connection.execute(
                "SELECT content FROM memories ORDER BY id DESC LIMIT 100"
            ).fetchall()
        if recall_all:
            return [content for (content,) in rows[:limit]]
        ranked = sorted(
            ((len(query_features & features(content)), content) for (content,) in rows),
            reverse=True,
        )
        return [content for score, content in ranked if score > 0][:limit]
