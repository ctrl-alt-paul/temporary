-- Add ports JSON column for multiple port support.
-- Stores array of {label, port} objects. The existing `port` column remains as primary port shortcut.

ALTER TABLE projects ADD COLUMN ports TEXT DEFAULT '[]';

-- Backfill Mission Control with both ports
UPDATE projects SET ports = '[{"label":"UI","port":9090},{"label":"Proxy","port":9091}]'
WHERE id = 'project-mission-control';
