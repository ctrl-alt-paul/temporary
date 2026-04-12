-- Add session_type to project_chat_sessions so review sessions are
-- distinguishable from general chat sessions. The chat page uses this
-- to select the right system prompt and hide the canvas panel.
ALTER TABLE project_chat_sessions ADD COLUMN session_type TEXT NOT NULL DEFAULT 'chat';
ALTER TABLE project_chat_sessions ADD COLUMN task_id TEXT;

CREATE INDEX IF NOT EXISTS idx_pcs_session_type ON project_chat_sessions(project_id, session_type, status);
