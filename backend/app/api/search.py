import re

from fastapi import APIRouter, Query

from .. import storage
from ..ai import index

router = APIRouter(prefix="/api/search", tags=["search"])

SNIPPET = 240  # characters


def snippet(text: str, query: str) -> str:
    """About SNIPPET characters of `text`, centred on the first word of the query that occurs in it."""
    text = " ".join(text.split())
    at = next((m.start() for w in re.findall(r"\w{3,}", query) if (m := re.search(re.escape(w), text, re.I))), 0)
    start = max(0, min(at - SNIPPET // 3, len(text) - SNIPPET))
    out = text[start:start + SNIPPET]
    return ("..." if start else "") + out + ("..." if start + SNIPPET < len(text) else "")


@router.get("")
def search(q: str = Query(min_length=1, max_length=200), folder: str | None = None, tag: str | None = None,
           limit: int = Query(20, ge=1, le=50)):
    """Documents whose text matches `q` by meaning or by a fragment of a word, best first, each with its best page and a
    snippet. A question of several words is first turned into search words in the document language
    and English, so "notice period" finds *Kündigungsfrist*. `folder` ("none" = unfiled) and `tag` narrow it like the Library views. The first search indexes what is
    not indexed yet, which takes a moment."""
    ids = [d["id"] for d in storage.list_docs(folder=folder, tag=tag)]
    embed = index.prepare(ids)
    hits = index.search(q, ids, embed, per_doc=1, limit=limit, extra=index.keywords(q) if len(q.split()) > 1 else "")
    return [{"doc_id": h.doc_id, "name": h.doc_name, "page": h.page, "snippet": snippet(h.text, q), "score": h.score}
            for h in hits]
