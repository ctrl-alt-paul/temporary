# 02 — Top-level surfaces

Four top-level surfaces. That's the whole navigation model. Everything else is a modal, a deep-link, or an inline render.

## 1. Dex HQ

**Purpose.** The conversation surface. Where you talk to Dex about anything — global or scoped.

**Layout (left → right).**

- **Left rail — scope switcher.** Four sections:
  - Global (default when you open Dex HQ)
  - Projects (collapsible list; pinned meta-project at top; click → scope=project)
  - Ideas (collapsible list of active ideas; click → scope=idea)
  - Proposals (active proposals awaiting refinement/approval; click → scope=proposal)
- **Main column — conversation.** Chat messages with inline action chips. Scope indicator at top (breadcrumb: `Dex HQ / Project: Gloworm`). Message input at bottom. Attached files + quick-tool shortcuts above input.
- **Right column — canvas.** Scope-specific schema. Shows / edits during conversation. Collapsible for narrow screens.

**Inline action chips.**

Approve / Reject / Refine chips appear in messages that present a decision. One-click approves without typing. Chips are contextual — a plan proposal shows Approve/Reject/Ask to modify; a failed-task brief shows Retry as-is / Retry different engine / Skip / Cancel.

**Memory per scope.**

Switching scopes starts a new thread. The parent scope's thread is preserved and resumable. Scope memory is isolated — conversation in scope=proposal-X doesn't leak into scope=project-Gloworm's thread.

**Shared across scopes.**

- Dex's persona + tool manifest
- Global memory ("CEO prefers X engine," "these projects are related")
- The scope switcher state

## 2. CEO Inbox

**Purpose.** Unified queue of everything that needs CEO attention OR is within an undo window. Global by default, filterable per project.

**Pills (filter tabs).**

- All (default)
- Proposals (pending decision)
- Gates (stage advance awaiting approval)
- Deliverables (pending review)
- Escalations (CEO-required escalations from autonomous runs)
- Paused (chains paused on upstream failure, awaiting CEO direction)
- Undo Window (Tier-2 actions recently executed, clickable to undo within countdown)

**List rows.**

Each row shows: item type icon + severity colour + title + project context + age + primary action chip. Clicking the row:
- If the item is a proposal → opens scope=proposal in Dex HQ.
- If the item is a gate → opens scope=project with the gate brief in view.
- If the item is a deliverable → opens scope=project with deliverable expanded inline.
- Etc.

**Empty state.**

When nothing needs attention, the Inbox shows a calm "You're clear" state with the top 3 recent Tier-2 activities (for awareness) + a prompt: "Ask Dex what it's working on" → opens scope=global.

**Why this surface matters.**

Decision mode is one of the three CEO modes. The Inbox is the primary surface for it. Without a central queue, CEO has to scan multiple pages to see what's pending — the exact fragmentation we're removing.

## 3. Global Dashboard

**Purpose.** All-projects-at-a-glance view. Helps CEO spot patterns across the portfolio.

**Layout.**

Grid of project cards. Each card shows:
- Project name + meta badge (if applicable)
- Current stage + autonomy mode
- Active specialist (if any work running)
- Credits spent / budget headroom (with a colour-coded bar)
- Count of pending decisions (links to Inbox filtered for that project)
- Last-activity timestamp
- Quick-open button → Project Detail page
- Quick-chat button → Dex HQ scope=project

**Filtering.**

Pills at top: All / Active / Maintain / Meta / Paused / Archived. Sort options: Last-activity / Credits / Pending decisions / Stage.

**Cross-project summary row.**

Top of page shows: total projects / active count / total credits this week / proposals pending across all projects. One-click to relevant filtered view.

**Click-through model.**

Any row on the dashboard is a deep-link. Project name → Project Detail. Pending decisions count → CEO Inbox filtered to that project. Specialist name → Project Detail's Decision Stream filtered to that specialist's recent activity.

## 4. Project Detail page

**Purpose.** Everything about one project. Visibility-first. Six targeted views. See `06-visibility-views.md` for the view-by-view spec.

**Layout.**

- **Header** — project name + meta badge + stage + autonomy mode + settings gear (opens ProjectSettingsPanel modal).
- **Tab strip** — six tabs matching the six views.
- **Tab content area** — view-specific layout.

**Tabs (locked order).**

1. **Overview** — stages + schedule + pipeline lane + reactive queue. The default.
2. **Decision Stream** — chronological audit of Dex's decisions with rationale.
3. **Engine Allocation** — per-stage engine pins + rationale + cost projection.
4. **Deliverables & Reports** — artifacts organised by stage + freshness.
5. **Proposals** — per-project proposal history across lifecycle states.
6. **Assets** — (L13 future) gallery of generated assets with approval state.

**Header controls.**

- Settings gear → opens ProjectSettingsPanel modal (includes new Discovery pill).
- "Chat about this project" button → opens Dex HQ scope=project.
- Autonomy mode badge — clickable; opens autonomy control popover.

## What's gone from today's surface set

Surfaces that **no longer exist** as standalone pages:

| Old page | Replaced by |
|---|---|
| Project Chat page | Dex HQ scope=project |
| Project Review page | scope=project conversation pattern (reviews are threads in project scope) |
| Ideas Lab (standalone) | Dex HQ scope=idea (ideas listed in left rail) |
| Proposals page (standalone) | CEO Inbox (decisions) + Project Detail Proposals tab (history) + Dex HQ scope=proposal (discussion) |
| Notification Center page | CEO Inbox + Decision Stream on project detail |

## What's retained (but may move)

- **Calendar page** — stays as a scheduled-jobs visualisation. Deep-links to jobs open scope=project with the job highlighted.
- **ProjectSettingsPanel modal** — stays, with new **Discovery** pill added.
- **Workspace Browser** — stays; uncommon; not CEO-facing default flow.
- **Settings (global)** — stays for global preferences + Dex persona + global Discovery config.

## Navigation model

Nothing is more than **two clicks** from any other thing.

- Dashboard → Project Detail (one click)
- Project Detail → Dex HQ scope=project (one click; "Chat about this project" button or click any clickable entity)
- CEO Inbox → Dex HQ scope=item (one click)
- Any scope in Dex HQ → Project Detail (one click on the scope label in the breadcrumb)

This two-click rule is an enforceable constraint on the nav layout. If a future surface is more than two clicks away, it's wrong.
