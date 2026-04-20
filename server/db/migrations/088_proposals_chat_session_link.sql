-- Slice 05.6 — proposals.chat_session_id stores the project-chat session
-- created when a proposal is approved to project_chat. Lets the Proposals
-- UI deep-link back to the exact conversation from an approved proposal
-- card / detail. Fixes the §10 §7 round-trip loop: backend now writes the
-- welcome into a dedicated session (not session_id=NULL), and the proposal
-- remembers which session received it.

ALTER TABLE proposals ADD COLUMN chat_session_id TEXT;

INSERT OR IGNORE INTO audit_log (id, event_type, entity_type, entity_id, message, metadata_json, created_at)
VALUES (
  'mig-088-proposals-chat-session-link',
  'SERVICE_CONFIG_UPDATED',
  'schema',
  'migration_088',
  'Added proposals.chat_session_id for round-trip deep-link from approved proposal to its project-chat session.',
  json_object('migration', '088_proposals_chat_session_link'),
  datetime('now')
);
