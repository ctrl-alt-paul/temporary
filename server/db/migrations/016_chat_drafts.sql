-- Chat draft persistence — saves unsent text in message boxes
-- Keyed by a context identifier (session key for Chat, idea ID for Ideas Lab)
CREATE TABLE IF NOT EXISTS chat_drafts (
  context_key TEXT PRIMARY KEY,
  draft_text TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
