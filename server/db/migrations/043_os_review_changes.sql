-- Persists generated change proposals alongside the review so
-- they survive page navigation and can be approved later.
ALTER TABLE os_workflow_reviews ADD COLUMN changes_json TEXT;
