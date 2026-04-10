-- Track per-file progress during background generation/verification.
ALTER TABLE os_workflow_reviews ADD COLUMN progress_text TEXT;
