-- Per-project model preference for review chat sessions.
-- Falls back to chat_model → default_model when null.
ALTER TABLE projects ADD COLUMN review_model TEXT;
