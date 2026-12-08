"""Chat with chosen documents: their text goes into the prompt, the model answers from it only.

Simple on purpose (no embeddings yet): the scope is a few documents, so their whole text is sent. Beyond `TEXT_BUDGET`
characters each document gets a fair share, and the reply says that part of the text was left out.
"""
from collections.abc import Iterator

from .. import jobs, storage

TEXT_BUDGET = 48000  # characters of document text per question (about 12-16k tokens, inside the 24k context)

SYSTEM = (
    "You answer questions about the user's scanned documents. The documents are given below, page by page, in English "
    "where they were translated and in their own language otherwise. Answer only from them. If the answer is not in "
    "the documents, say so plainly; do not guess. Be short and concrete: quote amounts, dates and names exactly as "
    "written. When a fact comes from a document, name it and the page, like (Employment Contract, p. 3). When several "
    "documents are given, say which one each fact comes from. Answer in the language the user writes in."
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


def build_context(doc_ids: list[str], budget: int = TEXT_BUDGET) -> tuple[str, list[str], list[str]]:
    """(the documents as text, the pages that did not fit as "Name, p. N", the names of the documents)."""
    docs = [storage.load_doc(i) for i in doc_ids]
    texts = [doc_pages(d) for d in docs]
    sizes = [sum(len(t) for t in pages) for pages in texts]
    share = budget // max(len(docs), 1)
    # A short document keeps all of its text; its unused share goes to the longer ones.
    spare = sum(max(share - s, 0) for s in sizes)
    longer = sum(s > share for s in sizes) or 1
    cap = share + spare // longer
    cut: list[str] = []
    parts = []
    for d, pages, size in zip(docs, texts, sizes):
        body = []
        left = cap
        for n, t in enumerate(pages, 1):
            if size <= cap:
                chunk = t
            elif left <= 0:
                cut += [f"{d['name']}, p. {m}" for m in range(n, len(pages) + 1)]
                break
            else:
                chunk = t[:left]
                if len(chunk) < len(t):
                    chunk += " [...]"
                    cut.append(f"{d['name']}, p. {n}")
            left -= len(t)
            body.append(f"--- Page {n} of {len(pages)} ---\n{chunk}")
        parts.append(f"=== Document: {d['name']} ===\n" + "\n\n".join(body))
    return "\n\n".join(parts), cut, [d["name"] for d in docs]


def messages_for(doc_ids: list[str], history: list[dict]) -> tuple[list[dict], list[str]]:
    context, cut, _ = build_context(doc_ids)
    system = f"{SYSTEM}\n\n{context}"
    return [{"role": "system", "content": system}, *history], cut


def stream_answer(translator, doc_ids: list[str], history: list[dict]) -> Iterator[dict]:
    """Events for the client: {"t": text} while the model writes, then {"done": true, "cut": [pages left out]}."""
    messages, cut = messages_for(doc_ids, history)
    for token in translator.chat_stream(messages):
        yield {"t": token}
    yield {"done": True, "cut": cut}
