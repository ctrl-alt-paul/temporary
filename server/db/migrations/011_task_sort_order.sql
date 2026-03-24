-- Add sort_order for sequential task execution.
-- Tasks within a project+stage are executed in sort_order ASC.

ALTER TABLE tasks ADD COLUMN sort_order INTEGER;

-- Backfill existing tasks with sort_order based on created_at within each project+stage
UPDATE tasks SET sort_order = (
  SELECT COUNT(*) FROM tasks t2 
  WHERE t2.project_id = tasks.project_id 
  AND t2.stage = tasks.stage 
  AND t2.created_at <= tasks.created_at 
  AND t2.id != tasks.id
);
