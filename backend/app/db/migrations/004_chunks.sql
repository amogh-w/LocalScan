-- Search index for chatting with documents: each page's text in chunks of about 800 characters, with an embedding
-- (for meaning) and a trigram full-text index (for exact fragments such as "forderung" in "Rueckforderung").
-- Chunks belong to a page, so deleting a page or document removes them; moving or reordering pages needs no update.

CREATE TABLE indexed_pages (
    page_id TEXT PRIMARY KEY REFERENCES pages (id) ON DELETE CASCADE,
    hash TEXT NOT NULL                              -- of the text, the document name and the embedding model
);

CREATE TABLE chunks (
    id INTEGER PRIMARY KEY,
    page_id TEXT NOT NULL REFERENCES indexed_pages (page_id) ON DELETE CASCADE,
    lang TEXT NOT NULL,                             -- en (the translation) | src (the text as read)
    text TEXT NOT NULL,
    embedding BLOB                                  -- float32, unit length; NULL when the embedder was not available
);
CREATE INDEX chunks_page ON chunks (page_id);

CREATE VIRTUAL TABLE chunks_fts USING fts5(text, content = 'chunks', content_rowid = 'id', tokenize = 'trigram');
CREATE TRIGGER chunks_ai AFTER INSERT ON chunks BEGIN
    INSERT INTO chunks_fts (rowid, text) VALUES (new.id, new.text);
END;
CREATE TRIGGER chunks_ad AFTER DELETE ON chunks BEGIN
    INSERT INTO chunks_fts (chunks_fts, rowid, text) VALUES ('delete', old.id, old.text);
END;
