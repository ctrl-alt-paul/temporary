-- Stores feedback from verification failures so the generate step
-- can re-run with the issues as additional context.
ALTER TABLE os_workflow_reviews ADD COLUMN feedback_json TEXT;
ALTER TABLE os_workflow_reviews ADD COLUMN iteration INTEGER NOT NULL DEFAULT 0;
