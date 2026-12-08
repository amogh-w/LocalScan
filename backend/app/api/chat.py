import json
from collections.abc import Iterator
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from .. import storage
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


@router.post("")
def ask(req: ChatRequest):
    """Answer the last question from the chosen documents. The reply streams as one JSON object per line:
    {"t": text} pieces, then {"done": true, "sources": [{doc_id, name, page}]} (set when only matching passages were sent), or {"error": message}."""
    if req.messages[-1].role != "user":
        raise HTTPException(400, "the last message must be the question")
    for doc_id in req.doc_ids:
        try:
            storage.load_doc(doc_id)
        except KeyError:
            raise HTTPException(404, "document not found")
    history = [t.model_dump() for t in req.messages]
    translator = get_translator()

    def events() -> Iterator[str]:
        try:
            for event in chat.stream_answer(translator, req.doc_ids, history):
                yield json.dumps(event) + "\n"
        except Exception as e:  # noqa: BLE001 - shown in the chat
            yield json.dumps({"error": f"Ollama did not answer: {e}"}) + "\n"

    return StreamingResponse(events(), media_type="application/x-ndjson", headers={"Cache-Control": "no-cache"})
