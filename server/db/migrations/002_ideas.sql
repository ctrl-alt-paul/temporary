-- Ideas: Ideas Lab entries (each idea has a conversation + canvas)
CREATE TABLE IF NOT EXISTS ideas (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'exploring',
  summary TEXT,
  project_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  archived_at TEXT,
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL
);

-- Idea messages: conversation history for each idea
CREATE TABLE IF NOT EXISTS idea_messages (
  id TEXT PRIMARY KEY,
  idea_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  meta_json TEXT,
  FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE
);

-- Canvas items: structured extractions from conversation
CREATE TABLE IF NOT EXISTS canvas_items (
  id TEXT PRIMARY KEY,
  idea_id TEXT NOT NULL,
  section TEXT NOT NULL,
  content TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  priority TEXT,
  severity TEXT,
  blocking INTEGER DEFAULT 0,
  rationale TEXT,
  source_message_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (idea_id) REFERENCES ideas(id) ON DELETE CASCADE,
  FOREIGN KEY (source_message_id) REFERENCES idea_messages(id) ON DELETE SET NULL
);

-- Index for fast canvas lookup by idea
CREATE INDEX IF NOT EXISTS idx_canvas_items_idea ON canvas_items(idea_id, section);
CREATE INDEX IF NOT EXISTS idx_idea_messages_idea ON idea_messages(idea_id);
