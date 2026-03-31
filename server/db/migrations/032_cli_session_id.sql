-- Add cli_session_id to project_chat_sessions for Claude CLI --resume support.
-- Stores the Claude CLI session identifier so multi-turn conversations persist.

ALTER TABLE project_chat_sessions ADD COLUMN cli_session_id TEXT;
