-- How badly a page was read: the share of its OCR lines the engine was unsure of (0 to 1). Search leaves out meaning-only
-- matches on garbled pages. NULL = not measured yet; the indexer fills it in without embedding the page again.
ALTER TABLE indexed_pages ADD COLUMN unsure REAL;
