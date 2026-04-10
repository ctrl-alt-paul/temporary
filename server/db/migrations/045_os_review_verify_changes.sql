-- Persists the verify-changes results (Step 4) alongside the review.
ALTER TABLE os_workflow_reviews ADD COLUMN verify_changes_json TEXT;
