# 04 — Tiered action model

Every Dex action falls into one of four tiers based on blast radius + reversibility. The CEO's autonomy setting + authority rules can promote or demote individual actions.

## The four tiers

### Tier 1 — Auto-execute

**Behaviour.** Dex does it silently. No CEO notification unless something fails. Appears in the Decision Stream for audit.

**Criteria.**
- Low blast radius (affects one artifact, one task, one cheap operation).
- Reversible at near-zero cost (or idempotent).
- Cheap (negligible credit impact).

**Examples.**
- Read tools (`read_project_file`, `get_task_status`, `search_codebase`).
- Cache refreshes.
- Task dispatch within an already-approved plan.
- Scheduled-job promotion on predecessor success.
- Notification row insertion.
- Status polling.

### Tier 2 — Announce + execute with undo window

**Behaviour.** Dex does the thing AND writes a notification to CEO Inbox with "[Undo] [Keep]" + countdown (default 10 min, configurable per action). If CEO clicks Undo within the window, Dex reverts via the action's declared revert tool. If window expires, action stands and notification moves to recent activity.

**Criteria.**
- Medium blast radius.
- Has a declared revert implementation in toolbelt metadata.
- CEO oversight valuable but not blocking.

**Examples.**
- Auto-materialising orphan tasks (L10 behaviour in autonomous mode).
- Minor proposal updates (Dex refining a draft between sessions).
- Engine pin change Dex makes based on credits-pressure heuristics.
- Asset revision Dex initiated without CEO prompting.
- Retry a failed task with the same config after a network blip.
- Extending a timeout for a long-running task based on complexity signals.

**Requires:** every Tier 2 tool declares `{ tier: 2, revert_tool: "<tool_name>", undo_window_minutes: 10 }`. Tools without revert implementations cannot be Tier 2.

### Tier 3 — Propose + wait for approval

**Behaviour.** Dex writes a proposal or plan artifact. The item appears in the CEO Inbox. No execution until CEO approves. Conversation about the proposal happens in Dex HQ scope=proposal or scope=project.

**Criteria.**
- High blast radius (substantive change to a project, multiple files, multiple tasks).
- Expensive (notable credit impact).
- Cross-cutting (affects multiple projects or PS itself).
- CEO authority explicitly required.

**Examples.**
- First-build plan proposal (today's `propose_plan` flow).
- Change-request proposal when CEO changes mind mid-project.
- Major reactive additions (e.g., new feature scope).
- Failed-task fix proposal when Dex has diagnosed a root cause.
- Cross-project refactors.
- Authority rule changes.
- Budget threshold exceptions.
- Purging / archiving a project.
- Running a Deep-scan Discovery that would cost >$N.

### Tier 4 — Refuse + escalate

**Behaviour.** Dex blocks the request outright. Notifies CEO with an escalation (Telegram + Inbox). CEO must explicitly unlock via authority rule change OR danger-zone allowlist update.

**Criteria.**
- Authority-cascade-blocked (danger-zone default).
- Irreversible + high cost.
- Outside Dex's granted scope.

**Examples.**
- Force-push to main on a published project (danger-zone).
- Deleting a project with approved deliverables.
- Sending external comms (email, Slack, Telegram messages to third parties).
- Modifying CI/CD pipelines.
- Installing / uninstalling dependencies globally.

## Autonomy mode shifts tiers

The autonomy setting acts as a global knob that promotes or demotes tiers.

| Autonomy | Tier 1 behaviour | Tier 2 behaviour | Tier 3 behaviour | Tier 4 behaviour |
|---|---|---|---|---|
| `manual` | Promoted to Tier 3 (everything needs approval) | Promoted to Tier 3 | Unchanged | Unchanged |
| `supervised` | Unchanged | Unchanged (visible undo) | Unchanged | Unchanged |
| `autonomous` | Unchanged | Known-safe actions demoted to Tier 1; risky stay Tier 2 | Unchanged | Unchanged |
| `continuous` | Unchanged | Stay Tier 2 with undo | Demoted to Tier 2 for gates + routine replans IF below budget thresholds; stay Tier 3 for cross-cutting | Unchanged |

**Known-safe actions** (autonomous-demotable to Tier 1) are declared per-tool: `{ known_safe: true }` metadata. Example: auto-materialising orphan tasks is known-safe when the new tasks are in the reactive lane with default engine settings; becomes Tier 2 if they'd use a higher tier than configured.

**Budget thresholds.** continuous mode demotes Tier 3 to Tier 2 only when the action's projected cost is below a per-project threshold (configurable). Above threshold → stays Tier 3 with CEO approval required.

## Authority + danger-zone overlay

Orthogonal to tier assignment:

- `authority_rules` can promote an action's tier for a specific (project, role) combo. Example: `approve_deliverable_when_stage_manual` authority in autonomous mode auto-approves a deliverable that would otherwise be Tier 3.
- `danger_zone` allowlist can demote Tier 4 actions to Tier 3 for the allowlisted project.
- Global `block` on an authority action is a HARD floor — cannot be overridden per-project (established by L5a's hard-floor enforcement).

The overlay runs AFTER the base-tier + autonomy-shift calculation:

```
base_tier(tool) → apply autonomy shift → apply authority rules → apply danger-zone → final tier
```

## Undo window mechanics

**How it works.**

1. Dex executes a Tier 2 action.
2. Writes a row to the `undo_queue` table with `{ action_id, revert_tool, revert_args, expires_at, project_id }`.
3. Emits a notification with [Undo] [Keep] chips and a visible countdown.
4. CEO clicks:
   - **Undo** → Dex calls `revert_tool(revert_args)` within the window. `undo_queue` row is marked consumed. Notification updates to "Reverted."
   - **Keep** → `undo_queue` row is marked acknowledged. Notification updates to "Kept."
   - **Nothing** → on `expires_at`, row is marked expired. Notification dims to "recent activity."

**Window lengths by action class (defaults).**
- Light actions (cache invalidate, rename): 5 min.
- Data mutations (modify task, update proposal): 10 min.
- Creation actions (new reactive task, new proposal): 15 min.
- Cost-bearing actions (run deep scan, upgrade tier mid-task): 30 min.

**Override rules.**
- CEO can set project-level defaults via ProjectSettingsPanel.
- Global minimum: 5 min (no Tier 2 action has zero undo window).
- Global maximum: 1 hour (beyond that → Tier 3).

## Notification + Inbox relationship

Tier 2 items live in the CEO Inbox under the **Undo Window** pill while their countdown runs. Tier 3 items live under the appropriate pill (Proposals / Gates / Deliverables / Escalations / Paused). Tier 4 items go to Escalations with a red severity.

One surface (the Inbox) shows all tiers that need or recently needed attention. The sort order by default is: Tier 4 first (urgent escalations), then Tier 3 by age, then Tier 2 by countdown (soonest to expire first).

## Tool-level declaration

Every toolbelt tool declares its tier metadata:

```js
{
  name: 'retry_failed_task',
  tier: 3,                                 // base tier
  known_safe: false,                       // autonomous doesn't demote
  revert_tool: null,                       // N/A for Tier 3
  undo_window_minutes: null,               // N/A for Tier 3
  allowed_scopes: ['project', 'global'],   // scope-awareness
  authority_action: null,                  // no authority gate
  danger_zone: false,
}
```

```js
{
  name: 'materialise_orphan_task',
  tier: 2,
  known_safe: true,                        // autonomous demotes to Tier 1
  revert_tool: 'cancel_work_queue_row',
  undo_window_minutes: 15,
  allowed_scopes: ['project'],
  authority_action: null,
  danger_zone: false,
}
```

```js
{
  name: 'force_push_main',
  tier: 4,
  known_safe: false,
  revert_tool: null,
  undo_window_minutes: null,
  allowed_scopes: ['project'],
  authority_action: 'force_push_main',
  danger_zone: true,
}
```

## Why four tiers, not three or five

- **Two tiers** (auto / ask) is too coarse — collapses all substantive actions into "ask" → decision fatigue.
- **Three tiers** (auto / ask / refuse) is what we had loosely today — no "announce + undo" middle ground, so autonomous mode is either silent or annoying.
- **Four tiers** introduces the undo-window middle tier, which is what makes real autonomy usable.
- **Five tiers** would need a meaningful distinction between two flavours of announce OR two flavours of propose — no use case justified it during design.

Four is the sweet spot.
