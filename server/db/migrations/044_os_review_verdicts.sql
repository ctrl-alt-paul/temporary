-- Stores verification verdicts alongside the review so refinements
-- can be merged into recommendations before Generate Changes.
ALTER TABLE os_workflow_reviews ADD COLUMN verdicts_json TEXT;
