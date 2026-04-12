-- CLI session ID for Ideas Lab — enables --resume for multi-turn CLI chat.
ALTER TABLE ideas ADD COLUMN cli_session_id TEXT;
