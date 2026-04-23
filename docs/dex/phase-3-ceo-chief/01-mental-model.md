# 01 — Mental model

## The framing

**PS is a conversation with Dex. Visibility surfaces show what's happening and what Dex has decided. A short defensible set of high-frequency controls exists as direct shortcuts — but every one of them has a matching Dex tool.**

This is **Framing B-prime**. It sharpens the loose "conversation-first" intuition into an enforceable architectural rule.

## Three layers, in order of how CEO drives work

### Layer 1 — Conversation (primary)

Dex HQ with scope filters. All create / update / delete flows through Dex. Inline action chips in chat for frequent approvals (gate, proposal, deliverable). Canvas is a conversation primitive available in any scope.

**CEO talks to Dex the way a CEO talks to a Chief of Staff.** Not by filling forms. Not by navigating to specialised pages. Just saying what they want and seeing what happens.

### Layer 2 — Visibility (secondary)

Project detail pages, dashboards, calendar, proposals tab on a project, ideas summary. **Read-mostly.** CEO scans, judges, clicks through. Every row on every dashboard is a deep-link that drops CEO into conversation with the right scope pre-selected. Dashboards are gateways, not destinations.

**Critical constraint.** Visibility isn't "show everything pretty." Every view must answer a specific question CEO actually asks, that changes a decision they're about to make. If a view doesn't drive a decision, it doesn't exist.

### Layer 3 — Direct controls (tertiary, matched to tools)

A small list of high-frequency operational actions has direct UI surfaces AND corresponding Dex tools. Examples:

- Engine pin override (quick-switch control + `pin_engine` tool)
- Notifications preferences (pill in ProjectSettingsPanel + `set_notification_pref` tool)
- GitHub operations (dedicated dialog + `github_create_repo`, `github_create_pr`, `github_push`, `github_merge` tools)
- Autonomy mode toggle (panel control + `set_autonomy_mode` tool)

**Enforcement rule.** For every direct-control UI element, there must be a corresponding Dex tool. The test: can Dex do this without the CEO using the UI? If no → either build the tool or drop the UI control. Dex must never say "you'll need to go to settings for that."

## What we said no to — explicitly

Strategic design calls matter. These were rejected during design:

**No to "remove the project detail page entirely."** CEO needs a visual dashboard for complex projects. Removing it would force all state-reading through chat, which is wrong for visual/at-a-glance use.

**No to "each chat type stays on its own page."** Today's fragmentation (Dex HQ chat, Project Chat, Project Review, Ideas Lab) is the core problem. They collapse into one Dex HQ with scope filters.

**No to "six scopes or more."** Adding Review / Deliverable / Task / Specialist as first-class scopes fragments the mental model. Those are entities shown in scope=project, not scopes themselves.

**No to "all tools available everywhere."** Scope-aware tool availability prevents "I accidentally ran market research on the wrong project" errors.

**No to "plan mode for every action."** Overusing plan mode defeats autonomy. The four-tier action model (see `04-tiered-actions.md`) shifts actions up/down tiers based on blast radius + reversibility + autonomy setting.

**No to "remove the pipeline model."** First-build still flows through spec → design → build → test → launch → maintain with predecessor + stage gates. What's added is a **reactive lane** alongside the pipeline for work that doesn't fit the linear model. Both lanes coexist.

**No to "templates before orphan materialisation."** L10 (orphan materialisation) must ship first — every new task-creation pattern depends on it. Templates without L10 = more orphans.

**No to "continuous auto-improve before proposals are clean."** Today proposal → approve → "opens in project chat" is a dead path. Auto-generating proposals into a broken pipeline = abandoned proposals. Fix the proposal system first (L11 + L12).

**No to "build v1 then v2."** CEO's direction: build it right the first time, no incremental half-baked shipping. Phase 0 design is thorough; Phase B implementation follows it faithfully.

## Quality bar

The system must handle **complex, high-structure projects**. Not just HTML snake games. Stated implications:

- Multi-module codebases with real CI/CD
- Long-lived maintenance (dominant mode for most projects)
- Many concurrent work items via the reactive lane
- Budget modelling at real scale (real LLM costs, real time)
- Multiple specialists with real persona depth
- Reactive-work queue that doesn't degrade as it grows
- Decision audit trail that's readable at scale (the Decision Stream)

Every design decision in this phase was stress-tested against: "does this work for PS itself as a managed project?" PS is the exemplar complex high-structure project — if the model serves PS (via `audit_ps` findings, meta-project treatment, reactive improvements), it serves real customer projects.

## How the backend enables this

The backend is largely right already. This phase leverages:

- **Authority + autonomy model** — unchanged; drives tier assignment.
- **Toolbelt + ledger** — unchanged; every action is already tool-based.
- **Plan materialiser** — unchanged (plus L10 orphan handling).
- **Notification dispatcher + rules** — unchanged (plus #004 cleanup in L9).
- **Proposal system** — schema upgrade (L11) + sourcing refinement (L12).
- **ProjectSettingsPanel** — unchanged, plus new **Discovery** pill.
- **Specialist personas + playbooks** — unchanged (plus L13 new asset specialist).

Frontend rearchitecture is the weight of Phase B. Expected file-level changes:

- `ChatPage.tsx` (1725 lines) — **STAYS.** Serves general chat (not scoped to projects / not Dex orchestration). Dex HQ is a separate component. If ChatPage still warrants a size-split later, that's a Phase D refactor concern; nothing about the Phase 3 redesign touches it.
- `ProjectChatPage.tsx` (1128 lines) — absorbed into Dex HQ scope=project. F2 in backlog — replaced by B5.
- `ProjectDetailPage.tsx` (630 lines) — redesigned around six visibility views.
- `IdeasLabPage.tsx` (862 lines) — absorbed into Dex HQ scope=idea. F4 eventually deleted.
- `NotificationCenterPage.tsx` — absorbed into CEO Inbox.
- `ProposalsPage.tsx` — deleted; absorbed into CEO Inbox + Project Detail Proposals view.
- Dex HQ — new/extended component; distinct from ChatPage. Owns scope switching, canvas primitive, tool-based context, inline action chips.

## Premises future sessions should not re-litigate

- The four surfaces are locked. Adding a fifth requires CEO reconsideration of Framing B-prime.
- The four scopes are locked. Tier 2 entities stay surface-lifted.
- The four action tiers are locked.
- Pipeline + reactive lanes are locked.
- "Every UI control has a matching Dex tool" is a hard rule, not a preference.

If new requirements emerge, the default is to compose from existing primitives, not add new ones. New primitives require the same design rigour as Phase 0.
