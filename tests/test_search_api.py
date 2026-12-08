"""GET /api/search: documents with their best page and a snippet."""
from app import library
from app.ai import index
from app.api import search as search_api
from test_index import doc_with, with_text
from test_translation_cache import data_dir  # noqa: F401 - fixture


def test_snippet_is_centred_on_the_matched_word():
    text = "Anfang " * 100 + "Die Rückforderung der Gebühren ist fällig. " + "Ende " * 100
    out = search_api.snippet(text, ["forderung"])
    assert "Rückforderung" in out and out.startswith("...") and out.endswith("...") and len(out) <= 250


def test_short_text_is_returned_whole():
    assert search_api.snippet("Miete  bezahlt", ["Miete"]) == "Miete bezahlt"


def test_search_finds_the_document_page_and_snippet(data_dir, monkeypatch):
    a, b = doc_with("Brief A", 2), doc_with("Brief B", 1)
    with_text(monkeypatch, {"Brief A": [("Hello", ""), ("Die Rückforderung der Gebühren.", "")],
                            "Brief B": [("Öffnungszeiten", "")]})
    monkeypatch.setattr(index, "default_embedder", lambda: (None, ""))  # Ollama not running: full-text only
    monkeypatch.setattr(index, "keywords", lambda q: "")
    found = search_api.search(q="forderung", folder=None, tag=None, limit=20)
    assert [(f["name"], f["page"]) for f in found] == [("Brief A", 2)] and "Rückforderung" in found[0]["snippet"]


def test_search_can_be_limited_to_a_folder(data_dir, monkeypatch):
    a, b = doc_with("Brief A", 1), doc_with("Brief B", 1)
    with_text(monkeypatch, {"Brief A": [("Miete", "")], "Brief B": [("Miete", "")]})
    monkeypatch.setattr(index, "default_embedder", lambda: (None, ""))
    monkeypatch.setattr(index, "keywords", lambda q: "")
    folder = library.create_folder("Wohnung")["id"]
    library.set_folder([b], folder)
    found = search_api.search(q="Miete", folder=folder, tag=None, limit=20)
    assert [f["name"] for f in found] == ["Brief B"]


def test_a_result_says_why_it_matched_and_what_to_highlight(data_dir, monkeypatch):
    a = doc_with("Brief A", 1)
    with_text(monkeypatch, {"Brief A": [("Die Rückforderung der Gebühren.", "")]})
    monkeypatch.setattr(index, "default_embedder", lambda: (None, ""))
    monkeypatch.setattr(index, "keywords", lambda q: "Gebühren")
    found = search_api.search(q="Rückforderung Frist", folder=None, tag=None, limit=20)
    assert found[0]["match"] == "word" and set(found[0]["terms"]) == {"Rückforderung", "Frist", "Gebühren"}
