# 10c — Dex Settings Page

**Route:** `/dex/settings`
**Access:** Gear icon in Dex HQ pulse strip + link from global `/settings` page.

---

## 1. Page structure

Tabbed layout using existing `Tabs` component (`src/components/ui/Tabs.tsx`). 10 tabs rendered as a vertical sidebar on desktop, horizontal scroll on mobile.

**File:** `src/features/dex/DexSettingsPage.tsx`

Each tab is a separate component in `src/features/dex/settings/`:

```
features/dex/settings/
  GeneralTab.tsx
  AgentsTab.tsx
  DangerZoneTab.tsx
  BudgetTab.tsx
  NotificationsTab.tsx
  EscalationTab.tsx
  HeartbeatTab.tsx
  MemoryTab.tsx
  PersonalityTab.tsx
  PersonaPromptTab.tsx
```

---

## 2. Tab specifications

### General
- Default autonomy mode: `<Select>` with manual/supervised/autonomous/continuous
- Global concurrency cap: `<Input type="number">` (1–20)
- Default timezone: `<Select>` with common timezones (seed list, allow custom)
- Session summarisation threshold: `<Input type="number">` with "tokens" label

### Agents
- **Dex HQ Chat section** (top): engine `<Select>` (openclaw/claude-code/codex/cursor) + model `<Select>` (populated via `getEngineModels()` for CLI engines, `listModels()` for openclaw). Global CLI project path: `<Input>` (shown when engine is CLI).
- **Sub-agent cards** (below): one expandable card per agent (dex, rift, nova, knox, stitch, stride, echo). Each card shows:
  - Name + `<ToggleSwitch>` for enabled
  - Max parallel sessions: `<Input type="number">` (1–10)
  - Tier ladder: editable table with 3 rows (T1/T2/T3). Each row: engine `<Select>` + model `<Select>` (dynamic per engine via `getEngineModels()`).
  - Task-type caps: key-value editor. Key = task type string, value = max tier (1/2/3). Add/remove rows.
- Data source: `GET /api/dex/agents` + `PATCH /api/dex/agents/:key`

### Danger Zone
- Toggle grid: one row per tool that supports danger-zone gating. Column 1 = tool name + description. Column 2 = toggle (autonomous allowed vs requires approval).
- Per-project overrides section: select a project, then show same toggle grid scoped to that project.
- Data source: `dex_settings['danger_zone_allowlist']` — the existing JSON shape `{ global: {...}, projects: {...}, never_allowlistable: [...] }`.
- Tools marked `never_allowlistable` shown as disabled toggles with explanation.

### Budget
- Budget gates table: one row per gate from `dex_budget_gates`. Columns: scope, project, dimension, period, limit, warn %, throttle %, stop %, enabled toggle.
- Add/edit/delete gates via `FormDialog`.
- Bootstrap days: `<Input type="number">`
- Credits snapshot cadence: `<Input type="number">` with "minutes" label
- Data source: `GET /api/dex/read/budget-gates` + toolbelt `set_budget_gate` / `delete_budget_gate`

### Notifications
- Telegram chat ID: `<Input>` (with "Test" button that sends a test message)
- PS public URL: `<Input>` (for deep-link generation)
- Daily digest time: cron time picker (hour + minute, timezone-aware)
- Per-event channel routing: table. Rows = event types (from dispatcher's ~50-type map, spec 06 §5). Columns = app toggle, telegram toggle, chat toggle.
- Quiet hours: time range picker (start + end) + critical override toggle
- Bundle window: `<Input type="number">` minutes
- Poll cadences: two number inputs (unread count seconds, full list seconds)
- Data source: `notification_preferences` table + `dex_settings` keys

### Escalation Routing
- Three sections: Hard / Soft / Info. Each has checkbox group for channels: pulse, approval, telegram, chat.
- Data source: `dex_settings['escalation_routing']`

### Heartbeat
- Three number inputs: event poll (seconds), stall scan (minutes), monitor reconcile (minutes)
- Data source: `dex_settings` keys

### Memory
- Ledger retention: `<Input type="number">` days
- Notes compaction cadence: `<Input type="number">` hours
- "Compact Now" button: calls toolbelt `compact_notes` tool
- Data source: `dex_settings` keys

### Personality
- Three `<Select>` dropdowns: tone (formal/casual/neutral), verbosity (terse/normal/detailed), proactive (quiet/normal/chatty)
- Data source: `dex_settings` keys

### Persona Prompt
- Full-height `<Textarea>` with the persona prompt text
- "Save" button writes to `dex_settings['persona_prompt']` and appends to `dex_settings['persona_prompt_history']` (JSON array of `{ text, saved_at }`)
- "Reset to Default" button restores shipped default
- Word count + token estimate display
- **Version history:** dropdown showing previous versions (from `persona_prompt_history`). Select a version to preview; click "Restore" to revert to it. This replaces the git-based revert mechanism from spec §3.4 — simpler, no external dependency.

---

## 3. Save behaviour

Each tab has its own Save button (not a global save). On save, the tab calls `PUT /api/dex/settings/:key` for each changed setting. Toast on success/error. Agent config changes use `PATCH /api/dex/agents/:key`.

---

## 4. Per-project overrides (spec §9.2)

Existing project settings dialog gets a new "Dex" section (tab or expandable panel). Contains:
- Autonomy mode override: `<Select>` (inherits global / manual / supervised / autonomous / continuous)
- Max concurrent sub-agents: `<Input type="number">`
- Danger zone overrides: toggle grid (same as DangerZone tab but scoped to this project)
- Telegram routing: subscription level `<Select>` (normal / important / all / muted)

**File:** `src/features/project/ProjectDexSettings.tsx` — rendered inside the existing project settings dialog.

Data source: `projects.dex_autonomy_mode` column (existing) + `notification_preferences` with scope=project + `danger_zone_allowlist.projects[projectId]`.

_Last updated: 2026-04-16_
