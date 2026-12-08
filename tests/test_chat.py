"""Chat with documents: the text sent to the model, retrieval when it does not fit, and the streamed reply."""
import pytest
from fastapi import HTTPException

from app import jobs, storage
from app.ai import chat, index
from app.api import chat as chat_api
from test_translation_cache import FakeOcr, FakeTranslator, _add_page, data_dir, setup  # noqa: F401 - fixtures


class Talker:
    """A stand-in for the Ollama client: records the messages and streams a fixed reply."""
    def __init__(self):
        self.messages = None

    def chat_stream(self, messages):
        self.messages = messages
        yield from ["It is ", "due on 1 May."]


ASK = [{"role": "user", "content": "When is it due?"}]


def system_of(doc_ids, history=ASK):
    messages, sources = chat.messages_for(doc_ids, history)
    return messages[0]["content"], sources, messages


def test_the_whole_text_is_sent_when_it_fits(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    _add_page(doc_id, 120)
    jobs.process(doc_id)
    system, sources, messages = system_of([doc_id])
    assert "=== Document:" in system and "--- Page 1 of 2 ---" in system and "--- Page 2 of 2 ---" in system
    assert "EN Erste Seite" in system and sources == [] and messages[-1] == ASK[0]


def test_a_page_not_read_yet_is_said_so(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    assert "(not read yet)" in system_of([doc_id])[0]


def test_text_that_does_not_fit_is_answered_from_excerpts_with_sources(setup, monkeypatch):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    jobs.process(doc_id)
    monkeypatch.setattr(chat, "TEXT_BUDGET", 5)
    seen = {}

    def search(question, doc_ids, embed, per_doc, limit, extra):
        seen.update(question=question, doc_ids=doc_ids, extra=extra)
        name = storage.load_doc(doc_id)["name"]
        return [index.Hit(2, doc_id, name, 3, "en", "second passage", 0.2), index.Hit(1, doc_id, name, 1, "en", "first passage", 0.3)]

    monkeypatch.setattr(index, "prepare", lambda ids: None)
    monkeypatch.setattr(index, "search", search)
    monkeypatch.setattr(index, "keywords", lambda q: "Frist")
    system, sources, _ = system_of([doc_id])
    assert system.index("first passage") < system.index("second passage")  # reading order
    assert "only the passages" in system and "=== Document:" not in system
    assert [s["page"] for s in sources] == [1, 3] and sources[0]["doc_id"] == doc_id
    assert seen == {"question": "When is it due?", "doc_ids": [doc_id], "extra": "Frist"}


def test_nothing_found_is_said_so(setup, monkeypatch):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    monkeypatch.setattr(chat, "TEXT_BUDGET", 5)
    monkeypatch.setattr(index, "prepare", lambda ids: None)
    monkeypatch.setattr(index, "search", lambda *a, **k: [])
    monkeypatch.setattr(index, "keywords", lambda q: "")
    system, sources, _ = system_of([doc_id])
    assert "no passage matches" in system and sources == []


def test_a_short_follow_up_is_searched_with_the_question_before_it():
    history = [{"role": "user", "content": "What is the notice period for the employer?"},
               {"role": "assistant", "content": "Three months."}, {"role": "user", "content": "and for me?"}]
    assert chat.search_question(history) == "What is the notice period for the employer? and for me?"
    history[-1]["content"] = "What is the notice period if I am ill for a long time?"
    assert chat.search_question(history) == "What is the notice period if I am ill for a long time?"
    assert chat.search_question(ASK) == "When is it due?"


def test_the_reply_streams_as_json_lines(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    talker = Talker()
    events = list(chat.stream_answer(talker, [doc_id], ASK))
    assert [e.get("t") for e in events[:2]] == ["It is ", "due on 1 May."] and events[-1] == {"done": True, "sources": []}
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
