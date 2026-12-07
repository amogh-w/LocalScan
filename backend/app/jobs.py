"""Single background worker that turns a document's photos into the three PDFs."""
import hashlib
import json
import logging
import queue
import tempfile
import threading
import time
import traceback
from pathlib import Path

import numpy as np

from . import imaging, storage
from .db import blobs
from .config import settings
from .ocr.blocks import MIN_CONF, group_blocks
from .languages import ocr_code, scan_names, target_language
from .ocr.registry import get_ocr
from .render.pdf import RenderPage, build_scan_pdf, build_side_by_side_pdf, build_translated_pdf
from .scan.detect import FULL_IMAGE
from .scan.io import encode_jpeg, read_image
from .scan.warp import process_page
from .translate.registry import get_translator

log = logging.getLogger(__name__)

# Output kind -> download file name.
OUTPUTS = {
    "scan": "{name} (original).pdf",
    "translated": "{name} (translated).pdf",
    "side_by_side": "{name} (side-by-side).pdf",
}

_queue: "queue.Queue[tuple[str, bool, list[str] | None]]" = queue.Queue()  # (document, force, pages)


# Bump when dewarping or filters change, so cached cleaned pages (and their OCR) are rebuilt.
SCAN_VERSION = 3  # 3: pages are straightened (deskew) before the filter


# Bump when the render code (render/) changes how a translated page looks: cached previews are keyed by it.
RENDER_VERSION = 2


def clean_key(page: dict) -> str:
    key = [SCAN_VERSION, page["original"], page["corners"], page["rotation"], page["filter"]]
    if ocr_code():  # only a language with its own OCR model changes what is read
        key.append(ocr_code())
    if not imaging.uses_default_pages():  # the defaults keep the keys (and so the caches) of before
        key.append([imaging.page_dpi(), imaging.page_quality()])
    raw = json.dumps(key)
    return hashlib.sha1(raw.encode()).hexdigest()[:16]


# The stages of `process`, with the share of the whole job each is expected to take (for the overall percent).
STAGES = (("Cleaning and reading pages", 0.45), ("Translating", 0.40), ("Building PDFs", 0.15))
_started: dict[str, float] = {}


def _progress(doc_id: str, step: str, done: int, total: int, detail: str = "") -> None:
    """Record what the job is doing: the step, how far it is, a sentence of detail and the overall percent."""
    index = next(i for i, (name, _) in enumerate(STAGES) if name == step)
    before = sum(w for _, w in STAGES[:index])
    percent = round(100 * (before + STAGES[index][1] * min(1.0, done / max(1, total))))
    storage.update_doc(doc_id, status="processing", progress={
        "step": step, "done": done, "total": total, "detail": detail, "percent": percent,
        "stage": index + 1, "stages": len(STAGES), "elapsed": round(time.time() - _started.setdefault(doc_id, time.time()), 1),
    })


def _save(doc_id: str, **fields) -> None:
    """Write the worker's fields into the current document, leaving other edits (e.g. a rename) intact."""
    with storage.editing(doc_id) as doc:
        doc.update(fields)


def _uses_pdf_text(page: dict) -> bool:
    return bool(page.get("pdf_lines")) and page["corners"] == FULL_IMAGE and page["rotation"] % 360 == 0


class _OcrHolder:
    """Creates the OCR engine only when a page actually needs OCR."""

    def __init__(self) -> None:
        self.engine = None

    def get(self):
        self.engine = self.engine or get_ocr()
        return self.engine


def prepare_page(doc_id: str, page: dict, ocr: _OcrHolder) -> np.ndarray:
    """Dewarp + filter the page and OCR it, reusing cached results. Updates `page` in place."""
    key = clean_key(page)
    img = None
    if page.get("clean_key") == key and page.get("clean"):
        try:
            img = read_image(blobs.path(page["clean"]))
        except (KeyError, ValueError):
            img = None
    if img is None:
        img = process_page(read_image(blobs.path(page["original"])), page["corners"], page["rotation"], page["filter"],
                           max_long_edge=imaging.page_max_long_edge())
        page["clean"] = blobs.put(encode_jpeg(img, imaging.page_quality()), "jpg")
        page["clean_key"] = key
    if page.get("ocr_key") != key:
        page["lines"] = page["pdf_lines"] if _uses_pdf_text(page) else ocr.get().ocr(img)
        page["ocr_key"] = key
    return img


def read_pages(doc_id: str) -> list[dict]:
    """Every page of the document with its OCR, reading the pages that aren't read yet.

    Used by the AI helpers (naming, sorting) that run on request. The OCR is stored back, so translating
    later doesn't redo it. The returned pages are in document order and carry their `lines`.
    """
    pages = storage.load_doc(doc_id)["pages"]
    ocr = _OcrHolder()
    for page in pages:
        prepare_page(doc_id, page, ocr)
    with storage.editing(doc_id) as fresh:
        read = {p["id"]: p for p in pages}
        for p in fresh["pages"]:
            mine = read.get(p["id"])
            # Skip pages that were re-cropped or re-filtered while we were reading them.
            if mine and clean_key(p) == mine["clean_key"]:
                p.update(clean=mine["clean"], clean_key=mine["clean_key"], ocr_key=mine["ocr_key"], lines=mine["lines"])
    return pages


def document_pages_text(doc_id: str) -> list[str]:
    """Reading-order text of every page, OCR'ing pages that aren't read yet."""
    return page_texts(read_pages(doc_id))


def page_texts(pages: list[dict]) -> list[str]:
    """Reading-order text of each page ("" for pages without OCR text yet)."""
    return ["\n\n".join(b["text"] for b in group_blocks(p.get("lines") or [], i)) for i, p in enumerate(pages)]


def _translation_setup():
    """The translator and the key function of the shared translation cache (model, prompt, languages, text)."""
    translator = get_translator()
    src, tgt = scan_names(), target_language().name
    tkey = translator.cache_key()

    def ck(text: str) -> str:
        return hashlib.sha1(f"{tkey}|{src}|{tgt}|{text}".encode()).hexdigest()[:20]

    return translator, src, tgt, ck


def _text_blocks(blocks: list) -> list:
    return [b for b in blocks if not b.get("keep")]  # kept blocks (numbers, codes) are never translated


def process(doc_id: str, force: bool = False, page_ids: list[str] | None = None) -> None:
    """Read and translate a document and build its three PDFs.

    force: translate every paragraph again instead of reusing the saved translations.
    page_ids: only clean, read and translate these pages (no PDFs are built; the document goes back to draft,
    since its PDFs no longer match).
    """
    doc = storage.load_doc(doc_id)
    pages = doc["pages"]
    if not pages:
        raise RuntimeError("Document has no pages")
    wanted = [i for i, p in enumerate(pages) if page_ids is None or p["id"] in page_ids]
    if not wanted:
        raise RuntimeError("Those pages are not in this document")
    n = len(wanted)
    _started[doc_id] = time.time()

    # 1. Dewarp + filter, and OCR (both cached per page).
    ocr = _OcrHolder()
    images = {}
    for k, i in enumerate(wanted):
        _progress(doc_id, "Cleaning and reading pages", k, n,
                  f"Page {i + 1} of {len(pages)}: straightening, cleaning and reading the text"
                  + (" (the first page also loads the text reader, about a minute)" if k == 0 else ""))
        images[i] = prepare_page(doc_id, pages[i], ocr)
        _save(doc_id, pages=pages)

    blocks_per_page = {i: group_blocks(pages[i]["lines"], i) for i in wanted}

    # 2. Translate everything not already cached for this model (everything, when forced).
    translator, src, tgt, ck = _translation_setup()
    all_blocks = [b for i in wanted for b in _text_blocks(blocks_per_page[i])]
    cache = {} if force else storage.cached_translations(ck(b["text"]) for b in all_blocks)  # shared by all documents
    todo = [b for b in all_blocks if ck(b["text"]) not in cache]
    if todo:
        reused = len(all_blocks) - len(todo)
        note = f"{len(todo)} new paragraphs" + (f", {reused} reused from earlier translations" if reused else "")
        _progress(doc_id, "Translating", 0, 1, note)

        def on_progress(done: int, total: int) -> None:
            _progress(doc_id, "Translating", done, total, note)

        results = translator.translate_blocks(todo, src, tgt, on_progress)
        # Cache only real translations. A failed block (None) is shown untranslated this time and retried
        # on the next run, instead of pinning its source text in the cache for good.
        new = {ck(b["text"]): t for b, t in zip(todo, results) if t is not None}
        storage.cache_translations(new)
        cache.update(new)

    if page_ids is not None:  # a few pages only: they are translated, the PDFs are rebuilt by "translate all"
        _started.pop(doc_id, None)
        _save(doc_id, pages=pages, status="draft", progress=None, error=None)
        return

    # 3. Render the three PDFs.
    _progress(doc_id, "Building PDFs", 0, 3, "Building the original PDF")
    render_pages = [
        RenderPage(images[i], blocks_per_page[i],
                   [b["text"] if b.get("keep") else cache.get(ck(b["text"]), b["text"]) for b in blocks_per_page[i]])  # untranslated: show the source
        for i in wanted
    ]
    with tempfile.TemporaryDirectory(prefix="localscan-") as tmp:
        out = {k: Path(tmp) / f"{k}.pdf" for k in OUTPUTS}
        dpi, quality = imaging.pdf_params()
        build_scan_pdf(render_pages, out["scan"], dpi, quality, title=doc["name"])
        _progress(doc_id, "Building PDFs", 1, 3, "Building the translated PDF")
        build_translated_pdf(render_pages, out["translated"], dpi, quality, title=doc["name"])
        _progress(doc_id, "Building PDFs", 2, 3, "Building the side-by-side PDF")
        build_side_by_side_pdf(out["scan"], out["translated"], out["side_by_side"])
        outputs = {k: blobs.put_file(f) for k, f in out.items()}

    _started.pop(doc_id, None)
    _save(doc_id, pages=pages, status="done", progress=None, error=None, outputs=outputs)
    storage.collect_garbage()  # previous PDFs and replaced cleaned pages


def _read_pages(doc_id: str, page_ids: list[str] | None) -> list[dict]:
    pages = storage.load_doc(doc_id)["pages"]
    return [p for p in pages if page_ids is None or p["id"] in page_ids]


def clear_translations(doc_id: str, page_ids: list[str] | None = None) -> int:
    """Forget the saved translations of these pages (all pages by default), so they are translated again.

    A paragraph that other pages or documents also contain loses its translation there too, and is simply
    translated again when needed. Only the current model and language pair are affected. Returns how many
    paragraphs were forgotten.
    """
    _, _, _, ck = _translation_setup()
    keys = {ck(b["text"]) for p in _read_pages(doc_id, page_ids) if p.get("lines") is not None
            for b in _text_blocks(group_blocks(p["lines"]))}
    storage.delete_translations(keys)
    return len(keys)


def translation_status(doc_id: str) -> dict[str, dict]:
    """Per page: how many of its paragraphs have a saved translation. `read` is False until the page's text has
    been read (translating the page reads it)."""
    _, _, _, ck = _translation_setup()
    per_page = {}
    for p in storage.load_doc(doc_id)["pages"]:
        if p.get("lines") is None:
            per_page[p["id"]] = (False, [])
        else:
            per_page[p["id"]] = (True, [ck(b["text"]) for b in _text_blocks(group_blocks(p["lines"]))])
    cache = storage.cached_translations(k for _, keys in per_page.values() for k in keys)
    pages = {p["id"]: p for p in storage.load_doc(doc_id)["pages"]}
    return {pid: {"read": read, "total": len(keys), "done": sum(k in cache for k in keys), **_quality(pages[pid])}
            for pid, (read, keys) in per_page.items()}


LOW_RES = 1100  # a photo whose long side is below this many pixels is too small to read reliably


def _quality(page: dict) -> dict:
    """How well the page was read: lines the OCR is unsure of (left as photographed) and a too-small photo."""
    lines = page.get("lines") or []
    return {"lines": len(lines), "unsure": sum(l.get("conf", 1.0) < MIN_CONF for l in lines),
            "low_res": max(page.get("width", 0), page.get("height", 0)) < LOW_RES}


BLANK = "\n\n"  # a blank line between paragraphs


def page_text(page: dict) -> str:
    """The page's translation as plain text, paragraphs separated by a blank line (source text where not translated)."""
    _, translations = page_translations(page)
    return BLANK.join(t.strip() for t in translations if t.strip())


def document_text(doc: dict) -> str:
    """Every read page's text with a "Page N" heading, for copying the whole translation."""
    parts = []
    for i, p in enumerate(doc["pages"], 1):
        try:
            parts.append(f"Page {i}{BLANK}{page_text(p)}")
        except LookupError:
            parts.append(f"Page {i}{BLANK}(not read yet)")
    return (BLANK + "\n").join(parts)


def page_translations(page: dict) -> tuple[list, list[str]]:
    """The blocks of a read page and their translations (the source text where there is none yet)."""
    if page.get("lines") is None or not page.get("clean"):
        raise LookupError("this page has not been read yet")
    _, _, _, ck = _translation_setup()
    blocks = group_blocks(page["lines"])
    cache = storage.cached_translations(ck(b["text"]) for b in _text_blocks(blocks))
    return blocks, [b["text"] if b.get("keep") else cache.get(ck(b["text"]), b["text"]) for b in blocks]


def render_translated(page: dict, blocks: list, translations: list[str], size: int = 1200) -> bytes:
    """The translated page as a JPEG: the same drawing code as the PDF, rasterised."""
    import pymupdf as fitz

    img = read_image(blobs.path(page["clean"]))
    with tempfile.TemporaryDirectory(prefix="localscan-") as tmp:
        pdf = Path(tmp) / "page.pdf"
        build_translated_pdf([RenderPage(img, blocks, translations)], pdf, 150, 85)
        with fitz.open(pdf) as doc:
            rect = doc[0].rect
            zoom = size / max(rect.width, rect.height)
            return doc[0].get_pixmap(matrix=fitz.Matrix(zoom, zoom)).tobytes("jpeg", jpg_quality=85)


def _worker() -> None:
    while True:
        doc_id, force, page_ids = _queue.get()
        try:
            process(doc_id, force, page_ids)
        except Exception as e:  # noqa: BLE001 - surfaced to the UI
            log.error("job %s failed\n%s", doc_id, traceback.format_exc())
            try:
                storage.update_doc(doc_id, status="error", progress=None, error=str(e))
            except KeyError:
                pass
        finally:
            _queue.task_done()


def enqueue(doc_id: str, force: bool = False, page_ids: list[str] | None = None) -> None:
    """Queue a job. force: translate every paragraph again. page_ids: only these pages (no PDFs)."""
    storage.update_doc(doc_id, status="queued", progress=None, error=None)
    _queue.put((doc_id, force, page_ids))


def start_worker() -> None:
    # Jobs interrupted by a restart go back to the queue.
    for doc in storage.list_docs():
        if doc["status"] in ("queued", "processing"):
            _queue.put((doc["id"], False, None))
    threading.Thread(target=_worker, daemon=True, name="scan-worker").start()
