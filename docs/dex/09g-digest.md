# 09g — Daily Digest

**Scope:** A scheduled job that compiles a summary of the last 24h into a digest notification, delivered via Telegram + app.

---

## 1. Schedule

Cron: `0 21 * * *` (07:00 AEST = 21:00 UTC). Configurable via `dex_settings['digest_time_utc']`.

Implementation: a `general` work_queue job auto-created on first boot (seed). Recurring. Uses `minimax/MiniMax-M2.7` (cheap). `notify_on_complete: 'both'`.

## 2. Content

The digest prompt queries last 24h of notifications and summarises:

```
Compile a daily digest of the last 24 hours:
1. Completed tasks (count + notable ones) + total cost
2. Failed tasks (count + top error if any)
3. Proposals filed (by Dex scans or manual)
4. Budget pressure changes (any severity transitions)
5. Approvals resolved + still pending
6. Dex overnight highlights (if autonomous/continuous mode was active)
Keep it concise. Use emoji for quick scanning. Under 500 words.
```

## 3. Delivery

1. LLM produces the digest text.
2. Scheduler's standard delivery path fires: Telegram via `openclaw message send` + dashboard notification.
3. Also: dispatcher creates a `system.daily_digest` notification row so it appears in the notification center.

## 4. "Overnight highlights" criteria

When autonomous or continuous mode was active overnight, the digest includes Dex's autonomous actions beyond routine. Selection: query ledger for `actor='dex' OR actor LIKE 'sub-agent:%'` + `created_at > digest_window_start` + `severity IN ('warn','danger')`. These are the non-trivial decisions Dex made without CEO input — proposals filed, tiers downgraded, tasks retried, monitors fired. Listed as a separate section in the digest with action links.

## 5. Out of scope

- Multi-project digest segmentation (one digest covers all projects).
- Historical digest re-generation.
- Custom digest templates per project.
