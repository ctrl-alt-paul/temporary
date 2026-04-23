# 06 — Visibility views on project detail page

Six targeted views. Each answers a specific question CEO actually asks. Visibility is decision-support-first, not at-a-glance-pretty.

## View 1 — Overview

**Question answered.** "Where is this project and what's happening right now?"

**Layout.**

- **Header row.** Current stage + autonomy mode + credits used / budget headroom (with colour-coded bar) + last-activity timestamp.
- **Stage ladder** (horizontal). Spec → Design → Build → Test → Launch → Maintain → Grow. Current stage highlighted. Completed stages shown with checkmarks. Future stages dimmed.
- **Pipeline lane panel** (left side, or top for mobile). Tasks in the current plan, grouped by stage, with status icons. Currently running task prominently highlighted with specialist name + elapsed time + estimated remaining.
- **Reactive queue panel** (right side, or bottom). Kanban columns: Queued / Running / Paused / Done. Each card: task title + source (review / proposal / fix / CEO-request) + age + priority.

**When maintain/grow stage.** Pipeline lane panel hidden; reactive queue takes full width.

**Interactions.**
- Click a task card → expand inline with details (attempts, engine, last log) OR open scope=project in Dex HQ focused on that task.
- Click specialist name → filter Decision Stream to that specialist.
- Click stage ladder entry → jump to Decision Stream filtered to that stage.

**Decision this drives.** "Is this project progressing? What's stuck? Where should my attention go?"

## View 2 — Decision Stream

**Question answered.** "What has Dex decided for this project, and why?"

**Layout.**

Chronological list of Dex decisions. Filtered by: stage / specialist / decision type / severity / date range. Most recent first.

Each row:
- Timestamp (relative + absolute on hover)
- Decision type icon (engine-pin / retry-config / gate-advance / proposal-filed / fix-applied / etc.)
- One-line summary
- Severity / tier badge (T1 / T2 / T3 / T4)
- Expandable detail:
  - What was decided
  - What alternatives were considered
  - Why this one was picked (rationale text)
  - What signals drove it (list)
  - Link to audit row OR linked task / proposal

**Grouping toggle.** Switch between chronological / by-stage / by-specialist.

**Interactions.**
- Click a row → detail expands with full rationale + jump-to-conversation link.
- "Why?" button on any row → opens Dex HQ scope=project with "explain decision X" pre-loaded.
- Export button → markdown export of recent stream for sharing.

**Decision this drives.** "Do I trust what Dex is doing? Is there a decision I want to override or revisit?"

**Why this is first-class.** CEO stated need: "I would need visibility too so I know what dex has decided etc." The Decision Stream is the surface that satisfies this.

## View 3 — Engine Allocation

**Question answered.** "What engine is being used where, and is this burning my credits efficiently?"

**Layout.**

- **Cost summary row.** This project's spend last 7 days / 30 days / total. Comparison to budget.
- **Per-stage table.**
  - Stage name
  - Pinned engine + model (if any)
  - Default engine + model (from dex_settings + resolver)
  - Rationale (inline; hover for full text from Decision Stream)
  - Cost this project — sum of attempt costs at that stage
  - Click row → open engine-selection dialog (Tier 2 or Tier 3 change, depending on policy).
- **Per-task engine allocation** (collapsible section for power users). Task-level engine pins + reasons.

**Budget headroom indicator.** Per-provider (openclaw, claude-code, codex, cursor). Shows credits remaining this period. Red if approaching threshold.

**Interactions.**
- Click pin → modal to change (Tier 2 for reactive-stage pins, Tier 3 for pipeline-stage pins).
- Click cost value → breakdown modal showing individual attempts.
- "Suggest cheaper allocation" button → Dex analyses and produces a proposal.

**Decision this drives.** "Pin a cheaper engine for this stage on this project to save credits for project Y."

## View 4 — Deliverables & Reports

**Question answered.** "What has this project produced, and is it any good?"

**Layout.**

- **Tabs at the top.** Deliverables / Reports (stage reports + completion report + QA reports) / Reviews.
- **Deliverables section.** Grouped by stage. Each deliverable row: title + task it belongs to + created date + approval state + preview thumbnail (if applicable — wireframes, images).
- **Reports section.** List of all report files (from `docs/reports/`, `docs/qa/round-*.md`, `docs/smoke-reports/`). Click → inline markdown render (today's L7 behaviour — already implemented).
- **Reviews section.** Review threads with specialists, filterable by stage. Click → open in scope=project as loaded context.

**Interactions.**
- Click a deliverable → inline expand with full content (or download link for binary).
- Click a report → inline markdown render with table-of-contents sidebar.
- "Request a review" button → triggers `review_project(project_id)` in Dex HQ.

**Decision this drives.** "Is this project's output meeting my quality bar?"

## View 5 — Proposals

**Question answered.** "What has been proposed for this project over time, and what's the state of each?"

**Layout.**

- **Pills at top.** Pending / Approved / In-progress / Merged / Shelved / Rejected. Counts per state.
- **Proposal list.** Each row: proposal title + kind (feature / change_request / fix / ps_improvement) + source (Discover / Review / CEO / Audit) + state + created date + last activity.
- **Proposal detail on click.** Opens scope=proposal in Dex HQ (inline in a sidebar if space allows, full-screen if narrow).

**Interactions.**
- Filter by source, date range, kind.
- "New proposal" button → scope=project conversation with a `propose_X` draft template.
- Bulk actions (approved power-user flow): shelve all old Discover proposals over 30 days without activity.

**Decision this drives.** "What should we work on next for this project?"

## View 6 — Assets (L13 future — placeholder in initial impl)

**Question answered.** "What assets (logos, banners, sprites, images) exist for this project, and which need attention?"

**Layout (planned, not live until L13 ships).**

- **Gallery.** Thumbnail grid of generated assets. Each: preview + title + generated-by prompt + state (pending-review / approved / rejected / needs-revision).
- **Detail panel on click.** Full preview + prompt + revision history + approve/revise/reject chips.
- **"Request new asset" button** → scope=project conversation with `generate_asset` tool.

**Until L13 ships.** Tab shows "Coming soon — L13 asset generation domain" placeholder with a link to the L13 memory entry.

**Decision this drives.** "Approve these assets for use in the project OR request revision."

## What's deliberately NOT a view

Rejected visibility surfaces:

- **"All tasks table."** Redundant with Overview's pipeline + reactive panels. Pushing everything into one giant table is a regression from focused views.
- **"Activity feed."** Already handled by Decision Stream (decisions) + CEO Inbox (attention-requiring items). A raw activity feed would duplicate both.
- **"Settings."** Not a view — it's the ProjectSettingsPanel modal, launched from the gear icon in the page header.
- **"Specialists."** Specialists are agents Dex manages internally. CEO doesn't need a specialist directory per project.
- **"Team."** Today's PS is one-human (CEO) + one-orchestrator (Dex) + specialists. No team surface needed.

## Cross-view primitives

Available regardless of which tab is active:

- **Settings gear** (header) → ProjectSettingsPanel modal.
- **"Chat about this project" button** (header) → Dex HQ scope=project.
- **Autonomy mode badge** (header) → click to open autonomy popover.
- **Meta badge** (for PS / meta projects) → always visible in header.

## Mobile considerations

Each view is designed to work on narrow screens:

- Overview: pipeline lane + reactive queue stack vertically on mobile.
- Decision Stream: rows collapse to timestamp + type-icon + summary; tap to expand.
- Engine Allocation: per-stage table becomes cards.
- Deliverables: list-only on mobile; click to see full content.
- Proposals: list with compact rows.
- Assets: single-column gallery.

Design tokens + responsive breakpoints per `docs/project-studio/design-system.md`.
