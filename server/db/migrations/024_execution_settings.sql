-- Execution settings on projects (timeout + auto-retry)
ALTER TABLE projects ADD COLUMN timeout_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN timeout_minutes INTEGER NOT NULL DEFAULT 15;
ALTER TABLE projects ADD COLUMN auto_retry_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN auto_retry_max INTEGER NOT NULL DEFAULT 2;
