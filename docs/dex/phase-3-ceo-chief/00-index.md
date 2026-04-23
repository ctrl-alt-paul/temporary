# Phase 3 — CEO↔Chief conversation model

**Status.** Design locked 2026-04-23 (CEO + Claude design session). Implementation scheduled after L9 + L10 + M6 foundation ships.
**Branch.** `system-audit` (local).
**Output of this phase.** Design doc set + interactive wireframe. Zero production code changes in Phase 0.

---

## What this phase is

A full rearchitecture of how the CEO interacts with Dex and with projects. Replaces the fragmented set of chat surfaces (Dex HQ chat, Project Chat, Project Review, Ideas Lab) with a unified conversation model + visibility layer + tiered-action system.

**Not** a backend rewrite. The backend (authority, autonomy, toolbelt, scheduler, materialiser) stays largely as-is. What changes is the **frontend surface model** + the **conversation topology** + the **action tier policy**.

---

## Read in this order

| # | File | Purpose | Read time |
|---|---|---|---|
| 01 | [`01-mental-model.md`](./01-mental-model.md) | The Framing B-prime foundation. Why this phase exists. What we said no to. | 4 min |
| 02 | [`02-surfaces.md`](./02-surfaces.md) | The four top-level surfaces (Dex HQ / CEO Inbox / Global Dashboard / Project Detail). | 5 min |
| 03 | [`03-scope-topology.md`](./03-scope-topology.md) | The four conversation scopes + composition rules + tool availability. | 5 min |
| 04 | [`04-tiered-actions.md`](./04-tiered-actions.md) | The four-tier action model + autonomy-mode shifts + undo-window mechanics. | 4 min |
| 05 | [`05-lifecycle-and-lanes.md`](./05-lifecycle-and-lanes.md) | Pipeline lane + reactive lane. Failed-task investigation. CEO-change-mind pattern. | 5 min |
| 06 | [`06-visibility-views.md`](./06-visibility-views.md) | Six targeted views on project detail page. Decision-support-first. | 4 min |
| 07 | [`07-implementation-phasing.md`](./07-implementation-phasing.md) | Phase A/B/C split. Slice dependencies. What of the old backlog survives. | 3 min |

## Wireframe

- [`wireframes/index.html`](./wireframes/index.html) — architecture overview + nav.
- [`wireframes/dex-hq.html`](./wireframes/dex-hq.html) — Dex HQ with scope switcher + canvas.
- [`wireframes/ceo-inbox.html`](./wireframes/ceo-inbox.html) — unified decision queue with pills.
- [`wireframes/project-detail.html`](./wireframes/project-detail.html) — six visibility views in one page.
- [`wireframes/styles.css`](./wireframes/styles.css) — shared design tokens.

**Design tokens used:** dark theme `#0a0e17` primary, neon accents (cyan / lime / amber / violet), per `docs/project-studio/design-system.md`.

**Interactive:** tabs switch on project detail; scope switcher changes context in Dex HQ mock; inbox pills filter. Mouse-driven, no real backend.

---

## Decisions locked

| # | Decision | Value |
|---|---|---|
| 1 | Framing | B-prime: conversation primary / visibility secondary / direct controls tertiary (with matching Dex tool) |
| 2 | Top-level surfaces | Dex HQ / CEO Inbox / Global Dashboard / Project Detail (4) |
| 3 | First-class scopes | Global / Project / Idea / Proposal (4) |
| 4 | Tier-2 scopes | Review / Deliverable / Task / Specialist — surface-lifted, NOT scoped |
| 5 | Context injection model | Small orientation + rich tools (NOT upfront dump) |
| 6 | Scope switching | New thread + new memory + new canvas (NOT filter toggle) |
| 7 | Tool availability | Scope-aware (not globally available) |
| 8 | Action tiers | 4 tiers: Auto-execute / Announce+undo / Propose+approve / Refuse+escalate |
| 9 | Undo window | New concept; requires revert coverage per tool |
| 10 | Autonomy shifts tiers | manual promotes all to T3; continuous demotes known-safe to T1 |
| 11 | Project lanes | Two lanes: Pipeline (linear/gated) + Reactive (concurrent/priority) |
| 12 | Failed-task investigation | Pattern within scope=project, not a new scope |
| 13 | CEO change-mind | Uses proposal system as change-proposal (new `kind=change_request`) |
| 14 | Proposals surface | CEO Inbox (decisions) + Project Detail page Proposals view + scope=proposal in Dex HQ. NO standalone Proposals page. |
| 15 | Proposal quality | L11 schema upgrade, own slice |
| 16 | Discover scope | Global (open/competitive scans) + per-project (feature scans). Tools not pages. |
| 17 | Discover refinement | L12, own slice |
| 18 | Assets domain | L13, own domain slice (future). New specialist + gallery view + conversational revision. |
| 19 | Meta-projects | `is_meta=true` flag + pinned-top + badge + non-deletable |
| 20 | Ideas Lab | Absorbed into Dex HQ scope=idea |
| 21 | Project Chat | Absorbed into Dex HQ scope=project |
| 22 | Standalone Project Review page | Absorbed into scope=project conversation pattern |

---

## Related documents

- Backlog refresh: `../../audit/backlog-refresh-2026-04-23.md` — item inventory at start of design session. Many items now reabsorbed into this phase.
- Phase 2 (ProjectSettingsPanel) design: `../phase-2-projects-settings/` — Phase 2 pills survive. New **Discovery** pill added here.
- Memory: `~/.claude/projects/-home-paul/memory/project_ceo_chief_model.md`.

---

## Who reads what

- **CEO** — read 01 (mental model) + wireframes. That's the approval surface.
- **Implementation agent (Phase B slices)** — read everything, especially 02 / 03 / 04 / 05.
- **Future maintainers** — 01 explains the "why" so future changes don't fragment the model again.

_Design completed 2026-04-23._
