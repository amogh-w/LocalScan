"""Chat with chosen documents: the model answers from their text only.

When the chosen documents fit in `TEXT_BUDGET` characters their whole text goes into the prompt (complete answers, nothing
to miss). When they do not, only the passages that match the question are sent (`ai/index.py`: meaning plus word
fragments, a few per document), each marked with its document and page, and the answer's sources are returned so the
screen can link to those pages.
"""
from collections.abc import Iterator

from .. import jobs, storage
from . import index

TEXT_BUDGET = 48000  # characters of document text sent whole (about 12-16k tokens, inside the 24k context)
EXCERPTS = 14  # passages of about 800 characters when the text does not fit
SHORT_QUESTION = 6  # words; a follow-up this short ("and the salary?") is searched together with the question before it

SYSTEM = (
    "You answer questions about the user's scanned documents. The documents are given below, page by page, in English "
    "where they were translated and in their own language otherwise. Answer only from them. If the answer is not in "
    "the documents, say so plainly; do not guess. Be short and concrete: quote amounts, dates and names exactly as "
    "written. When a fact comes from a document, name it and the page, like (Employment Contract, p. 3). When several "
    "documents are given, say which one each fact comes from. Answer in the language the user writes in."
)
EXCERPT_NOTE = (
    "\n\nThese are only the passages of the documents that match the question, not the whole text. If they do not "
    "contain the answer, say that you could not find it in the passages shown."
)


def doc_pages(doc: dict) -> list[str]:
    """The text of each page: the translation where it exists, the OCR text where it was only read, else a note."""
    out = []
    for p in doc["pages"]:
        try:
            out.append(jobs.page_text(p).strip() or "(no text)")
        except LookupError:
            out.append("(not read yet)")
    return out


def whole_text(docs: list[dict], texts: list[list[str]]) -> str:
    parts = []
    for d, pages in zip(docs, texts):
        body = [f"--- Page {n} of {len(pages)} ---\n{t}" for n, t in enumerate(pages, 1)]
        parts.append(f"=== Document: {d['name']} ===\n" + "\n\n".join(body))
    return "\n\n".join(parts)


def search_question(history: list[dict]) -> str:
    """The question to search for: the last one, with the one before it when it is a short follow-up."""
    asked = [t["content"] for t in history if t["role"] == "user"]
    if len(asked) > 1 and len(asked[-1].split()) < SHORT_QUESTION:
        return f"{asked[-2]} {asked[-1]}"
    return asked[-1]


def excerpts(doc_ids: list[str], question: str, embed) -> tuple[str, list[dict]]:
    """The passages that match the question, in reading order, and their sources (document, page)."""
    per_doc = max(4, EXCERPTS // len(doc_ids))
    hits = index.search(question, doc_ids, embed, per_doc=per_doc, limit=EXCERPTS, extra=index.keywords(question))
    order = {d: i for i, d in enumerate(doc_ids)}
    hits.sort(key=lambda h: (order[h.doc_id], h.page, h.chunk_id))
    if not hits:
        return "(no passage matches the question)", []
    text = "\n\n".join(f"[{h.doc_name}, p. {h.page}]\n{h.text}" for h in hits)
    sources, seen = [], set()
    for h in hits:
        if (h.doc_id, h.page) not in seen:
            seen.add((h.doc_id, h.page))
            sources.append({"doc_id": h.doc_id, "name": h.doc_name, "page": h.page})
    return text, sources


def messages_for(doc_ids: list[str], history: list[dict]) -> tuple[list[dict], list[dict]]:
    """The model's messages (the documents in the system prompt, then the conversation) and the sources of the answer
    (empty when the whole text was sent: the model names pages itself)."""
    docs = [storage.load_doc(i) for i in doc_ids]
    texts = [doc_pages(d) for d in docs]
    if sum(len(t) for pages in texts for t in pages) <= TEXT_BUDGET:
        system, sources = f"{SYSTEM}\n\n{whole_text(docs, texts)}", []
    else:
        embed = index.prepare(doc_ids)
        context, sources = excerpts(doc_ids, search_question(history), embed)
        system = f"{SYSTEM}{EXCERPT_NOTE}\n\n{context}"
    return [{"role": "system", "content": system}, *history], sources


def stream_answer(translator, doc_ids: list[str], history: list[dict]) -> Iterator[dict]:
    """Events for the client: {"t": text} while the model writes, then {"done": true, "sources": [...]}."""
    messages, sources = messages_for(doc_ids, history)
    for token in translator.chat_stream(messages):
        yield {"t": token}
    yield {"done": True, "sources": sources}
