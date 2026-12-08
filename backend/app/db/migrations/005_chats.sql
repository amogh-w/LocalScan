-- Saved chats: a conversation about a set of documents. The scope (document ids) is kept as JSON, since documents can come
-- and go and a chat should survive that; the screen simply skips documents that no longer exist.

CREATE TABLE chats (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    doc_ids TEXT NOT NULL,                          -- JSON [document id, ...]
    created REAL NOT NULL,
    updated REAL NOT NULL
);
CREATE INDEX chats_updated ON chats (updated DESC);

CREATE TABLE chat_messages (
    id INTEGER PRIMARY KEY,
    chat_id TEXT NOT NULL REFERENCES chats (id) ON DELETE CASCADE,
    role TEXT NOT NULL,                             -- user | assistant
    content TEXT NOT NULL,
    sources TEXT,                                   -- JSON [{doc_id, name, page}] of an answer drawn from excerpts
    created REAL NOT NULL
);
CREATE INDEX chat_messages_chat ON chat_messages (chat_id, id);
