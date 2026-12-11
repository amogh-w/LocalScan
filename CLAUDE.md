# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Local Scan replaces "Adobe Scan, then Google Translate" with a fully offline app, and is growing into a scan
manager (folders, tags, search, "ask your documents"). You photograph letters on a phone, adjust the four
corners, and get three PDFs per document: **Original** (the cleaned scan with a searchable text layer),
**Translated** (same layout, text replaced by its translation, German to English by default) and **Side by
side**. They open in a new browser tab. Nothing leaves the machine. It runs on Windows 11 with an RTX 5080.

## Git

Commit each finished, logical chunk as you go, with a plain-hyphen message. **Never run
`git push` or `git commit --amend` unless the user asks.** "Is this safe to commit?" is a request for a review, not
a commit. Commit only your own changes; leave the user's uncommitted edits alone.

## Writing

Prose, comments and commit messages use the plain hyphen. Never write em or en dashes (the `dashfix` skill).

## Commands

```powershell
.\run.bat                         # (double-clickable) server hidden + system-tray icon (scripts/tray.py), on :8010
.\run.bat -Console                # server in this window: builds frontend if stale, prints LAN URL + QR
.\run.bat -Dev                    # backend --reload on :8010 + Vite HMR on :5173 (phone: http://<lan-ip>:5173)
.\run.bat -Restart                # restart the server hidden (~1 s; builds the frontend only if stale). Use after a change
.\run.bat -Stop                   # stop the server
uv sync                           # install deps (run.bat does it only when pyproject.toml or uv.lock changed)
uv run pytest                     # backend tests
uv run pytest tests/test_ocr.py::test_paragraphs_lists_and_addresses   # single test
cd frontend; npx tsc -b           # frontend typecheck
cd frontend; npm run build        # production build into frontend/dist (served by FastAPI)
```

Python is 3.12 via uv (the system Python is 3.14 and is not used). Run Python through `uv run`, which also
puts `backend/` on the path for tests. The frontend has no test runner: check UI changes in the browser.

## Architecture

There is one FastAPI app (`backend/app`). It serves `/api/*` and, when it exists, the built React app from
`frontend/dist`. One background worker thread (`jobs.py`) processes documents one at a time, so OCR and
Ollama don't compete for the GPU.

The pipeline for each document (`jobs.process`):
1. **Scan** (`scan/`): corners are detected on upload (`detect.py`). `warp.py` does the perspective
   correction, recovering the real aspect ratio (Zhang & He whiteboard method, snapped to A4). The focal
   length estimated from the quad is used only within `PLAUSIBLE_FOCAL`; otherwise `TYPICAL_FOCAL` is
   assumed, because straight-on photos make the estimate blow up and squeeze the page. Then the filters
   apply. "Auto" = shadow removal by dividing by a large max-filter background, then a per-page white
   point measured from the paper.
2. **OCR** (`ocr/`): an `OcrEngine` protocol with a registry (`registry.ENGINES`, in Settings order). `paddle_http`
   (the default, `registry.DEFAULT`) calls a server (multipart, PaddleX or PaddleHub formats); by default that is
   PaddleOCR on the GPU in `paddle_ocr/` (its own uv project and venv, `server.py` on :8020). `rapid` runs PaddleOCR's
   PP-OCRv6 models through ONNX Runtime (RapidOCR; models ship in the wheel) on the GPU with DirectML
   (`onnxruntime-directml`, about 0.2 s per page; no CUDA, since the CUDA provider crashes in cuBLAS too), or the CPU
   (about 2 s). **Both start only by hand** (Settings > Services); an engine that is not started raises
   `base.OcrNotStarted` ("Start it in Settings > Services"), which fails the job with that message. Digital PDF
   imports use their own text layer (`pdf_text.py`) and skip OCR.
3. **Blocks** (`ocr/blocks.py`): lines are grouped into blocks. A block either *flows* (prose, reflowed)
   or keeps its lines (addresses, sidebars, tables, lists), in which case its text holds `\n` and each
   translated line is placed on its source line. The thresholds are tuned from a real letter; see the
   constants at the top of the file.
   **Grouping details:** a line starting with a list marker (`(1)`, `§ 2`, `a)`) takes the indented lines under it as
   its hanging-indent continuation (`LIST_MARKER`, `MAX_HANG`); a line starting `(n)` or `§ n` always begins a new block
   (`NUMBERED`). Pages are deskewed before the filter (`scan/deskew.py`), because tilted lines make OCR boxes taller than
   the text and overlap their neighbours. `paddle_ocr/server.py` uses `text_det_box_thresh=0.5` (the default 0.6 dropped
   whole bold paragraphs); keep the default box padding, since less clips commas ("85,00" read as "85.00").
   A "(2)" the OCR read as a box of its own (a kept line) still marks the text line to its right as a paragraph start.
   **OCR settings** (`paddle_ocr/server.py`) were chosen with `scripts/ocr_benchmark.py` (synthetic German contract pages
   with known text under tilt, blur, low resolution and waviness, plus real pages scored by ink coverage; `--make` in the
   app venv, `--pages` / `--real` in the Paddle venv). Findings: reading is the same (99.5% of text, 99% of numbers) for
   every detection size, threshold and v6 variant; unwarping (`use_doc_unwarping`) wrecks text (99% to 37%) and page
   orientation adds missed ink; PP-OCRv5 models are worse; wider box padding (unclip 1.7) doubles overlaps and 1.4 loses
   commas after JPEG ("85,00" read "85.00"), so 1.5; box 0.45 and thresh 0.2 are the detector's own values; textline
   orientation raises confidence at no cost. What decides layout quality is grouping and deskew, not these settings.
   **Kept lines:** a line with no real word in it (a number, a code like `04GKRU197_P`, a rule of underscores), or that the OCR is unsure of (conf below `MIN_CONF` 0.75: a stamp or initials read as gibberish),
   becomes its own block with `keep: True` (`blocks.is_kept`). It is not translated, not erased and not
   retyped, so it stays exactly as photographed; its box still counts as ink the translated text must not
   grow over. **Vertical lines** (box taller than 1.5x its width, `blocks.is_vertical`) that contain real words
   are their own block with `vertical: True`: translated like the others, erased by their letter height
   (`blocks.thickness`) and drawn rotated with `insert_htmlbox(rotate=90)`, reading bottom to top (PaddleOCR's
   assumption for tall crops). The scan PDF's invisible text layer rotates every vertical line the same way.
4. **Translate** (`translate/`): a `Translator` protocol with a registry; `OllamaTranslator` is the only
   engine. Blocks are sent as JSON `{id: text}` with a JSON-schema `format` that requires every id;
   missing ids are retried, and after that the block comes back as `None`: the render shows its source
   text, but it is not cached, so the next run tries it again. A block the model returns unchanged (a name,
   a number) is a real translation and is cached. The prompt is `SYSTEM_PROMPT` in `ollama.py`.
   **Per page:** the translation cache is the only record of what is translated, so a page's state is derived
   from it (`jobs.translation_status`: `read`, `done` of `total` paragraphs). `jobs.process(doc, force, page_ids)`
   serves four actions: all pages (builds the PDFs), `force` (translate every paragraph again), and `page_ids`
   (read and translate only those pages; no PDFs, the document goes back to draft because its PDFs no longer
   match). `jobs.clear_translations` forgets the cache keys of some or all pages (a paragraph shared with
   another page or document is forgotten there too and simply translated again). The queue carries
   `(doc_id, force, page_ids)`. `GET /pages/<id>/translated` renders the page like the PDF does
   (`jobs.render_translated`, cached in `previews`, `Cache-Control: no-cache`).
5. **Render** (`render/`): `inpaint.py` erases the OCR'd lines with the paper colour, using inpainting
   only on busy backgrounds. `pdf.py` builds the three PDFs with PyMuPDF. Font size comes from line
   *width* (Helvetica metrics), not box height, and is snapped per page relative to the page itself (`snap_sizes`:
   the body size is the weighted median, the page's own scatter sets how far a block snaps to it, less-sure short blocks
   snap further; a single line a little too wide is set smaller instead of wrapping, `one_line_size`). Bump
   `jobs.RENDER_VERSION` when render code changes, since cached translated previews are keyed by it. Text goes in its own box first,
   then grows into free space (`grow_boxes`, which avoids logos and stamps via `obstacle_mask`), and
   shrinks only as a last resort.

### AI naming

Naming is **manual only**. The user clicks sparkle next to the document name in the document header
(`DocTitle.tsx`, `AiRename.tsx`) or the sparkle on a Library tile, and `POST /api/docs/<id>/suggest-name`
(`ai/naming.py`) returns `<letter date> <sender> - <subject in English>` as a suggestion to Use or dismiss.
Never rename documents automatically; the user removed auto-renaming on purpose. `name_source: "ai"` only
drives the sparkle marker.

- It reads **every page**. `jobs.document_pages_text` OCRs the pages not read yet, reuses cached OCR, and
  stores the result back unless the page was re-cropped meanwhile. While a job runs it uses the text read
  so far instead of competing with the worker.
- `naming.prompt_text` sends all pages with `--- Page N of M ---` markers. Up to `TEXT_BUDGET` characters
  nothing is cut; beyond it each page gets a fair share (page 1 counts double, as it has the letterhead,
  date and subject line). A plain truncation would silently drop later pages, so no page is ever dropped.
- Prompt examples steer small models strongly (an "Electricity ..." example made one invent electricity),
  so keep them neutral. On compound-heavy German letters an earlier model (qwen2.5:14b, since removed) sometimes leaves the subject in
  German or mistranslates it. Stronger wording and a final reminder were compared on three synthetic
  letters and did not help, so that limit is the model, not the prompt (try another model in Settings).

### Sorting a batch into documents (`ai/sort.py`, `ai/pagesignals.py`)

Manual only: "Sort with AI" (split) and "Fix order" (reorder in place) in the "..." menu of the Pages column, plus a dismissible
hint on documents with 3+ pages. `POST /api/docs/<id>/sort-pages?split=` only proposes;
`POST /api/docs/<id>/apply-sort` creates new documents (`storage.create_documents_from_pages`) holding
COPIES of the pages (new page ids, same blobs, OCR keys and crop; folder and tags inherited), so the original
scan stays as a backup and Undo is a bulk delete of the new documents. Reorder-only applies through the
existing `page_order` PATCH. Limit: `MAX_PAGES` = 40, text only.

- `pagesignals.py` extracts cheap facts per page with regexes: page markers (header/footer lines only),
  document-level vs account-level reference numbers, salutation/closing/subject, cut sentences, item numbers.
- The default engine is `ai/similarity.py`, with no model: TF-IDF keyword vectors (plus word pieces, so
  compounds match), then divide and conquer by average-linkage merging of the most similar groups until
  `MERGE_AT`. Hard rules steer it: a shared reference number pulls pages together; the same page number, a
  different page total, two letter openings or two different invoice numbers keep pages apart. A group is
  ordered by complete page markers, else opening page first, closing page last and the middle by
  `boundary_score`; with no cues the photo order is kept and the group is Low. Lone pages that resemble
  nothing go to the "Needs review" tray. The old model pipeline (describe, anchor, rate) is still in
  `sort.arrange(method="model")`; the tests cover it, but it is not used.
- `scripts/sort_benchmark.py` runs synthetic documents (never real letters) through the real model. It is
  slow, so do not run it in loops; unit tests use a fake model (`tests/test_sort.py`).

### Photo and PDF quality (`imaging.py`)

Settings > Photos & PDFs (`[images]` and `[export]` in `config.toml`, saved to `data/settings.json`; UI in
`components/ImageSettings.tsx`). Uploads have **no pixel limit by default**: a JPEG that needs no change
(upright, not resized, plain colour) is stored byte for byte (`documents._original_bytes`), and the phone
sends the file untouched (`prepareImage`); only a limit, an EXIF rotation or a non-JPEG forces a re-encode at
`resize_quality`. The cleaned page is `page_dpi` (300 = 3508 px) at `page_quality` 92; PDFs use a preset
(archive 300/92, standard 300/88, small 200/75) or custom values and never exceed the page resolution.
`jobs.clean_key` only includes the dpi/quality when they differ from the defaults, so default caches stay.
The Translated PDF subsets its fonts (`doc.subset_fonts()`): each `insert_htmlbox` embeds a whole font, which
made one real 3-page letter 5.4 MB (145 fonts) instead of 0.4 MB.

### Languages (`languages.py`)

Settings > Languages picks the scan language and the translation language (`[languages]` in `config.toml`; scan is a list, translate_to a single code,
saved to `data/settings.json`). The pair applies globally: the translation prompt and cache (languages are
in the key), the AI naming prompt (`{src}`, `{tgt}`), and the OCR model (`Language.ocr`, passed to PaddleOCR;
empty = the default models). To add a language, add one `Language(...)` to `LANGUAGES`; Settings lists it
automatically. Gaps: other prompts (sorting) and the PDF fonts assume Latin text, so a non-Latin language
needs a font in `render/` and a PaddleOCR model that is installed. The pair must differ (the API rejects
equal ones).

### Chat with documents and search (`ai/chat.py`, `ai/index.py`, `api/chat.py`, `api/search.py`, `pages/ChatPage.tsx`)

`#/chat` (and `#/chat/<doc id>` with that document chosen; the Library bar and the document "..." menu link to it). The scope is the
documents in the chips above the input. `POST /api/chat {doc_ids, messages}` streams the reply as JSON lines (`{"t"}`, then
`{"done", "sources"}`, or `{"error"}`; `OllamaTranslator.chat_stream`, on `chat_model`, `num_ctx` 24576). The documents' text
(`jobs.page_text`: the translation where there is one, the OCR text otherwise, "(not read yet)" for unread pages) goes into the
system prompt **whole when it fits `TEXT_BUDGET`** (48000 chars; complete answers). Otherwise only the **matching passages** are sent
(`EXCERPTS` 14, a few per document, in reading order, each marked `[Document, p. N]`) and `sources` (document, page) come back; the
screen shows them as chips linking to `#/doc/<id>/<page>` (`DocPage` takes `startPage`). A short follow-up is searched together
with the question before it. Replies render as Markdown (`react-markdown`). **Saved chats** (migration `005`, `chats.py`): `POST /api/chat` takes an optional `chat_id` and saves the question, then the answer when it ends or is
stopped (what was written so far; a failed answer saves only the question); its first event `{"chat": id}` names the chat, which starts
with the question as its title. `GET/PATCH/DELETE /api/chat/chats[/id]`; the History button on the chat screen reloads a chat with its documents
(kept as JSON ids, so a deleted document just drops out of the chips).

**Index** (migration `004`): per page, chunks of about 800 characters (`chunk_text`) in `chunks`, each with a bge-m3 embedding
(float32, unit length) and a row in `chunks_fts` (FTS5, `tokenize="trigram"`, so "forderung" finds "Rückforderung"). Chunks belong to a page
(`ON DELETE CASCADE`), so deleting, moving or reordering pages needs no hook; trashed documents are filtered out of searches. `index_doc` skips
pages whose text, document name and model are unchanged, and redoes pages that were indexed without vectors once Ollama is up.
`index.prepare(doc_ids)` indexes lazily (on the first chat that needs excerpts or the first search; about 25 s for the whole archive).
`index.search` fuses cosine (numpy) and bm25 by reciprocal rank with a per-document quota. **English questions over German text:** embeddings alone
ranked the wrong clauses, so `index.keywords` asks the chat model for search words in the scan language (plain text, `num_predict` 120,
deduplicated, because a 4B model sometimes repeats without end and JSON then never closes); the full-text search uses those words
and the meaning search appends them. `GET /api/search?q=&folder=&tag=` (Library search box) returns one row per document, best first, with the best page, a snippet, `match`
("word": the page contains a search word, also as a fragment of a longer one, or "meaning") and `terms` to highlight. It searches **strictly**
(`index.search(strict=True)`): a chunk with a search word always stays; a meaning-only match must score at least `SIM_FLOOR` 0.45 cosine, be within
`SIM_MARGIN` 0.06 of the best one, and not sit on a garbled page (`indexed_pages.unsure`, migration `006`: the share of OCR lines under `MIN_CONF`;
garbled pages measured 0.64 to 0.8, all others 0.08 or less, `GARBLED` 0.5). The numbers come from bge-m3 on the real documents; chat excerpts do not use strict.
**Embeddings run on the GPU** (4 s for all 207 chunks, 10x the CPU). Stock Ollama's runner dies with 0xc000001d on real embedding text (the
CUDA 13 runtime's cuBLAS picks AVX-512 paths; chat models never reach it; renaming CPU DLLs does not help). **`scripts/fix_ollama.py`** is the fix
(`--apply` with Ollama stopped, no flag = check, `--undo`): it renames the AVX-512 CPU backends (and alderlake) to `.bak`, copies the cuBLAS
12.6.4.1 pair from the Paddle venv into `lib/ollama/cuda_v12` (originals `.orig`), and `[services.ollama.env] OLLAMA_LLM_LIBRARY = "cuda_v12"` in
`config.toml` makes `ProcessService` start Ollama on that runtime. **Run it again after every Ollama update** (the update puts the files back).
If the GPU embedding fails anyway, `embed` falls back to the CPU (`num_gpu` 0, 4 chunks/s) until the server restarts and logs a warning.
Open WebUI and LangChain were considered and rejected (branding clause and a second app; weight for ~150 lines).

### Helper services (`services.py`, `api/services.py`, Settings > Services)

Ollama, PaddleOCR and RapidOCR are started, stopped, health-checked and log-read from Settings (ids `ollama`,
`paddle_http`, `rapid`: both OCR engines are always listed, and `/api/health` names the active one in `ocr.engine`). **Nothing starts by itself**; the
user clicks Start. `ProcessService` launches a program hidden (Ollama: `ollama serve`; engine `paddle_http`: the separate
server from `[services.paddle_server]` in `config.toml`), logs to `data/logs/<id>.log`, reports state by port
(`running` / `starting` / `stopped`) and stops it by killing the process tree on that port, but only when it is ours or
its name matches (`owners`); it never kills a stranger on the port. For `rapid` the "service" is the loaded
models (`services.LocalOcr`, `rapid_local.preload` / `unload`; Stop frees their memory); they never load by themselves. Services whose URL is not on this PC cannot be started.
`GET /api/services`, `POST /api/services/<id>/start|stop`, `GET /api/services/<id>/logs`. The page polls state every
2 s; the health check is `/api/health`. Tests: `tests/test_services.py`.

### Tray (`scripts/tray.py`)

`scripts/server.py` is the one launcher (stop what listens on 8010, build the frontend if stale, start the venv's
Python directly, never `uv run`, which re-checks the venv on every start); `run.bat` and the tray use it. `run.bat` starts the server hidden (log in `data/logs/server.log`) and a pystray icon: open, copy phone link,
start with Windows (HKCU Run key), open log folder, restart, exit (which ends the whole server process tree). One tray
at a time (a named mutex); a second start just opens the app. The tooltip shows running, starting or stopped. It
mirrors the cuppa shell (`shared/shell.rs`).

## Frontend

React + Vite + TypeScript (`frontend/src`) with hash routing: `#/`, `#/unfiled`, `#/folder/<id>`,
`#/tag/<id>` (Library), `#/doc/<id>` (document) and `#/settings[/<section>]` (a left nav, one section per pane: services, languages, translation, reading, images, appearance; Translation and Reading show their helper's state and link to Services). `api.ts` holds all API calls and types.
Icons are Lucide (`lucide-react`). Each screen caps its width with `--page-max` (860px by default, 1440px
for the Library and the document screen).

- **Library** (`pages/Library.tsx`): a sidebar (`components/Sidebar.tsx`: folder tree and tags, a drawer
  below 800px) next to a grid of tiles (`DocCard`). A tile shows the cached preview of the first page, the
  title (2 lines), pages and date, a folder chip, tags and, on hover, a select box (a bulk bar appears
  when anything is selected). The sparkle and pencil buttons sit over the thumbnail. The footer is the
  three PDF buttons when the document is done, otherwise one next step ("Review & translate", "Add pages",
  "Open to retry"). The status badge shows only while queued, processing or failed.
- **Document** (`pages/DocPage.tsx`): three panels split by scope. **Pages** (thumbnail grid; "Add photos" and PDF lead on a PC,
  **Take photo** only on touch devices (`TOUCH`); files can be dropped on the column; the "..." menu has Sort with AI and Fix
  order; an amber triangle marks a page the OCR read poorly). **Page** (view switch **Crop / Preview / Translated / Compare**,
  remembered in `localscan_view`; the crop editor or the page; `PageTools`: colour, then icon buttons for edges, turn, move and
  delete, shown only in Crop and Preview; the pager has a page-number field). **Document** (`Organize`: a folder picker and a
  tag picker, both `Popover`s with search and create-from-typing; then `TranslatePanel`: honest status badge and progress bar
  from the page counts, the one filled button, page squares with a key, "Copy text", a "hard to read" note, the PDFs always shown
  and disabled until done, a "..." menu). The header has `EnginePills` (OCR engine and Ollama: green or red with a Start button,
  polling `/api/health`) and a "..." menu (copy all translated text, shortcuts, trash). The name and its AI sparkle live in the
  header. **Keyboard:** left/right pages, 1-4 views, T translate remaining, Z zoom, hold C to flash the original, ? lists them.
  The translated page zooms on click (`ZoomView`). Below 1000px the panels are tabs with a bottom bar. The editor sizes itself
  from its panel with container query units (`cqw`/`cqh`).
- **PDF buttons**: `PdfLinks` in `components/common.tsx` is the only place PDFs are offered: Original,
  Translated, Side by side. Each opens inline in a new tab (`/files/<kind>?inline=true`, `target="_blank"`
  with `rel="noopener"`); the browser's viewer does save and print. There are no download buttons and the
  labels never name a language. The stored kinds are `scan`, `translated` and `side_by_side`; the file
  names a viewer proposes come from `jobs.OUTPUTS`.

**Look and theming: the cuppa-ui kit decides colour only** (Tailwind v4 + Catppuccin, `frontend/ui/`, skill `cuppa:cuppa-ui`).
Colour comes from the kit: `var(--ctp-*)`, `--accent`, `--accent-solid`, `--accent-ink`, `--muted`, the `--green|red|yellow-ink` text colours, the flavors and the theme switcher; never raw hex. **Type, shape, scale, layout and motion are Local Scan's own**: the display font (Bricolage Grotesque, bundled), the radii (`--r-ctl|card|sheet`, `--r-paper`, which still follow the radius setting), pills, paper shadows, the viewfinder Scan button and every hover effect live in `src/app.css` (the "bold pass" section at the end), and the design skills (Impeccable, Emil, Jakub) decide them, see `DESIGN.md`. `ui/kit.css` + `ui/palette.css` are copies of the kit; do not edit them, override in `src/app.css` (imported by `main.tsx`, built by the `@tailwindcss/vite` plugin, so there is no separate CSS build). Kit classes (`btn`, `card`, `field`, `chip`, `badge`, `alert`, `seg`, `btn-grid`, `menu`, `modal`, `tabbar`/`tab`, `side-item`) are a starting point, not a rule: restyle them here when the design asks. Names in `app.css` avoid the kit's (`app-bar`, `page-thumb`, `doc-tabbar`).
- `public/theme.js` (copy of `ui/theme.js`) sets flavor, accent and radius before first paint from the kit's
  localStorage keys `ui-flavor`, `ui-accent`, `ui-radius`; `src/theme.ts` and `AppearancePicker.tsx` write those keys and
  call the kit's `applyTheme()`. Never add a second switcher. Text size is ours (`localscan_text`, a multiplier `--ts` on
  `<html>`; `app.css` scales the kit's px type scale with it). An old `localscan.theme` value is migrated once.
- `public/ui.js` (copy of `ui/ui.js`) gives `UI.confirm` / `UI.toast`; `components/kit.tsx` wraps them (`ask()`) and holds
  the React versions of what ui.js does only for static markup (`Seg`, `Select`, `Dialog`). Confirm every disruptive or
  hard-to-undo action with `ask()`, never `window.confirm`. When the kit is updated, re-run `init.mjs --force` and copy
  `ui/theme.js` and `ui/ui.js` to `public/`.
- Icons: `lucide-react` in the screens; `public/icons.svg` (built by `npm run icons` from `ui/icons.txt`) only feeds
  `UI.confirm` / `UI.toast`, so add a name there when a confirm uses a new icon.
- Motion: prefer transform and opacity, honor `prefers-reduced-motion`, and keep it interruptible; the durations and curve are ours (`var(--ease)` is the default curve).
- The QR code box carries the `latte` class so it stays scannable in every flavor.

## Data and caching

- **SQLite** at `data/localscan.db` (WAL), opened by `storage.init()` at startup. The schema lives in
  `backend/app/db/migrations/NNN_*.sql`, applied in order with `schema_version`; add a new file, never
  edit an applied one.
- **Files** live in the content-addressed blob store `data/blobs/<2 hex>/<sha256>.<ext>`
  (`db/blobs.py`), referenced from `pages.original_blob`, `pages.clean_blob`, `outputs.blob` and
  `previews.blob`. `storage.collect_garbage()` deletes unreferenced blobs, keeping anything younger than
  10 minutes, since an upload stores its blob a moment before its page row.
- `storage.py` keeps the old dict API (`load_doc`, `editing`, `list_docs`, `save_doc`, ...). A page refers
  to its photo by sha in `original` and its cleaned image in `clean`.
- **Caches:**
  - Each page's cleaned image and OCR are keyed by `jobs.clean_key` (SCAN_VERSION, original sha,
    corners, rotation, filter).
  - Translations go in the global `translation_cache` table, per paragraph (block), keyed by engine,
    model, prompt hash, languages and text. They are shared by every document, and `jobs.process` sends
    only paragraphs not seen before, so adding or re-cropping a page never re-translates the others.
    Never cache a failed block (`tests/test_translation_cache.py` guards this).
  - Rendered photos and previews go in the `previews` table (`api/documents._cached_jpeg`).
  - Changing filter or render code does **not** invalidate cached cleaned images: bump `SCAN_VERSION`.
- **Folders and tags** (`library.py`, `api/library.py`, migration `002`):
  - Folders form a tree through `parent_id`. Deleting a folder moves its documents and subfolders up to
    its parent; it never deletes documents. Moving a folder into its own subtree is rejected.
  - Tags are unique ignoring case (`COLLATE NOCASE`); creating an existing name returns that tag.
    Colours are Catppuccin accent names (`TAG_COLORS`).
  - `documents.folder_id` is written by `save_doc`, so `storage.editing()` round-trips keep it.
  - Tags are only changed through `library.set_tags` / `add_tag` / `remove_tag`.
  - The Library loads all documents and filters by view in the browser. Drag-and-drop carries document
    ids in the `application/x-localscan-docs` data type; the tile's link and image are
    `draggable={false}` so a drag starts on the tile, not on the image.
- **Trash** (migration `003`): deleting a document sets `documents.deleted_at` (`storage.trash_doc`); the
  pages and files stay. `list_docs` hides trashed documents unless `trashed=True`; folder and tag counts
  skip them. `#/trash` lists them with Restore, Delete forever and Empty trash, and `storage.init` purges
  anything trashed more than `TRASH_DAYS` (30) ago. Bulk actions: `delete` = to the trash, `restore`,
  `purge` = for good (only from the trash). Deleted pages (single delete, or removing sorted pages from the
  source) are kept too: `storage.trash_pages` stores them as a trashed document, which Restore turns
  into a separate document. Folders and tags are organisation, not content, and are deleted directly.
- **Moving pages** (`storage.move_pages` / `return_pages`, `POST /api/docs/<id>/move-pages` and `return-pages`):
  the right-click menu on a thumbnail (`ContextMenu.tsx`, picked pages via Ctrl/Cmd/Shift-click) moves the
  pages out of the document into a new one in a chosen folder. It is a real move (`UPDATE pages SET doc_id`,
  the one place a page changes document; `save_doc` never does), so ids, OCR and previews travel with the
  page. Undo puts the pages back at their old positions. The sort feature still COPIES pages instead.
- **Legacy data:** an old `data/docs/*/doc.json` tree is imported once on startup (`db/legacy.py`),
  then renamed to `data/docs.migrated-<timestamp>`.
- `data/` is gitignored and holds the user's real letters.

## Rules that are easy to get wrong

- **Every document mutation must go through `storage.editing(doc_id)`**, which loads, changes and saves
  in one `BEGIN IMMEDIATE` transaction (re-entrant per thread). Separate load/save calls caused a
  lost-update race that silently reset a user's crop. The worker writes only its own fields
  (`jobs._save`). On the client, `DocPage` sends page saves in order through one queue, and Translate
  waits for that queue.
- **In recursive React components, spread inherited props before the explicit ones.** The folder tree
  once rendered `<FolderRow folder={f} {...props} />` while `props` carried the parent's `folder`, so every
  child row rendered its parent again and recursed forever: nesting one folder froze the tab. Test
  nested data in the browser, since nothing else will catch it.
- **Port 8010**, not 8000: `~/Projects/Paddle/start_server.bat` (the user's separate OCR server) kills
  whatever listens on 8000.
- Bump `jobs.SCAN_VERSION` whenever the dewarp or filter code changes, or old documents keep their stale
  images.
- On Windows the dev servers' file watchers sometimes miss changes: Vite has served stale modules, and
  `uvicorn --reload` has kept old backend code (it served old PDF names after an edit). If a change
  doesn't show up, touch the file or restart the backend before debugging further.
- **Paddle lives in `paddle_ocr/`, never in the app's venv** (its OpenCV and CUDA wheels broke the app's once). PaddleOCR
  comes from GitHub `main`, pinned to a commit in `paddle_ocr/pyproject.toml` (bump the rev, then `uv sync` there). Paddle
  must be the cu129 build (RTX 5080, sm_120: cu126 returns garbage text), but with the **CUDA 12.6 runtime wheels**
  (cuBLAS 12.6.4.1, cuDNN 9.5.1) pinned in `paddle_ocr/pyproject.toml`. cuBLAS 12.9 picks AVX-512 code from CPUID and
  dies with "illegal instruction" (0xc000001d) while Windows hides AVX-512 (`IsProcessorFeaturePresent(41)` false:
  the hypervisor is on for Docker/WSL2 and VBS), taking the process down with no traceback. The ONNX CUDA provider and
  Ollama's AVX-512 CPU backend die the same way, which is why `rapid` uses DirectML. Ollama needs the same two fixes (`scripts/fix_ollama.py`, see Chat with documents).
  **Tested on this PC (RTX 5080, driver 13.4):** works = paddlepaddle-gpu 3.4.0 (cu129) with nvidia-cublas-cu12
  **12.6.4.1**, nvidia-cudnn-cu12 9.5.1.17, cuda-runtime 12.6.77, cufft 11.3.0.4, curand 10.3.7.77, cusolver 11.7.1.2,
  cusparse 12.5.4.2, nvjitlink 12.9.86. Crash = cuBLAS 12.8.3.14, 12.8.4.1, 12.8.5.5, 12.9.0.13, 12.9.1.4, 12.9.2.10,
  and cuBLAS 13.10 with the cu130 build. The driver is not the cause: the crash is CPU code inside cublasLt. An old `engine = "paddle_local"`
  setting falls back to `paddle_http`.
- OCR never starts by itself: start PaddleOCR or RapidOCR in Settings > Services. Every backend restart unloads
  RapidOCR's models and stops PaddleOCR (it is a child of the server), so start it again after a restart.
- cv2 is `opencv-python-headless` only. Never add a second OpenCV package (contrib, non-headless): they install into
  the same `cv2` folder and break each other.
- **Tests use synthetic letters only** ("Max Mustermann", "Musterstadt"). Never copy names, addresses,
  amounts or reference numbers from the user's real documents into tests or fixtures.
- External services: Ollama on `localhost:11434`. The model is picked in Settings; empty means the
  first installed model by name. The default translation model is `translategemma:4b` (3.3 GB, about twice as fast as qwen2.5:14b). It has its own prompt path
  in `translate/ollama.py` (`GEMMA_PROMPT`): TranslateGemma's official wording as ONE user message (it has no system role), one block
  per request, greedy decoding, plus one sentence to keep names, streets, cities and codes. A block's line count is checked (retry, then
  line by line). Measured on a synthetic set (`GEMMA_PROMPT` 49 of 49 checks; the JSON batch prompt 48 of 49; the plain official prompt
  45 of 49 since it translated a company name; putting the note after the text made it echo the note). Other models still use the JSON
  prompt. **AI naming and Sort with AI use `chat_model`** (`[translator.ollama] chat_model`, default qwen3.5:4b), because a
  translation-only model cannot do them. Translations are cached per model.

## Planned, not built yet

Decisions already made for the scan-manager roadmap (the plan itself lives outside the repo):

- **Full-text search:** an FTS5 table with `tokenize="trigram"`, so a fragment like *forderung* finds
  *Rückforderung* (German compounds). It covers the name, German text, English text and tags, ranks with
  bm25 and returns snippets. Keep it in sync after OCR or translation, rename, tag change and delete.
  `GET /api/search?q=&folder=&tag=`.
- **AI tags and folder:** suggested only when the user clicks (like AI naming), preferring existing
  tags, applied only by the user. Never automatic.
- **Ask your documents (RAG):** Ollama embeddings (model chosen later, candidates bge-m3 or
  qwen3-embedding), chunks of about 800 characters, brute-force cosine with numpy fused with FTS by
  reciprocal rank, and a streamed `/api/ask` answer that cites document and page.
- **Known gaps:** `GET /api/docs` returns every page's OCR `lines`, and the Library polls it every 3
  seconds; strip `lines` and `pdf_lines` from list responses before the archive gets large. Folders
  can only be nested by creating a subfolder, not by dragging.
