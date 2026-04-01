-- Add applied_at to track when canvas items were applied (replaces hard delete)
ALTER TABLE project_chat_canvas ADD COLUMN applied_at TEXT DEFAULT NULL;
