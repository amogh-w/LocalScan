import re

from fastapi import APIRouter, Query

from .. import storage
from ..ai import index

router = APIRouter(prefix="/api/search", tags=["search"])

SNIPPET = 240  # characters


def snippet(text: str, terms: list[str]) -> str:
    """About SNIPPET characters of `text`, centred on the first place any of the `terms` occurs in it."""
    text = " ".join(text.split())
    found = [m.start() for t in terms if (m := re.search(re.escape(t), text, re.I))]
    at = min(found) if found else 0
    start = max(0, min(at - SNIPPET // 3, len(text) - SNIPPET))
    out = text[start:start + SNIPPET]
    return ("..." if start else "") + out + ("..." if start + SNIPPET < len(text) else "")


@router.get("")
def search(q: str = Query(min_length=1, max_length=200), folder: str | None = None, tag: str | None = None,
           limit: int = Query(20, ge=1, le=50)):
    """Documents that match `q`, best first, each with its best page, a snippet and why it matched: `match` is "word"
    (the page contains a search word, also as a fragment of a longer word) or "meaning" (similar, no shared word), and
    `terms` are the words to highlight. Weak matches by meaning and matches on garbled pages are left out. A question of
    several words is first turned into search words in the document language and English, so "notice period" finds
    *Kündigungsfrist*. `folder` ("none" = unfiled) and `tag` narrow it like the Library views. The first search indexes
    what is not indexed yet, which takes a moment."""
    ids = [d["id"] for d in storage.list_docs(folder=folder, tag=tag)]
    embed = index.prepare(ids)
    extra = index.keywords(q) if len(q.split()) > 1 else ""
    hits = index.search(q, ids, embed, per_doc=1, limit=limit, extra=extra, strict=True)
    terms = index.search_terms(f"{q} {extra}")
    return [{"doc_id": h.doc_id, "name": h.doc_name, "page": h.page, "snippet": snippet(h.text, terms),
             "match": "word" if h.word else "meaning", "terms": terms, "score": h.score} for h in hits]
