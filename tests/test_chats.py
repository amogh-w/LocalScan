"""Saved chats: storage, and what the chat endpoint saves."""
import pytest
from fastapi import HTTPException

from app import chats
from app.api import chat as chat_api
from test_chat import Talker
from test_translation_cache import _add_page, data_dir, setup  # noqa: F401 - fixtures


def request(doc_id, question="When is it due?", chat_id=None):
    return chat_api.ChatRequest(doc_ids=[doc_id], messages=[chat_api.Turn(role="user", content=question)], chat_id=chat_id)


def test_a_chat_keeps_its_messages_in_order(data_dir):
    chat_id = chats.create(["d1"], "What is the notice period?")
    chats.add_message(chat_id, "user", "What is the notice period?")
    chats.add_message(chat_id, "assistant", "Three months.", [{"doc_id": "d1", "name": "Contract", "page": 3}])
    got = chats.get(chat_id)
    assert got["title"] == "What is the notice period?" and got["doc_ids"] == ["d1"]
    assert [m["role"] for m in got["messages"]] == ["user", "assistant"]
    assert got["messages"][0]["sources"] is None and got["messages"][1]["sources"][0]["page"] == 3


def test_the_title_is_the_first_question_cut_to_one_line(data_dir):
    chat_id = chats.create([], "line one\nline two " + "x" * 100)
    title = chats.get(chat_id)["title"]
    assert "\n" not in title and len(title) <= chats.TITLE_MAX and title.endswith("...")


def test_the_latest_chat_is_listed_first_and_deleting_removes_the_messages(data_dir):
    a, b = chats.create(["d1"], "first"), chats.create(["d2"], "second")
    chats.add_message(a, "user", "again")  # a was used last
    assert [c["id"] for c in chats.list_chats()] == [a, b] and chats.list_chats()[0]["messages"] == 1
    chats.delete(a)
    assert [c["id"] for c in chats.list_chats()] == [b]
    with pytest.raises(KeyError):
        chats.get(a)


def test_rename_and_change_the_documents(data_dir):
    chat_id = chats.create(["d1"], "first")
    chats.update(chat_id, title="Rent", doc_ids=["d1", "d2"])
    got = chats.get(chat_id)
    assert got["title"] == "Rent" and got["doc_ids"] == ["d1", "d2"]
    with pytest.raises(KeyError):
        chats.update("nope", title="x")


def test_an_answer_creates_a_chat_and_saves_both_sides(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    events = list(chat_api.answer_events(Talker(), request(doc_id)))
    chat_id = events[0]["chat"]
    saved = chats.get(chat_id)
    assert [(m["role"], m["content"]) for m in saved["messages"]] == [("user", "When is it due?"), ("assistant", "It is due on 1 May.")]
    assert saved["doc_ids"] == [doc_id]


def test_a_follow_up_goes_into_the_same_chat(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    chat_id = list(chat_api.answer_events(Talker(), request(doc_id)))[0]["chat"]
    again = list(chat_api.answer_events(Talker(), request(doc_id, "and the amount?", chat_id)))
    assert again[0] == {"chat": chat_id} and len(chats.get(chat_id)["messages"]) == 4
    assert len(chats.list_chats()) == 1


def test_a_stopped_answer_keeps_what_was_written(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    stream = chat_api.answer_events(Talker(), request(doc_id))
    chat_id = next(stream)["chat"]
    next(stream)  # the first piece of the answer
    stream.close()  # the client stopped reading
    assert chats.get(chat_id)["messages"][-1] == {"role": "assistant", "content": "It is ", "sources": None}


def test_a_failed_answer_saves_only_the_question(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)

    class Down:
        def chat_stream(self, messages):
            raise ConnectionError("ollama is not running")
            yield

    events = list(chat_api.answer_events(Down(), request(doc_id)))
    assert "error" in events[-1]
    assert [m["role"] for m in chats.get(events[0]["chat"])["messages"]] == ["user"]


def test_an_unknown_chat_is_a_404(setup):
    doc_id, _, _ = setup
    with pytest.raises(HTTPException) as e:
        chat_api.ask(request(doc_id, chat_id="nope"))
    assert e.value.status_code == 404
    with pytest.raises(HTTPException):
        chat_api.get_chat("nope")
