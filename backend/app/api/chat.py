import json
from collections.abc import Iterator
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .. import chats, storage
from ..ai import chat
from ..translate.registry import get_translator

router = APIRouter(prefix="/api/chat", tags=["chat"])

MAX_DOCS = 10
MAX_TURNS = 40


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)


class ChatRequest(BaseModel):
    doc_ids: list[str] = Field(min_length=1, max_length=MAX_DOCS)
    messages: list[Turn] = Field(min_length=1, max_length=MAX_TURNS)
    chat_id: str | None = None  # the saved chat this belongs to; none starts a new one


class ChatPatch(BaseModel):
    title: str | None = Field(None, min_length=1, max_length=200)
    doc_ids: list[str] | None = Field(None, max_length=MAX_DOCS)


def answer_events(translator, req: ChatRequest) -> Iterator[dict]:
    """The events of one answer, saved as it goes: the question first, the answer when it ends (or is stopped, with what was
    written so far). The first event names the chat, so the screen can keep using it."""
    history = [t.model_dump() for t in req.messages]
    chat_id = req.chat_id or chats.create(req.doc_ids, history[-1]["content"])
    chats.update(chat_id, doc_ids=req.doc_ids)
    chats.add_message(chat_id, "user", history[-1]["content"])
    yield {"chat": chat_id}
    text, sources = "", None
    try:
        for event in chat.stream_answer(translator, req.doc_ids, history):
            if "t" in event:
                text += event["t"]
            elif event.get("done"):
                sources = event.get("sources") or None
            yield event
    except Exception as e:  # noqa: BLE001 - shown in the chat
        yield {"error": f"Ollama did not answer: {e}"}
        return
    finally:  # also reached when the client stops reading
        if text.strip():
            chats.add_message(chat_id, "assistant", text, sources)


@router.post("")
def ask(req: ChatRequest):
    """Answer the last question from the chosen documents. The reply streams as one JSON object per line:
    {"chat": id} first, then {"t": text} pieces, then {"done": true, "sources": [{doc_id, name, page}]} (set when only
    matching passages were sent), or {"error": message}. The conversation is saved in a chat."""
    if req.messages[-1].role != "user":
        raise HTTPException(400, "the last message must be the question")
    for doc_id in req.doc_ids:
        try:
            storage.load_doc(doc_id)
        except KeyError:
            raise HTTPException(404, "document not found")
    if req.chat_id:
        _chat(req.chat_id)
    translator = get_translator()

    def lines() -> Iterator[str]:
        for event in answer_events(translator, req):
            yield json.dumps(event) + "\n"

    return StreamingResponse(lines(), media_type="application/x-ndjson", headers={"Cache-Control": "no-cache"})


def _chat(chat_id: str) -> dict:
    try:
        return chats.get(chat_id)
    except KeyError:
        raise HTTPException(404, "chat not found")


@router.get("/chats")
def list_chats():
    """The saved chats, latest first."""
    return chats.list_chats()


@router.get("/chats/{chat_id}")
def get_chat(chat_id: str):
    return _chat(chat_id)


@router.patch("/chats/{chat_id}")
def patch_chat(chat_id: str, body: ChatPatch):
    _chat(chat_id)
    chats.update(chat_id, title=body.title, doc_ids=body.doc_ids)
    return chats.get(chat_id)


@router.delete("/chats/{chat_id}")
def delete_chat(chat_id: str):
    _chat(chat_id)
    chats.delete(chat_id)
    return {"ok": True}
