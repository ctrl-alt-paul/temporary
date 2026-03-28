-- Migration 019: Add archived_at to task_deliverables for soft-delete on task reset
ALTER TABLE task_deliverables ADD COLUMN archived_at TEXT;
