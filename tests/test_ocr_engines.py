"""The two OCR engines: PaddleOCR (the default, its own process) and RapidOCR (in this app). Both start only by hand,
in Settings > Services, and an engine that is not started says so. The end-to-end tests read a synthetic letter page
the way a Translate job does (jobs.read_pages), once per engine."""
import socket

import cv2
import httpx
import numpy as np
import pytest

from app import jobs, services, storage
from app.config import settings
from app.db import blobs
from app.db import connection as db
from app.ocr import rapid_local, registry
from app.ocr.base import OcrNotStarted
from app.ocr.paddle_http import PaddleHttpOcr

FULL = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]
PADDLE_URL = "http://localhost:8020/ocr"
BLANK = np.full((40, 40, 3), 255, np.uint8)


@pytest.fixture
def engine(monkeypatch):
    """Choose the OCR engine for one test, whatever the saved Settings say."""
    def choose(name: str) -> None:
        monkeypatch.setitem(settings._overrides, "ocr", {**settings._overrides.get("ocr", {}), "engine": name})
    return choose


@pytest.fixture
def no_rapid():
    rapid_local.unload()
    yield
    rapid_local.unload()


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def test_paddle_is_the_default_and_listed_first(engine):
    assert registry.DEFAULT == "paddle_http" and list(registry.ENGINES) == ["paddle_http", "rapid"]
    assert settings._base["ocr"]["engine"] == "paddle_http"  # config.toml
    engine("paddle_local")  # the old in-process engine, still in some saved settings
    assert registry.get_ocr().name == "paddle_http"
    engine("rapid")
    assert registry.get_ocr().name == "rapid"


def test_both_engines_can_be_started_by_hand():
    assert [s.id for s in services.listing()] == ["ollama", "paddle_http", "rapid"]
    assert services.get("rapid").name.startswith("RapidOCR") and services.get("paddle_http").name == "PaddleOCR"


def test_rapid_does_not_load_itself(no_rapid):
    ocr = rapid_local.RapidLocalOcr()
    with pytest.raises(OcrNotStarted, match="Settings > Services"):
        ocr.ocr(BLANK)
    assert not rapid_local.loaded() and ocr.health()[0] is False


def test_paddle_not_running_is_a_clear_error():
    ocr = PaddleHttpOcr(f"http://127.0.0.1:{free_port()}/ocr")
    with pytest.raises(OcrNotStarted, match="Start it in Settings > Services"):
        ocr.ocr(BLANK)
    ok, detail = ocr.health()
    assert not ok and "not running" in detail


@pytest.fixture
def letter_doc(tmp_path, letter_image):
    storage.init(tmp_path)
    sha = blobs.put(cv2.imencode(".jpg", letter_image)[1].tobytes(), "jpg")
    h, w = letter_image.shape[:2]
    doc = storage.create_doc("Letter")
    with storage.editing(doc["id"]) as d:
        d["pages"] = [{"id": storage.new_id(), "original": sha, "width": w, "height": h, "source": "photo",
                       "corners": FULL, "detected": FULL, "rotation": 0, "filter": "original"}]
    yield doc["id"]
    db.close()


def _read_letter(doc_id: str) -> list[str]:
    [page] = jobs.read_pages(doc_id)
    stored = storage.load_doc(doc_id)["pages"][0]
    assert stored["lines"] == page["lines"]  # the reading is kept for translating later
    return [l["text"] for l in page["lines"]]


def test_a_page_reads_with_paddle(letter_doc, engine):
    try:
        httpx.get(PADDLE_URL.replace("/ocr", "/health"), timeout=1)
    except httpx.HTTPError:
        pytest.skip("PaddleOCR is not running (start it in Settings > Services)")
    engine("paddle_http")
    texts = _read_letter(letter_doc)
    assert "Mit freundlichen Grüßen" in texts and any("85,00 EUR erhöht" in t for t in texts)


def test_a_page_reads_with_rapid(letter_doc, engine, no_rapid):
    engine("rapid")
    rapid_local.preload("gpu")  # what Start in Settings > Services does
    texts = _read_letter(letter_doc)
    assert "Mit freundlichen Grüßen" in texts and any("85,00 EUR erhöht" in t for t in texts)


def test_a_page_with_the_engine_not_started_fails_clearly(letter_doc, engine, no_rapid):
    engine("rapid")
    with pytest.raises(OcrNotStarted):
        jobs.read_pages(letter_doc)
