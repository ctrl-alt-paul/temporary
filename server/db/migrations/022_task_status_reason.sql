-- Store block/failure reasons directly on the task for CEO visibility
ALTER TABLE tasks ADD COLUMN status_reason TEXT;
