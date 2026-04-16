-- Phase C 09g — seed the daily digest job.
-- Runs at 07:00 AEST (21:00 UTC) daily via the unified scheduler.
-- Uses MiniMax M2.7 (cheap). Telegram + dashboard delivery.
-- The prompt queries notifications from the last 24h and summarises.
-- Spec: docs/dex/09g-digest.md

INSERT OR IGNORE INTO work_queue (
  id, type, title, description, schedule_type, cron_expression, timezone,
  status, priority, estimated_duration_min, model_override, notify_on_complete
) VALUES (
  'dex-daily-digest-seed',
  'general',
  'Dex Daily Digest',
  'Compile a daily digest of the last 24 hours for the CEO:

1. Completed tasks — count + notable ones + total cost
2. Failed tasks — count + top error
3. Proposals filed by Dex scans or manually
4. Budget pressure changes (any severity transitions)
5. Approvals resolved + still pending
6. If autonomous/continuous mode was active: Dex overnight highlights
   (query: actor=dex or sub-agent:* with severity warn/danger)

Keep it concise. Use emoji for quick scanning. Under 500 words.
Format as a Telegram-friendly markdown message.',
  'recurring',
  '0 21 * * *',
  'Australia/Brisbane',
  'scheduled',
  'low',
  5,
  'minimax/MiniMax-M2.7',
  'both'
);

-- Also add telegram_chat_id + ps_public_url to dex_settings if not present
INSERT OR IGNORE INTO dex_settings (key, value_json)
VALUES ('telegram_chat_id', '"6869966788"');

INSERT OR IGNORE INTO dex_settings (key, value_json)
VALUES ('ps_public_url', '"https://openclaw-linux-gui.tail14d082.ts.net:9090"');
