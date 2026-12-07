"""Compare PaddleOCR settings on synthetic German contract pages with known text, under realistic damage.

Run it with the PaddleOCR venv (it needs Paddle and the GPU) and stop nothing else; Ollama may hold GPU memory:
    paddle_ocr\\.venv\\Scripts\\python scripts\\ocr_benchmark.py [--quick] [--out result.json]

The pages are generated here (generic text, never a real letter). Each is damaged like a real scan or photo: tilt,
blur and noise, low resolution, waviness, small print. For every setting it reports, over all pages:
  read   = how much of the known text came out right (1 = all of it), per line, missing lines count as 0
  lines  = share of known lines read at 95% or better
  paras  = share of known paragraphs that Local Scan's grouping (ocr/blocks.py) puts into exactly one block
  boxh   = median OCR box height divided by the true line height (about 1.3 is right; 2 means boxes overlap)
and the time per page. Settings are PaddleOCR constructor arguments."""
import argparse
import difflib
import json
import os
import random
import sys
import time
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
from app.ocr.blocks import group_blocks, is_kept  # noqa: E402
from app.scan.deskew import MAX_ANGLE, MIN_ANGLE, skew_angle  # noqa: E402

os.environ.setdefault("PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK", "True")

SENTENCES = [
    "Der Arbeitnehmer wird ab dem 01.08.2026 befristet als Sachbearbeiter eingestellt.",
    "Die ersten sechs Monate gelten als Probezeit, während der das Verhältnis mit einer Frist von zwei Wochen gekündigt werden kann.",
    "Die regelmäßige wöchentliche Arbeitszeit beträgt ausschließlich der Pausen 40 Stunden und verteilt sich auf fünf Tage.",
    "Lage und Verteilung der Arbeitszeit richten sich unter Berücksichtigung der Interessen nach den betrieblichen Bedürfnissen.",
    "Der Arbeitgeber kann dem Arbeitnehmer auch andere Aufgaben übertragen, soweit diese ihm zumutbar sind.",
    "Der Anspruch auf Erholungsurlaub richtet sich nach den gesetzlichen Bestimmungen des Bundesurlaubsgesetzes.",
    "Änderungen und Ergänzungen dieses Vertrages bedürfen zu ihrer Wirksamkeit der Schriftform.",
    "Sollte eine Bestimmung unwirksam sein, bleibt die Wirksamkeit der übrigen Bestimmungen unberührt.",
    "Die Vergütung beträgt monatlich 3.850,00 EUR brutto und wird zum Ende des Monats auf das benannte Konto überwiesen.",
    "Der Arbeitnehmer verpflichtet sich, über alle Betriebs- und Geschäftsgeheimnisse Stillschweigen zu bewahren.",
    "Nebentätigkeiten sind vorher schriftlich anzuzeigen und bedürfen der Zustimmung des Arbeitgebers.",
    "Im Krankheitsfall ist der Arbeitgeber unverzüglich zu benachrichtigen und spätestens am dritten Tag eine Bescheinigung vorzulegen.",
    "Das Arbeitsverhältnis endet mit Ablauf der Befristung, ohne dass es einer Kündigung bedarf.",
    "Für Streitigkeiten aus diesem Vertrag ist das Arbeitsgericht Musterstadt zuständig.",
]
HEADINGS = ["§ 1 Beginn des Verhältnisses", "§ 2 Art der Tätigkeit", "§ 3 Arbeitsort", "§ 4 Arbeitszeit und Pausen",
            "§ 5 Vergütung", "§ 6 Urlaub", "§ 7 Verschwiegenheit", "§ 8 Schlussbestimmungen"]
ADDRESS = ["Musterfirma GmbH", "Beispielstr. 25, 12345 Musterstadt", "Max Mustermann", "Probeweg 1, 54321 Beispielstadt"]


def _fitz():
    import pymupdf
    return pymupdf


def _wrap(text: str, font: str, size: float, width: float) -> list[str]:
    fitz = _fitz()
    lines, cur = [], ""
    for word in text.split():
        trial = (cur + " " + word).strip()
        if fitz.get_text_length(trial, fontname=font, fontsize=size) <= width:
            cur = trial
        else:
            lines.append(cur)
            cur = word
    return lines + [cur]


def make_page(seed: int, body: float = 10.0, dpi: int = 250):
    """A contract-like page: address block, headings, hanging-indent numbered paragraphs, a footer.
    Returns (image BGR, truth) where truth = [{text, bbox, para, flow}] in pixel coordinates."""
    fitz = _fitz()
    rng = random.Random(seed)
    doc = fitz.open()
    page = doc.new_page(width=595, height=842)
    left, right, hang, pitch = 56.0, 539.0, 26.0, body * 1.3
    truth, y, para = [], 70.0, 0

    def put(text, x, size=body, font="helv", flow=False, p=None):
        nonlocal y
        page.insert_text((x, y), text, fontname=font, fontsize=size)
        w = fitz.get_text_length(text, fontname=font, fontsize=size)
        truth.append({"text": text, "bbox": [x, y - size * 0.95, x + w, y + size * 0.25], "para": p, "flow": flow})
        y += pitch if size == body else size * 1.4

    for line in ADDRESS:
        put(line, left, p=para)
    para += 1
    y += pitch
    while y < 760:
        if rng.random() < 0.4 or para == 1:
            put(rng.choice(HEADINGS), left, size=body + 1, font="hebo", p=para)
            para += 1
            y += pitch * 0.3
        number = f"({rng.randint(1, 4)})"
        text = " ".join(rng.sample(SENTENCES, rng.randint(1, 3)))
        lines = _wrap(text, "helv", body, right - left - hang)
        if y + pitch * len(lines) > 770:
            break
        for i, ln in enumerate(lines):
            if i == 0:
                page.insert_text((left, y), number, fontname="helv", fontsize=body)
                truth.append({"text": f"{number} {ln}", "bbox": None, "para": para, "flow": len(lines) > 1})
                w = fitz.get_text_length(ln, fontname="helv", fontsize=body)
                page.insert_text((left + hang, y), ln, fontname="helv", fontsize=body)
                truth[-1]["bbox"] = [left, y - body * 0.95, left + hang + w, y + body * 0.25]
            else:
                w = fitz.get_text_length(ln, fontname="helv", fontsize=body)
                page.insert_text((left + hang, y), ln, fontname="helv", fontsize=body)
                truth.append({"text": ln, "bbox": [left + hang, y - body * 0.95, left + hang + w, y + body * 0.25],
                              "para": para, "flow": True})
            y += pitch
        para += 1
        y += pitch * 0.6
    y = 800
    put("Arbeitsvertrag Max Mustermann 29.07.2026", left, size=body - 1, p=para)
    zoom = dpi / 72
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=False)
    img = cv2.cvtColor(np.frombuffer(pix.samples, np.uint8).reshape(pix.h, pix.w, 3), cv2.COLOR_RGB2BGR)
    for t in truth:
        t["bbox"] = [v * zoom for v in t["bbox"]]
    return img, truth


# --- damage. Each returns (image, function mapping a truth point to the damaged image) ---------------------------------
def _same(img):
    return img, lambda x, y: (x, y)


def tilt(img, deg=2.0):
    h, w = img.shape[:2]
    m = cv2.getRotationMatrix2D((w / 2, h / 2), deg, 1.0)
    out = cv2.warpAffine(img, m, (w, h), borderValue=(255, 255, 255))
    return out, lambda x, y: tuple(m @ np.array([x, y, 1.0]))


def photo(img):
    """Blur, noise, uneven light and JPEG, like a phone shot of a page."""
    rng = np.random.default_rng(1)
    out = cv2.GaussianBlur(img, (0, 0), 1.3).astype(np.float32)
    h, w = out.shape[:2]
    shade = 0.78 + 0.22 * (np.linspace(0, 1, w)[None, :] * 0.6 + np.linspace(0, 1, h)[:, None] * 0.4)
    out = out * shade[..., None] + rng.normal(0, 7, out.shape)
    out = np.clip(out * 0.9 + 10, 0, 255).astype(np.uint8)
    ok, buf = cv2.imencode(".jpg", out, [cv2.IMWRITE_JPEG_QUALITY, 55])
    return cv2.imdecode(buf, cv2.IMREAD_COLOR), lambda x, y: (x, y)


def lowres(img, width=1200):
    s = width / img.shape[1]
    return cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), lambda x, y: (x * s, y * s)


def wavy(img, amp=7.0, period=900.0, deg=0.8):
    h, w = img.shape[:2]
    xs = np.arange(w, dtype=np.float32)[None, :].repeat(h, 0)
    ys = np.arange(h, dtype=np.float32)[:, None].repeat(w, 1)
    out = cv2.remap(img, xs, ys + amp * np.sin(2 * np.pi * xs / period), cv2.INTER_LINEAR, borderValue=(255, 255, 255))
    out, rot = tilt(out, deg)
    return out, lambda x, y: rot(x, y - amp * np.sin(2 * np.pi * x / period))


def damaged_pages(quick: bool):
    jobs = [("clean", 10, _same), ("tilt2", 10, tilt), ("photo", 11, lambda i: photo(tilt(i, 1.0)[0])),
            ("lowres", 12, lowres), ("wavy", 13, wavy), ("small8pt", 14, _same)]
    if quick:
        jobs = [jobs[1], jobs[2], jobs[4]]
    for name, seed, fn in jobs:
        img, truth = make_page(seed, body=8.0 if name == "small8pt" else 10.0)
        out = fn(img)
        if isinstance(out, np.ndarray):  # a lambda that already returned just an image
            raise SystemExit("damage functions must return (image, mapper)")
        img2, mapper = out
        angle = skew_angle(img2)  # the app straightens every page before OCR (scan/deskew.py), so do the same here
        if MIN_ANGLE <= abs(angle) < MAX_ANGLE - 0.05:
            img2, turn = tilt(img2, angle)
            first = mapper
            mapper = lambda x, y, first=first, turn=turn: turn(*first(x, y))  # noqa: E731
        mapped = []
        for t in truth:
            x0, y0, x1, y1 = t["bbox"]
            (a, b), (c, d) = mapper(x0, (y0 + y1) / 2), mapper(x1, (y0 + y1) / 2)
            mapped.append({**t, "bbox": [min(a, c), (b + d) / 2 - (y1 - y0) / 2 * (img2.shape[1] / img.shape[1] if name == "lowres" else 1),
                                          max(a, c), (b + d) / 2 + (y1 - y0) / 2 * (img2.shape[1] / img.shape[1] if name == "lowres" else 1)]})
        yield name, img2, mapped


# --- scoring -----------------------------------------------------------------------------------------------------------
def _sim(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()


def _matched(truth_line, ocr_lines):
    """The OCR lines that sit on a truth line (centre inside its row, overlapping in x), left to right."""
    x0, y0, x1, y1 = truth_line["bbox"]
    cy, h = (y0 + y1) / 2, max(1.0, y1 - y0)
    hits = [(i, l) for i, l in enumerate(ocr_lines)
            if abs((l["bbox"][1] + l["bbox"][3]) / 2 - cy) < 0.6 * h and min(x1, l["bbox"][2]) - max(x0, l["bbox"][0]) > 0.5 * min(x1 - x0, l["bbox"][2] - l["bbox"][0])]
    return sorted(hits, key=lambda t: t[1]["bbox"][0])


def score(ocr_lines, truth):
    sims, block_of_line, nums = [], {}, []
    blocks = group_blocks(ocr_lines)
    for bi, b in enumerate(blocks):
        for l in b["lines"]:
            block_of_line[id(l)] = bi
    merged = {id(l): l for l in ocr_lines}  # group_blocks may merge boxes on one row; map by identity where it can
    para_blocks: dict[int, set] = {}
    for t in truth:
        hits = _matched(t, ocr_lines)
        text = " ".join(l["text"] for _, l in hits)
        sims.append(_sim(t["text"], text) if hits else 0.0)
        got = text.split()
        nums += [w in got for w in t["text"].split() if any(c.isdigit() for c in w)]  # numbers must be exact
        if t["flow"]:
            for _, l in [h for h in hits if not is_kept(h[1])]:
                for bi, b in enumerate(blocks):
                    if any(l["bbox"][1] >= x["bbox"][1] - 1 and l["bbox"][3] <= x["bbox"][3] + 1 and l["text"] in x["text"]
                           for x in b["lines"]):
                        para_blocks.setdefault(t["para"], set()).add(bi)
                        break
    flow_paras = {t["para"] for t in truth if t["flow"]}
    # a paragraph is right when all its lines land in one block that holds no other paragraph's lines
    owner: dict[int, set] = {}
    for p, bs in para_blocks.items():
        for bi in bs:
            owner.setdefault(bi, set()).add(p)
    right = sum(1 for p in flow_paras if len(para_blocks.get(p, ())) == 1 and len(owner[next(iter(para_blocks[p]))]) == 1)
    ratios = [(_ocr_h := np.median([l["bbox"][3] - l["bbox"][1] for _, l in _matched(t, ocr_lines)] or [0])) / max(1.0, t["bbox"][3] - t["bbox"][1])
              for t in truth]
    return {"numbers": float(np.mean(nums)) if nums else 1.0, "read": float(np.mean(sims)), "lines": float(np.mean([s >= 0.95 for s in sims])),
            "paras": right / max(1, len(flow_paras)), "boxh": float(np.median([r for r in ratios if r > 0] or [0]))}


def real_score(img, lines):
    """No ground truth: how much dark ink no box covers (missed text), box overlaps, doubtful lines, block count."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    ink = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 31, 18)
    ink = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    cover = np.zeros_like(ink)
    for l in lines:
        x0, y0, x1, y1 = (int(v) for v in l["bbox"])
        cover[max(0, y0):y1, max(0, x0):x1] = 255
    total = max(1, int((ink > 0).sum()))
    b = np.array([l["bbox"] for l in lines] or np.zeros((0, 4)), float)
    over = 0
    for i in range(len(b)):
        for j in range(i + 1, len(b)):
            iw, ih = min(b[i, 2], b[j, 2]) - max(b[i, 0], b[j, 0]), min(b[i, 3], b[j, 3]) - max(b[i, 1], b[j, 1])
            if iw > 0 and ih > 0 and iw * ih / min((b[i, 2] - b[i, 0]) * (b[i, 3] - b[i, 1]), (b[j, 2] - b[j, 0]) * (b[j, 3] - b[j, 1])) > 0.2:
                over += 1
    conf = np.array([l["conf"] for l in lines] or [0.0])
    return {"lines": len(lines), "missed_ink": 1 - int(((ink > 0) & (cover > 0)).sum()) / total, "overlaps": over,
            "low_conf": int((conf < 0.8).sum()), "mean_conf": float(conf.mean()), "blocks": len(group_blocks(lines))}


# --- settings ----------------------------------------------------------------------------------------------------------
BASE = dict(use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=False, device="gpu")
NATIVE = dict(text_det_thresh=0.2, text_det_box_thresh=0.45, text_det_unclip_ratio=1.4)  # the v6 model's own post-processing
SETTINGS = {
    "wrapper defaults": {},
    "current server (box 0.5)": dict(text_det_box_thresh=0.5),
    "model native": NATIVE,
    "native + max side 2880": dict(**NATIVE, text_det_limit_type="max", text_det_limit_side_len=2880),
    "native + min side 1280": dict(**NATIVE, text_det_limit_type="min", text_det_limit_side_len=1280),
    "native + min side 1920": dict(**NATIVE, text_det_limit_type="min", text_det_limit_side_len=1920),
    "native + unclip 1.7": dict(text_det_thresh=0.2, text_det_box_thresh=0.45, text_det_unclip_ratio=1.7),
    "native + box 0.35": dict(text_det_thresh=0.2, text_det_box_thresh=0.35, text_det_unclip_ratio=1.4),
    "native + thresh 0.3": dict(text_det_thresh=0.3, text_det_box_thresh=0.45, text_det_unclip_ratio=1.4),
    "native + textline orientation": dict(**NATIVE, use_textline_orientation=True),
    "A, unclip 1.5": dict(text_det_thresh=0.2, text_det_box_thresh=0.45, text_det_unclip_ratio=1.5, use_textline_orientation=True),
    "A, unclip 1.6": dict(text_det_thresh=0.2, text_det_box_thresh=0.45, text_det_unclip_ratio=1.6, use_textline_orientation=True),
    "FINAL A: native + textline": dict(**NATIVE, use_textline_orientation=True),
    "FINAL B: A + thresh 0.3": dict(text_det_thresh=0.3, text_det_box_thresh=0.45, text_det_unclip_ratio=1.4, use_textline_orientation=True),
    "FINAL C: A + max side 2880": dict(**NATIVE, use_textline_orientation=True, text_det_limit_type="max", text_det_limit_side_len=2880),
    "native + doc unwarping": dict(**NATIVE, use_doc_unwarping=True),
    "native + doc orientation": dict(**NATIVE, use_doc_orientation_classify=True),
    "native + all three helpers": dict(**NATIVE, use_textline_orientation=True, use_doc_unwarping=True,
                                       use_doc_orientation_classify=True),
    "native + min side 736 (docs)": dict(**NATIVE, text_det_limit_type="min", text_det_limit_side_len=736),
    "native + max side 1280": dict(**NATIVE, text_det_limit_type="max", text_det_limit_side_len=1280),
    "native + rec score 0.3": dict(**NATIVE, text_rec_score_thresh=0.3),
    "native + rec batch 8": dict(**NATIVE, text_recognition_batch_size=8),
    # other models, with the same post-processing
    "v6 small": dict(**NATIVE, text_detection_model_name="PP-OCRv6_small_det", text_recognition_model_name="PP-OCRv6_small_rec"),
    "v5 server det + v6 rec": dict(**NATIVE, text_detection_model_name="PP-OCRv5_server_det"),
    "v6 det + v5 latin rec": dict(**NATIVE, text_recognition_model_name="latin_PP-OCRv5_mobile_rec"),
    "v5 server det + latin rec": dict(**NATIVE, text_detection_model_name="PP-OCRv5_server_det",
                                      text_recognition_model_name="latin_PP-OCRv5_mobile_rec"),
    "v5 server det + server rec": dict(**NATIVE, text_detection_model_name="PP-OCRv5_server_det",
                                       text_recognition_model_name="PP-OCRv5_server_rec"),
}


def run(name: str, kw: dict, pages: list) -> dict:
    from paddleocr import PaddleOCR

    model = PaddleOCR(**{**BASE, **kw})
    rows, took = {}, []
    for pname, img, truth in pages:
        t = time.time()
        r = model.predict(img)[0]
        took.append(time.time() - t)
        lines = [{"text": tx.strip(), "conf": float(s), "bbox": [float(p[:, 0].min()), float(p[:, 1].min()), float(p[:, 0].max()),
                                                                     float(p[:, 1].max())]}
                 for tx, s, p in ((tx, s, np.asarray(p)) for tx, s, p in zip(r["rec_texts"], r["rec_scores"], r["rec_polys"])) if tx.strip()]
        rows[pname] = score(lines, truth)
    keys = ("numbers", "read", "lines", "paras", "boxh")
    mean = {k: float(np.mean([v[k] for v in rows.values()])) for k in keys}
    worst = {k: float(min(v[k] for v in rows.values())) for k in ("read", "lines", "paras")}
    return {"setting": name, "mean": mean, "worst": worst, "sec_per_page": float(np.mean(took[1:] or took)), "pages": rows}


def save_pages(folder: Path, quick: bool) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for name, img, truth in damaged_pages(quick):
        cv2.imwrite(str(folder / f"{name}.png"), img)
        (folder / f"{name}.json").write_text(json.dumps(truth))
    print("wrote", len(list(folder.glob("*.png"))), "pages to", folder)


def load_pages(folder: Path) -> list:
    return [(p.stem, cv2.imread(str(p)), json.loads(p.with_suffix(".json").read_text())) for p in sorted(folder.glob("*.png"))]


def run_real(name, kw, pages):
    from paddleocr import PaddleOCR

    model = PaddleOCR(**{**BASE, **kw})
    rows = []
    for pname, img in pages:
        r = model.predict(img)[0]
        lines = [{"text": tx.strip(), "conf": float(sc), "bbox": [float(np.asarray(p)[:, 0].min()), float(np.asarray(p)[:, 1].min()),
                                                                      float(np.asarray(p)[:, 0].max()), float(np.asarray(p)[:, 1].max())]}
                 for tx, sc, p in zip(r["rec_texts"], r["rec_scores"], r["rec_polys"]) if tx.strip()]
        rows.append(real_score(img, lines))
    return {k: float(np.mean([r[k] for r in rows])) for k in rows[0]} | {"worst_missed": float(max(r["missed_ink"] for r in rows))}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--make", help="write the damaged pages into this folder (app venv)")
    ap.add_argument("--pages", help="read the pages from this folder and score the settings (Paddle venv)")
    ap.add_argument("--real", help="score the settings on the .jpg/.png pages in this folder (no ground truth)")
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--only", help="substring of a setting name")
    ap.add_argument("--out")
    args = ap.parse_args()
    if args.make:
        return save_pages(Path(args.make), args.quick)
    if args.real:
        pages = [(p.stem, cv2.imread(str(p))) for p in sorted(Path(args.real).glob("*.*")) if p.suffix in (".jpg", ".png")]
        print(f"{len(pages)} real pages")
        for name, kw in SETTINGS.items():
            if args.only and args.only not in name:
                continue
            m = run_real(name, kw, pages)
            print(f"{name:32s} lines {m['lines']:5.1f}  missed ink {m['missed_ink']:.3f} (worst {m['worst_missed']:.3f})  overlaps {m['overlaps']:4.1f}  "
                  f"low conf {m['low_conf']:4.1f}  conf {m['mean_conf']:.3f}  blocks {m['blocks']:5.1f}", flush=True)
        return
    pages = load_pages(Path(args.pages))
    print(f"{len(pages)} pages: " + ", ".join(f"{n} {i.shape[1]}x{i.shape[0]}" for n, i, _ in pages))
    results = []
    for name, kw in SETTINGS.items():
        if args.only and args.only not in name:
            continue
        r = run(name, kw, pages)
        results.append(r)
        m, w = r["mean"], r["worst"]
        print(f"{name:32s} numbers {m['numbers']:.3f}  read {m['read']:.3f} (worst {w['read']:.3f})  lines {m['lines']:.3f}  paras {m['paras']:.2f} "
              f"(worst {w['paras']:.2f})  boxh {m['boxh']:.2f}  {r['sec_per_page']:.1f}s/page", flush=True)
    if args.out:
        Path(args.out).write_text(json.dumps(results, indent=1))


if __name__ == "__main__":
    main()
