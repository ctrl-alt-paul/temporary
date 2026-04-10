-- Store the gateway session key so the UI can show the session dialog.
ALTER TABLE os_workflow_reviews ADD COLUMN session_key TEXT;
