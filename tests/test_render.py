import pymupdf as fitz

from app.ocr.blocks import group_blocks
from app.ocr.pdf_text import page_lines
from app.render.pdf import RenderPage, build_scan_pdf, build_side_by_side_pdf, build_translated_pdf


def test_builds_all_three_pdfs(tmp_path, letter_pdf, letter_image):
    # Stand-in for OCR: the letter's own text layer, scaled to image pixels.
    lines = page_lines(letter_pdf[0], zoom=2.0)
    blocks = group_blocks(lines)
    translations = [f"EN {b['text'][:20]}" for b in blocks]
    pages = [RenderPage(letter_image, blocks, translations)]

    scan, tr, sbs = tmp_path / "scan.pdf", tmp_path / "tr.pdf", tmp_path / "sbs.pdf"
    build_scan_pdf(pages, scan)
    build_translated_pdf(pages, tr)
    build_side_by_side_pdf(scan, tr, sbs)

    s = fitz.open(scan)
    assert len(s) == 1 and abs(s[0].rect.width - 595.28) < 1
    assert "Kundennummer" in s[0].get_text()  # searchable text layer

    t = fitz.open(tr)
    text = t[0].get_text()
    for tr_text in translations:
        assert tr_text in text.replace("\n", " ")
    # Each translation was placed where its source block was.
    zoom = t[0].rect.width / letter_image.shape[1]
    for block, tr_text in zip(blocks, translations):
        hits = t[0].search_for(tr_text)
        block_h = (block["bbox"][3] - block["bbox"][1]) * zoom
        assert any(abs(h.y0 - block["bbox"][1] * zoom) < block_h for h in hits), tr_text

    b = fitz.open(sbs)
    assert len(b) == 1 and b[0].rect.width > 2 * 595


def test_grow_boxes_respects_neighbours():
    from app.render.pdf import grow_boxes
    boxes = [[50, 100, 200, 112], [300, 100, 450, 112], [50, 115, 400, 127]]
    a, b, c = grow_boxes(boxes, 595, 842)
    assert a[2] < 300 and a[3] <= 115  # stops before the box to its right and the box below
    assert b[2] > 450                   # free to grow to the margin
    assert c[2] > 400 and c[3] > 127



def test_sizes_near_the_pages_body_size_become_exactly_that_size():
    from app.render.pdf import snap_sizes

    # body text read as 9.3 to 10.2 pt (bold and short lines read bigger), a title and a logo line stay apart
    sizes = [9.3, 9.6, 10.2, 11.4, 9.9, 17.5, 14.7]
    weights = [400, 250, 50, 8, 90, 20, 14]
    out = snap_sizes(sizes, weights)
    body = out[0]
    assert out[:5] == [body] * 5 and 9.3 <= body <= 10.2
    assert out[5] == 17.5 and out[6] == 14.7
    assert snap_sizes([9.0, 9.5, 14.0]) == [9.25, 9.25, 14.0]  # without weights: as before, within 10%


def test_a_single_line_slightly_too_wide_is_set_smaller_instead_of_wrapping():
    from app.render.pdf import one_line_size

    assert one_line_size("short", 10, 500) == 10
    fitted = one_line_size("splendid entertainment", 17.5, 150)
    assert 17.5 * 0.8 <= fitted < 17.5
    assert one_line_size("a very long line of text that can never fit", 10, 20) == 8  # floor: wraps beyond that
