"""Saved chats (migration 005): create, list, read, rename, delete, and add messages."""
import json
import time
from typing import Any

from . import storage
from .db import connection as db

TITLE_MAX = 60


def _title(question: str) -> str:
    one_line = " ".join(question.split())
    return one_line if len(one_line) <= TITLE_MAX else one_line[:TITLE_MAX - 3].rstrip() + "..."


def create(doc_ids: list[str], first_question: str) -> str:
    chat_id, now = storage.new_id(), time.time()
    db.conn().execute("INSERT INTO chats (id, title, doc_ids, created, updated) VALUES (?, ?, ?, ?, ?)",
                      (chat_id, _title(first_question) or "New chat", json.dumps(doc_ids), now, now))
    return chat_id


def list_chats() -> list[dict[str, Any]]:
    rows = db.conn().execute(
        """SELECT c.id, c.title, c.doc_ids, c.updated, (SELECT COUNT(*) FROM chat_messages m WHERE m.chat_id = c.id) AS messages
           FROM chats c ORDER BY c.updated DESC""").fetchall()
    return [{"id": r["id"], "title": r["title"], "doc_ids": json.loads(r["doc_ids"]), "updated": r["updated"],
             "messages": r["messages"]} for r in rows]


def get(chat_id: str) -> dict[str, Any]:
    c = db.conn()
    row = c.execute("SELECT * FROM chats WHERE id = ?", (chat_id,)).fetchone()
    if not row:
        raise KeyError(chat_id)
    msgs = c.execute("SELECT role, content, sources FROM chat_messages WHERE chat_id = ? ORDER BY id", (chat_id,)).fetchall()
    return {"id": row["id"], "title": row["title"], "doc_ids": json.loads(row["doc_ids"]), "updated": row["updated"],
            "messages": [{"role": m["role"], "content": m["content"], "sources": json.loads(m["sources"]) if m["sources"] else None}
                         for m in msgs]}


def add_message(chat_id: str, role: str, content: str, sources: list[dict] | None = None) -> None:
    now = time.time()
    with db.transaction() as c:
        c.execute("INSERT INTO chat_messages (chat_id, role, content, sources, created) VALUES (?, ?, ?, ?, ?)",
                  (chat_id, role, content, json.dumps(sources) if sources else None, now))
        c.execute("UPDATE chats SET updated = ? WHERE id = ?", (now, chat_id))


def update(chat_id: str, title: str | None = None, doc_ids: list[str] | None = None) -> None:
    with db.transaction() as c:
        if not c.execute("SELECT 1 FROM chats WHERE id = ?", (chat_id,)).fetchone():
            raise KeyError(chat_id)
        if title is not None:
            c.execute("UPDATE chats SET title = ? WHERE id = ?", (_title(title) or "New chat", chat_id))
        if doc_ids is not None:
            c.execute("UPDATE chats SET doc_ids = ? WHERE id = ?", (json.dumps(doc_ids), chat_id))


def delete(chat_id: str) -> None:
    db.conn().execute("DELETE FROM chats WHERE id = ?", (chat_id,))
