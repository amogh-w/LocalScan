"""A search index over the documents' text, for chat and search: chunks of about 800 characters per page, each with an
embedding (meaning) and an entry in a trigram full-text table (exact fragments, German compounds).

`embed` is any function from a list of texts to a list of vectors (`OllamaTranslator.embed`); tests pass a fake. When it is
missing or Ollama is down, pages are still indexed for full-text and search falls back to that alone.
"""
import hashlib
import logging
import re
from collections.abc import Callable
from dataclasses import dataclass

import numpy as np

from .. import jobs, storage
from ..db import connection as db
from ..languages import scan_names
from ..translate.registry import get_translator

log = logging.getLogger(__name__)

Embed = Callable[[list[str]], list[list[float]]]

CHUNK = 800  # characters per chunk
RRF_K = 60  # reciprocal rank fusion constant
# Cutoffs for strict search (the Library box), measured on real documents with bge-m3: related chunks score 0.5 to 0.7
# against a median of 0.3 to 0.5, and a page where a quarter or more of the lines were unsure is already "hard to read"; the
# garbled ones here were at 0.64 to 0.8, every other page at 0.08 or less.
SIM_FLOOR = 0.45  # a meaning-only match below this cosine is noise, whatever the others score
SIM_MARGIN = 0.06  # ... and it must be this close to the best one
GARBLED = 0.5  # share of unsure lines from which a page's text is not worth matching by meaning


def _split_long(paragraph: str, size: int) -> list[str]:
    """A paragraph longer than `size`, cut at a sentence end, line end or space."""
    out = []
    while len(paragraph) > size:
        cut = max(paragraph.rfind(". ", 0, size), paragraph.rfind("\n", 0, size), paragraph.rfind(" ", 0, size))
        cut = cut + 1 if cut >= size // 2 else size
        out.append(paragraph[:cut].strip())
        paragraph = paragraph[cut:].strip()
    return out + [paragraph] if paragraph else out


def chunk_text(text: str, size: int = CHUNK) -> list[str]:
    """Paragraphs packed into chunks of at most about `size` characters (a longer paragraph is cut)."""
    chunks, current = [], ""
    for para in (p.strip() for p in re.split(r"\n\s*\n", text)):
        for piece in _split_long(para, size) if para else []:
            if current and len(current) + len(piece) + 2 > size:
                chunks.append(current)
                current = piece
            else:
                current = f"{current}\n\n{piece}" if current else piece
    return chunks + [current] if current else chunks


def page_texts(doc: dict) -> list[tuple[str | None, str]]:
    """Per page: (the translation or None when the page was not read, the text as read)."""
    source = jobs.page_texts(doc["pages"])
    out = []
    for p, src in zip(doc["pages"], source):
        try:
            out.append((jobs.page_text(p).strip(), src.strip()))
        except LookupError:
            out.append((None, src.strip()))
    return out


def _unit(vectors: list[list[float]]) -> np.ndarray:
    m = np.asarray(vectors, dtype=np.float32).reshape(len(vectors), -1)
    return m / np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-9)


def index_doc(doc_id: str, embed: Embed | None = None, model: str = "") -> int:
    """Bring the document's chunks up to date: only pages whose text changed are chunked and embedded again. Returns
    the number of pages indexed."""
    doc = storage.load_doc(doc_id)
    todo = []  # (page id, hash, unsure share, [(lang, chunk)])
    existing = {r["page_id"]: (r["hash"], r["unsure"]) for r in db.conn().execute(
        f"SELECT page_id, hash, unsure FROM indexed_pages WHERE page_id IN ({','.join('?' * len(doc['pages']))})",
        [p["id"] for p in doc["pages"]])} if doc["pages"] else {}
    # Pages indexed while the embedder was down have chunks without a vector; with an embedder they are done again.
    unembedded = {r[0] for r in db.conn().execute("SELECT DISTINCT page_id FROM chunks WHERE embedding IS NULL")} if embed else set()
    for page, (en, src) in zip(doc["pages"], page_texts(doc)):
        if en is None and not src:
            continue  # not read yet
        digest = hashlib.sha1(f"{model}|{doc['name']}|{en}|{src}".encode()).hexdigest()
        q = jobs._quality(page)
        unsure = q["unsure"] / q["lines"] if q["lines"] else 0.0
        known = existing.get(page["id"])
        if known and known[0] == digest and page["id"] not in unembedded:
            if known[1] is None:  # indexed before the quality was measured: no need to embed the page again
                db.conn().execute("UPDATE indexed_pages SET unsure = ? WHERE page_id = ?", (unsure, page["id"]))
            continue
        parts = [("en", c) for c in chunk_text(en or "")]
        if src and src != en:
            parts += [("src", c) for c in chunk_text(src)]
        todo.append((page["id"], digest, unsure, parts))
    if not todo:
        return 0

    vectors: list[bytes | None] = []
    flat = [c for _, _, _, parts in todo for _, c in parts]
    if embed and flat:
        try:  # the document's name first, so "the employment contract" finds its chunks
            vectors = [v.tobytes() for v in _unit(embed([f"{doc['name']}\n{c}" for c in flat]))]
        except Exception as e:  # noqa: BLE001 - Ollama down or the model missing: full-text only
            log.warning("embedding failed, indexing for full-text only: %s", e)
    vectors = vectors or [None] * len(flat)

    it = iter(vectors)
    with db.transaction() as c:
        for page_id, digest, unsure, parts in todo:
            c.execute("DELETE FROM indexed_pages WHERE page_id = ?", (page_id,))  # chunks go with it
            c.execute("INSERT INTO indexed_pages (page_id, hash, unsure) VALUES (?, ?, ?)", (page_id, digest, unsure))
            c.executemany("INSERT INTO chunks (page_id, lang, text, embedding) VALUES (?, ?, ?, ?)",
                          [(page_id, lang, chunk, next(it)) for lang, chunk in parts])
    return len(todo)


@dataclass
class Hit:
    chunk_id: int
    doc_id: str
    doc_name: str
    page: int  # 1-based position in the document
    lang: str
    text: str
    score: float
    word: bool = False  # it contains a search word (as opposed to matching by meaning only)
    sim: float = 0.0  # cosine similarity with the question; 0 when there was no embedder or vector


# Words that say nothing about a passage; left out of the full-text query so they do not match everything.
STOP = set("""the and for are but not you your with from that this what which who whom when where why how can does did has have
had was were will would should could may might about into over than then them they their there here also any all some
more most much many only just per its our out off one two der die das den dem des ein eine einer eines einem einen und
oder aber nicht ist sind war waren wird werden wurde wurden hat haben hatte mit von vom zum zur bei nach aus auf für
über unter wie was wer wen wem wann wo warum kann muss soll darf auch noch nur sich""".split())


def search_terms(query: str) -> list[str]:
    """Words of three or more letters (the trigram index cannot match shorter ones), without the filler words every
    passage contains, each once."""
    return list(dict.fromkeys(w for w in re.findall(r"\w{3,}", query) if w.lower() not in STOP))


def _fts_query(query: str) -> str:
    """The search terms as quoted terms joined by OR."""
    return " OR ".join(f'"{w}"' for w in search_terms(query))


KEYWORDS_SYSTEM = (
    "You help search scanned documents written in {src}. Given a question, write search words that would appear in the "
    "passage that answers it. At least 8 of them must be in {src} (not English): the key terms, their compound words and "
    "the wording a contract or an official letter would use. Add 3 English words last. Output only the words, separated "
    "by spaces."
)


def keywords(question: str, limit: int = 16) -> str:
    """The question's key terms in the scan language and English, so an English question finds German text. A small model
    sometimes repeats itself without end, so the words are taken one by one, without repeats, up to `limit`. Empty when the
    chat model is not available (search then uses the question as it is)."""
    try:
        text = get_translator().chat_text(KEYWORDS_SYSTEM.format(src=scan_names()), question, num_predict=120)
    except Exception as e:  # noqa: BLE001 - Ollama down or no chat model: plain search
        log.warning("search words could not be made: %s", e)
        return ""
    words = dict.fromkeys(w for w in re.findall(r"[^\W\d_]{3,}", text) if w.lower() not in STOP)
    return " ".join(list(words)[:limit])


def search(query: str, doc_ids: list[str] | None = None, embed: Embed | None = None, per_doc: int = 4,
           limit: int = 12, extra: str = "", strict: bool = False) -> list[Hit]:
    """The best chunks for `query`, in the given documents (all that are not in the trash when None): meaning (cosine) and
    exact fragments (bm25) fused by rank. At most `per_doc` per document, so one long document cannot crowd out the rest.
    `extra` is more search words for the same question (`keywords`); both searches use them as well as the question's words.
    `strict` leaves out what is only a weak match by meaning: below `SIM_FLOOR`, further than `SIM_MARGIN` from the best
    one, or on a garbled page (`GARBLED`). A chunk containing a search word always stays."""
    c = db.conn()
    where, args = "d.deleted_at IS NULL", []
    if doc_ids is not None:
        if not doc_ids:
            return []
        where += f" AND p.doc_id IN ({','.join('?' * len(doc_ids))})"
        args = list(doc_ids)
    rows = c.execute(
        f"""SELECT k.id, k.lang, k.text, k.embedding, p.doc_id, p.position + 1 AS page, d.name, ip.unsure
            FROM chunks k JOIN indexed_pages ip ON ip.page_id = k.page_id JOIN pages p ON p.id = k.page_id
            JOIN documents d ON d.id = p.doc_id WHERE {where}""", args).fetchall()
    if not rows:
        return []
    by_id = {r["id"]: r for r in rows}
    score: dict[int, float] = {}
    sims: dict[int, float] = {}
    words: set[int] = set()

    if embed:
        withvec = [r for r in rows if r["embedding"]]
        if withvec:
            try:
                q = _unit(embed([(query + " " + extra).strip()]))[0]
                m = np.vstack([np.frombuffer(r["embedding"], dtype=np.float32) for r in withvec])
                sim = m @ q
                sims = {r["id"]: float(s) for r, s in zip(withvec, sim)}
                for rank, i in enumerate(np.argsort(-sim)):
                    score[withvec[i]["id"]] = score.get(withvec[i]["id"], 0) + 1 / (RRF_K + rank)
            except Exception as e:  # noqa: BLE001 - Ollama down: full-text alone
                log.warning("query embedding failed, using full-text only: %s", e)

    match = _fts_query(f"{query} {extra}")
    if match:
        found = c.execute("SELECT rowid FROM chunks_fts WHERE chunks_fts MATCH ? ORDER BY bm25(chunks_fts)", (match,)).fetchall()
        rank = 0
        for r in found:
            if r["rowid"] in by_id:
                score[r["rowid"]] = score.get(r["rowid"], 0) + 1 / (RRF_K + rank)
                words.add(r["rowid"])
                rank += 1

    if strict:
        garbled = {cid for cid in score if (by_id[cid]["unsure"] or 0) >= GARBLED}
        best = max((sims.get(cid, 0.0) for cid in score if cid not in garbled), default=0.0)
        score = {cid: s for cid, s in score.items()
                 if cid in words or (cid not in garbled and sims.get(cid, 0.0) >= max(SIM_FLOOR, best - SIM_MARGIN))}

    hits, taken = [], {}
    for cid, s in sorted(score.items(), key=lambda kv: -kv[1]):
        r = by_id[cid]
        if taken.get(r["doc_id"], 0) >= per_doc:
            continue
        taken[r["doc_id"]] = taken.get(r["doc_id"], 0) + 1
        hits.append(Hit(cid, r["doc_id"], r["name"], r["page"], r["lang"], r["text"], s, cid in words, sims.get(cid, 0.0)))
        if len(hits) >= limit:
            break
    return hits


def default_embedder() -> tuple[Embed | None, str]:
    """The Ollama embedder and its model name, or (None, "") when Ollama is not running."""
    translator = get_translator()
    ok, _ = translator.health()
    return (translator.embed, translator.embed_model) if ok else (None, "")


def prepare(doc_ids: list[str]) -> Embed | None:
    """Index the documents that need it and return the embedder to search with (None: full-text only)."""
    embed, model = default_embedder()
    for doc_id in doc_ids:
        try:
            index_doc(doc_id, embed, model)
        except KeyError:
            pass  # deleted meanwhile
    return embed
