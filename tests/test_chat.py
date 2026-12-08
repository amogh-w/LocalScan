"""Chat with documents: the text sent to the model and the streamed reply."""
import json

import pytest
from fastapi import HTTPException

from app import jobs, storage
from app.ai import chat
from app.api import chat as chat_api
from test_translation_cache import FakeOcr, FakeTranslator, _add_page, data_dir, setup  # noqa: F401 - fixtures


class Talker:
    """A stand-in for the Ollama client: records the messages and streams a fixed reply."""
    def __init__(self):
        self.messages = None

    def chat_stream(self, messages):
        self.messages = messages
        yield from ["It is ", "due on 1 May."]


def test_context_holds_the_name_and_every_page(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    _add_page(doc_id, 120)
    jobs.process(doc_id)
    context, cut, names = chat.build_context([doc_id])
    assert "=== Document:" in context and "--- Page 1 of 2 ---" in context and "--- Page 2 of 2 ---" in context
    assert cut == [] and names == [storage.load_doc(doc_id)["name"]]


def test_a_page_not_read_yet_is_said_so(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    context, _, _ = chat.build_context([doc_id])
    assert "(not read yet)" in context


def test_long_documents_are_cut_to_the_budget_and_it_says_so(setup, monkeypatch):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    jobs.process(doc_id)
    monkeypatch.setattr(chat, "doc_pages", lambda d: ["q" * 500, "w" * 500])
    context, cut, _ = chat.build_context([doc_id], budget=300)
    assert len(cut) == 2 and cut[0].endswith("p. 1") and cut[1].endswith("p. 2")
    assert context.count("q") <= 300 and "w" not in context


def test_each_document_gets_a_share_of_the_budget(setup, monkeypatch):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    monkeypatch.setattr(chat, "doc_pages", lambda d: ["z" * 400])
    context, cut, _ = chat.build_context([doc_id, doc_id], budget=500)
    assert len(cut) == 2 and context.count("z") == 500  # 250 from each of the two


def test_a_short_document_leaves_its_share_to_a_long_one(setup, monkeypatch):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    texts = iter([["s" * 100], ["l" * 1000]])
    monkeypatch.setattr(chat, "doc_pages", lambda d: next(texts))
    context, cut, _ = chat.build_context([doc_id, doc_id], budget=500)
    assert context.count("s") == 100 and context.count("l") == 400 and len(cut) == 1


def test_the_reply_streams_as_json_lines(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    talker = Talker()
    events = list(chat.stream_answer(talker, [doc_id], [{"role": "user", "content": "When is it due?"}]))
    assert [e.get("t") for e in events[:2]] == ["It is ", "due on 1 May."] and events[-1] == {"done": True, "cut": []}
    assert talker.messages[0]["role"] == "system" and talker.messages[-1]["content"] == "When is it due?"


def test_unknown_document_is_a_404(setup):
    req = chat_api.ChatRequest(doc_ids=["nope"], messages=[chat_api.Turn(role="user", content="hi")])
    with pytest.raises(HTTPException) as e:
        chat_api.ask(req)
    assert e.value.status_code == 404


def test_the_last_message_must_be_the_question(setup):
    doc_id, _, _ = setup
    req = chat_api.ChatRequest(doc_ids=[doc_id], messages=[chat_api.Turn(role="assistant", content="hi")])
    with pytest.raises(HTTPException) as e:
        chat_api.ask(req)
    assert e.value.status_code == 400
