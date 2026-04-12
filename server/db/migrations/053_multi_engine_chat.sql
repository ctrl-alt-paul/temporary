-- Multi-engine support for Ideas Lab, Project Chat, and Project Review.
-- Each surface can use OC Gateway, Claude Code, Codex CLI, or Cursor CLI.

-- Ideas: engine + model per idea
ALTER TABLE ideas ADD COLUMN chat_engine TEXT DEFAULT 'openclaw';
ALTER TABLE ideas ADD COLUMN chat_model TEXT;

-- Projects: chat engine (Project Chat) and review engine (Review sessions)
-- chat_model and review_model columns already exist.
ALTER TABLE projects ADD COLUMN chat_engine TEXT DEFAULT 'claude-code';
ALTER TABLE projects ADD COLUMN review_engine TEXT DEFAULT 'claude-code';
