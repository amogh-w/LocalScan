"""The search index: chunks per page, embeddings, trigram full-text, per-document quota, fallbacks."""
import hashlib

import numpy as np

from app import jobs, storage
from app.ai import index
from test_translation_cache import FakeOcr, FakeTranslator, _add_page, data_dir, setup  # noqa: F401 - fixtures


class FakeEmbed:
    """Words hashed into 64 dimensions: texts sharing words are close. Counts the texts it was given."""
    def __init__(self):
        self.seen: list[str] = []

    def __call__(self, texts):
        self.seen += texts
        out = []
        for t in texts:
            v = np.zeros(64)
            for w in t.lower().split():
                v[int(hashlib.md5(w.encode()).hexdigest(), 16) % 64] += 1
            out.append(v.tolist())
        return out


def with_text(monkeypatch, texts: dict[str, list[tuple[str | None, str]]]):
    """Make the text of each document (by name) what the test says."""
    monkeypatch.setattr(index, "page_texts", lambda doc: texts[doc["name"]])


def doc_with(name: str, pages: int) -> str:
    doc_id = storage.create_doc(name)["id"]
    for _ in range(pages):
        _add_page(doc_id, 100)
    return doc_id


def chunk_count(doc_id: str) -> int:
    from app.db import connection as db
    return db.conn().execute(
        "SELECT COUNT(*) FROM chunks k JOIN pages p ON p.id = k.page_id WHERE p.doc_id = ?", (doc_id,)).fetchone()[0]


def test_paragraphs_are_packed_into_chunks():
    text = "\n\n".join(f"Paragraph {i} " + "x" * 300 for i in range(5))
    chunks = index.chunk_text(text, size=800)
    assert len(chunks) == 3 and all(len(c) <= 800 for c in chunks)
    assert "\n\n".join(chunks).count("Paragraph") == 5


def test_a_long_paragraph_is_cut_at_sentence_ends():
    chunks = index.chunk_text("Satz eins ist hier. " * 100, size=300)
    assert len(chunks) > 5 and all(len(c) <= 300 for c in chunks) and all(c.endswith(".") for c in chunks)


def test_empty_text_has_no_chunks():
    assert index.chunk_text("") == [] and index.chunk_text("\n\n  \n") == []


def test_pages_are_indexed_once_and_again_only_when_the_text_changes(setup, monkeypatch):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    _add_page(doc_id, 120)
    jobs.process(doc_id)
    embed = FakeEmbed()
    assert index.index_doc(doc_id, embed) == 2
    sent = len(embed.seen)
    assert index.index_doc(doc_id, embed) == 0 and len(embed.seen) == sent  # nothing changed: nothing embedded

    first = storage.load_doc(doc_id)["pages"][0]["id"]
    jobs.clear_translations(doc_id, [first])  # the translation of page 1 is gone, so its text changed
    assert index.index_doc(doc_id, embed) == 1


def test_both_the_translation_and_the_text_as_read_are_indexed(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    jobs.process(doc_id)
    index.index_doc(doc_id, FakeEmbed())
    from app.db import connection as db
    rows = db.conn().execute("SELECT lang, text FROM chunks").fetchall()
    assert {(r["lang"], r["text"]) for r in rows} == {("en", "EN Erste Seite"), ("src", "Erste Seite")}


def test_a_page_not_read_yet_is_skipped(setup):
    doc_id, _, _ = setup
    _add_page(doc_id, 100)
    assert index.index_doc(doc_id, FakeEmbed()) == 0 and chunk_count(doc_id) == 0


def test_a_german_compound_is_found_by_a_fragment(data_dir, monkeypatch):
    a, b = doc_with("Brief A", 1), doc_with("Brief B", 1)
    with_text(monkeypatch, {"Brief A": [("The reclaim of fees.", "Die Rückforderung der Gebühren.")],
                            "Brief B": [("Opening hours.", "Öffnungszeiten am Montag.")]})
    index.index_doc(a), index.index_doc(b)  # no embedder: full-text only
    hits = index.search("forderung")
    assert [h.doc_name for h in hits] == ["Brief A"] and "Rückforderung" in hits[0].text


def test_meaning_finds_chunks_without_a_shared_fragment(data_dir, monkeypatch):
    a = doc_with("Brief A", 1)
    with_text(monkeypatch, {"Brief A": [("rent due monthly", "")]})
    embed = FakeEmbed()
    index.index_doc(a, embed)
    assert index.search("rent due", [a], embed)[0].text == "rent due monthly"


def test_each_document_is_limited_so_a_long_one_cannot_crowd_out_the_rest(data_dir, monkeypatch):
    long, short = doc_with("Long", 1), doc_with("Short", 1)
    para = "\n\n".join(f"Vertrag Kündigung Absatz {i} " + "y" * 700 for i in range(10))
    with_text(monkeypatch, {"Long": [(para, "")], "Short": [("Kündigung per Post.", "")]})
    index.index_doc(long), index.index_doc(short)
    hits = index.search("Kündigung", [long, short], per_doc=2)
    assert sorted(h.doc_name for h in hits) == ["Long", "Long", "Short"]


def test_search_stays_inside_the_scope(data_dir, monkeypatch):
    a, b = doc_with("Brief A", 1), doc_with("Brief B", 1)
    with_text(monkeypatch, {"Brief A": [("Miete bezahlt", "")], "Brief B": [("Miete offen", "")]})
    index.index_doc(a), index.index_doc(b)
    assert {h.doc_name for h in index.search("Miete", [a])} == {"Brief A"}
    assert index.search("Miete", []) == []


def test_a_failing_embedder_still_leaves_a_searchable_index(data_dir, monkeypatch):
    a = doc_with("Brief A", 1)
    with_text(monkeypatch, {"Brief A": [("Mietvertrag", "")]})

    def down(texts):
        raise ConnectionError("ollama is not running")

    index.index_doc(a, down)
    assert chunk_count(a) == 1
    assert index.search("Mietvertrag", [a], down)[0].doc_name == "Brief A"  # query embedding fails too: full-text alone


def test_deleting_or_trashing_a_document_removes_it_from_search(data_dir, monkeypatch):
    a, b = doc_with("Brief A", 1), doc_with("Brief B", 1)
    with_text(monkeypatch, {"Brief A": [("Miete", "")], "Brief B": [("Miete", "")]})
    index.index_doc(a), index.index_doc(b)
    storage.trash_doc([a])
    assert {h.doc_name for h in index.search("Miete")} == {"Brief B"}  # trashed: hidden, chunks kept for a restore
    storage.delete_doc(b)
    assert index.search("Miete") == [] and chunk_count(b) == 0  # deleted: the chunks went with it


def test_the_page_number_follows_the_page_when_pages_are_reordered(data_dir, monkeypatch):
    a = doc_with("Brief A", 2)
    with_text(monkeypatch, {"Brief A": [("alpha", ""), ("beta", "")]})
    index.index_doc(a)
    assert index.search("beta", [a])[0].page == 2
    with storage.editing(a) as d:
        d["pages"].reverse()
    assert index.search("beta", [a])[0].page == 1


def test_pages_indexed_without_an_embedder_get_vectors_once_one_is_available(data_dir, monkeypatch):
    a = doc_with("Brief A", 1)
    with_text(monkeypatch, {"Brief A": [("Miete", "")]})
    index.index_doc(a, None, "bge-m3")
    embed = FakeEmbed()
    assert index.index_doc(a, embed, "bge-m3") == 1 and embed.seen  # same text and model, but no vector yet
    assert index.index_doc(a, embed, "bge-m3") == 0


def test_filler_words_are_left_out_of_the_full_text_query():
    assert index._fts_query("What is the notice period?") == '"notice" OR "period"'
    assert index._fts_query("Wann ist die Kündigungsfrist") == '"Kündigungsfrist"'


def test_extra_search_words_let_an_english_question_find_german_text(data_dir, monkeypatch):
    a = doc_with("Vertrag", 1)
    with_text(monkeypatch, {"Vertrag": [("(5) Die Kündigungsfrist beträgt drei Monate.", "")]})
    index.index_doc(a)
    assert index.search("notice period", [a]) == []  # no shared word
    hits = index.search("notice period", [a], extra="Kündigungsfrist Kündigung notice")
    assert hits and "Kündigungsfrist" in hits[0].text


def test_keywords_come_from_the_chat_model_without_repeats_and_fail_quietly(monkeypatch):
    class Model:
        def chat_text(self, system, user, num_predict=0, model=""):
            assert "German" in system and user == "notice period?" and 0 < num_predict <= 200  # a runaway reply is cut short
            return "Kündigungsfrist, Kündigung; Kündigungsfrist {english}: notice period the 2024 Kündigung"

    monkeypatch.setattr(index, "get_translator", lambda: Model())
    monkeypatch.setattr(index, "scan_names", lambda: "German")
    assert index.keywords("notice period?") == "Kündigungsfrist Kündigung english notice period"

    class Runaway:
        def chat_text(self, *a, **k):
            return " ".join(f"Wort{chr(97 + i % 26)}{chr(97 + i // 26)}x" for i in range(100))

    monkeypatch.setattr(index, "get_translator", lambda: Runaway())
    assert len(index.keywords("x?").split()) == 16  # cut to the first 16 words

    class Down:
        def chat_text(self, *a, **k):
            raise ConnectionError("ollama is not running")

    monkeypatch.setattr(index, "get_translator", lambda: Down())
    assert index.keywords("notice period?") == ""
