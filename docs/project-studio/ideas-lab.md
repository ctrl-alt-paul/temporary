# Ideas Lab

## Purpose
The Ideas Lab is where Paul and Dex explore, debate, and refine product ideas before committing resources. It is the most important page in Project Studio — the starting gun for everything.

## Design Philosophy
- **Conversation-first**: The chat is primary. Paul talks naturally, Dex listens and extracts.
- **Canvas as accumulator**: Structured sections fill in as the conversation progresses, not as a form to fill out.
- **No pressure**: Ideas can sit in the lab indefinitely. Not everything becomes a project.
- **Challenge built in**: Dex actively pushes back, asks hard questions, identifies risks.

## Layout

### Split View (Desktop)
```
┌─────────────────────────────────────────────────────────────────┐
│  Ideas Lab              [idea name ▾]              [+ New Idea] │
├─────────────────────────────┬───────────────────────────────────┤
│                             │                                   │
│   💬 Conversation           │   📋 Canvas              [63%]   │
│                             │                                   │
│   ┌─ Dex ──────────────┐   │   ▼ Problem          ●●●         │
│   │ What's the idea?   │   │     Users can't track...          │
│   │ Tell me about the  │   │                                   │
│   │ problem you want   │   │   ▼ Target Users     ●○○         │
│   │ to solve.          │   │     (1 item)                      │
│   └────────────────────┘   │                                   │
│                             │   ▷ Core Features    ○○○         │
│   ┌─ Paul ─────── 📌 ──┐   │                                   │
│   │ So I've been       │   │   ▷ Tech Stack       ○○○         │
│   │ thinking about...  │   │                                   │
│   └────────────────────┘   │   ▷ Constraints      ○○○         │
│                             │                                   │
│   ┌─ Dex ──────────────┐   │   ▷ Risks            ○○○         │
│   │ Interesting. Who   │   │                                   │
│   │ specifically has    │   │   ▷ Success Metrics  ○○○         │
│   │ this problem?      │   │                                   │
│   └────────────────────┘   │   ▷ Decisions         0 items    │
│                             │                                   │
│                             │   ▷ Open Questions    2 items    │
│                             │                                   │
│   ┌──────────────────────┐ │                                   │
│   │ Type a message...  ⬆ │ │                                   │
│   └──────────────────────┘ │                                   │
├─────────────────────────────┴───────────────────────────────────┤
│  [Save Draft]          [Shelve]          [Generate Brief →]     │
└─────────────────────────────────────────────────────────────────┘
```

### Key Layout Elements

**Canvas completion indicator** — `[63%]` at top of canvas. Simple percentage based on how many sections have content. Not a strict metric — just a visual signal.

**Section fill indicators** — `●●●` (rich), `●●○` (partial), `●○○` (thin), `○○○` (empty). At a glance, Paul sees what's fleshed out and what's bare.

**Collapsed by default** — Canvas sections are collapsed, showing item count. Click to expand and see/edit content. Sections with new extractions pulse briefly (neon-cyan border flash).

**📌 Pin marker** — Appears on chat messages where extraction occurred. Hover to see what was extracted and to which section. Click to jump to that canvas section.

**Idea switcher** — Dropdown at top to switch between ideas without leaving the page.

### Mobile Layout
- Tabbed view: Chat | Canvas | Brief
- Swipe between tabs
- Canvas sections collapsible
- Pin markers still visible in chat — tap to switch to Canvas tab at relevant section

## Canvas Extraction Mechanism

### How It Works (System Architecture)

The UI enforces extraction — Dex doesn't have to "remember":

1. **System prompt injection**: Every turn, the Ideas Lab page injects the current canvas state into the system prompt sent to Dex. This includes all sections, their current content, and fill status.

2. **Structured response format**: Dex's response contains both conversational text and hidden extraction tags:
   ```
   Great question about pricing. I think freemium makes sense here because...

   <!--canvas:extract
   section: features
   action: add
   content: Freemium model — free tier with upgrade path
   priority: should
   source: msg_14
   -->
   <!--canvas:extract
   section: decisions
   action: add
   content: Pricing model: freemium (free tier + paid upgrade)
   rationale: Reduces acquisition friction, validates demand before monetising
   source: msg_14
   -->
   ```

3. **UI parsing**: The frontend strips extraction tags from the displayed message, updates the canvas sections, and places a 📌 marker on the source message.

4. **Canvas state feedback**: Next turn, the updated canvas state feeds back into the system prompt. Dex sees what's been captured and what's still missing — enabling gap identification.

5. **Manual fallback**: Paul can right-click (or long-press on mobile) any message and select "Pin to canvas → [section]" to manually extract something Dex missed.

### Extraction Tag Format

```
<!--canvas:extract
section: name|description|problem|users|features|design|tech|scale|monetisation|competitive|constraints|risks|metrics|decisions|questions
action: add|update|remove
id: a1b2                             # 4-char prefix from canvas state (for update/remove)
match: opening text of existing item  # text fallback when ID not available (for update/remove)
content: The extracted insight (clear and complete — preserve URLs/references)
priority: must|should|could          # (features section only)
severity: high|medium|low            # (risks section only)
blocking: true|false                 # (questions section only)
rationale: Why this decision was made # (decisions section only)
source: msg_id                       # Links back to the chat message
-->
```

### Extraction Rules
- Extract **facts and decisions**, not conversation filler
- **Match the user's level of detail** — if they provide a detailed description, capture the detail. Don't compress explicit input.
- One extraction per distinct insight (don't bundle)
- Use `update` when refining something already captured (reference existing item)
- Use `remove` when something is explicitly rejected or reversed
- Always include `source` — it powers the 📌 link
- Don't extract speculatively — only from things explicitly discussed

## Canvas Sections

### Problem
- What pain or gap exists?
- Who feels it?
- Why now?
- What happens if we don't solve it?

### Target Users
- Who specifically uses this?
- User personas (brief)
- Primary vs. secondary users
- Market size (rough)

### Core Features
- Must-have (MVP)
- Should-have (v1.1)
- Could-have (future)
- Won't-have (explicit exclusions)
- Each feature: one-liner + priority tag

### Tech Stack
- Frontend framework
- Backend/API approach
- Database
- Hosting/infra
- Key libraries/dependencies
- Rationale for choices

### Constraints
- Budget (token/compute limits)
- Timeline
- Technical limitations
- Dependencies on external services
- Regulatory/compliance

### Risks
- Technical risks
- Market risks
- Dependency risks
- Mitigation strategies
- Risk severity: 🔴 High / 🟡 Medium / 🟢 Low

### Success Metrics
- How do we know this worked?
- Quantitative metrics (users, revenue, retention)
- Qualitative signals (user feedback, ease of use)
- Timeline for measurement

### Decisions Log
- Choices made during the conversation
- Each: decision + rationale + timestamp
- Immutable once logged (can be superseded, not edited)
- Superseded decisions shown struck-through with link to replacement

### Open Questions
- Unresolved items
- Things to research
- Decisions deferred
- Each tagged: 🔴 Blocking / 🟡 Important / 🟢 Nice to know

## Canvas Interactions

### Editing
- Click any item to edit inline
- Drag items to reorder within a section
- Drag items between sections (e.g., move a question to decisions when resolved)
- Delete items (with undo toast)

### Visual Behaviour
- New extractions: section border flashes neon-cyan briefly (300ms)
- Empty sections: dashed border, muted text "Nothing captured yet"
- Rich sections: solid border, neon-green left accent
- Sections with 🔴 items (blocking questions, high risks): neon-red left accent

## Dex Behaviour in Ideas Lab

### What Dex Does
1. **Guides naturally** — mental checklist of all sections, steers toward gaps without making it feel like a form
2. **Challenges everything** — "Who pays for this?", "What's the moat?", "Is this a feature or a product?"
3. **Researches when needed** — if Paul mentions a domain Dex doesn't know, research first, opine second
4. **Extracts to canvas** — structured tags every response, inline markers in chat
5. **Signals gaps** — "We haven't talked about who the target user actually is yet"
6. **Signals readiness** — "Canvas is looking solid. Want me to generate the brief, or are there open threads?"
7. **Leverages full context** — cross-project knowledge, past ideas, Paul's preferences, company direction
8. **Never rushes** — ideas can sit for days or weeks

### What Dex Does NOT Do
- Fill canvas speculatively (only from explicit conversation)
- Rush toward a brief (ideas can marinate)
- Agree with everything (challenge is the value)
- Make strategic decisions (flag as open questions for CEO)
- Bluff about domains he doesn't know (research first)

## Brief Generation

### Trigger
"Generate Brief" button in the footer. Only enabled when:
- At least 4 canvas sections have content
- No 🔴 Blocking open questions remain (or CEO explicitly overrides)

### Process
When CEO clicks "Generate Brief", Dex:

1. Synthesises canvas into structured brief format
2. Flags any remaining open questions
3. Generates rough cost estimate (token budget per phase)
4. Estimates timeline
5. Presents brief for CEO review in a preview panel

### CEO Actions on Brief
- **Approve** → Brief locked, project created, routed to Product department
- **Edit** → Modify brief inline before approving
- **Send Back** → Returns to Ideas Lab with CEO notes, conversation continues
- **Shelve** → Parks the idea, preserves everything

### Brief Template
```markdown
# Project Brief: [Name]

## Problem Statement
[From canvas Problem section]

## Target Users
[From canvas Users section — personas, primary/secondary]

## Feature Requirements
### Must-Have (MVP)
- ...
### Should-Have (v1.1)
- ...
### Could-Have (Future)
- ...
### Won't-Have (Explicit Exclusions)
- ...

## Technical Architecture
[From canvas Tech Stack section with rationale]

## Design Direction
[Inferred from conversation — general aesthetic/UX principles discussed]

## Constraints & Boundaries
[From canvas Constraints section]

## Risk Register
| Risk | Severity | Mitigation |
|---|---|---|
[From canvas Risks section]

## Success Metrics
[From canvas Metrics section with measurement timeline]

## Scope Estimate
### Phases
- Phase 1 (MVP): [features] — estimated [X] tasks
- Phase 2: [features] — estimated [X] tasks

### Cost Estimate
- Estimated token budget: [range]
- Estimated timeline: [range]

## Decisions Made
[From canvas Decisions Log — chronological with rationale]

## Open Questions (Non-Blocking)
[Remaining 🟡🟢 items from canvas]

## Source
- Ideas Lab conversation: [link]
- Canvas snapshot: [link]
- Generated: [timestamp]
- Approved: [pending]
```

## Idea Management

### Idea List View
Before entering an idea, the Ideas Lab shows a list/grid of all ideas:

| Field | Display |
|---|---|
| Name | Idea title (editable) |
| Status | 💭 Exploring / 📝 Draft / 📋 Briefed / ✅ Approved / 🗄️ Shelved / ❌ Killed |
| Canvas fill | Progress bar or section dots |
| Last active | Relative time ("2 days ago") |
| Summary | Auto-generated one-liner from Problem section |

### Status Definitions
| Status | Meaning |
|---|---|
| 💭 Exploring | Active conversation, canvas partially filled |
| 📝 Draft | Canvas substantially complete, not yet briefed |
| 📋 Briefed | Brief generated, awaiting approval |
| ✅ Approved | Brief approved, project created |
| 🗄️ Shelved | Parked for later (not abandoned) |
| ❌ Killed | Explicitly abandoned with reason logged |

### Idea Actions
- **Fork** — duplicate an idea to explore a variation
- **Merge** — combine two related ideas
- **Shelve** — park without deleting
- **Kill** — abandon with a recorded reason
- **Revisit** — reopen a shelved or killed idea

## Data Persistence

### What Gets Saved
- Full conversation history (all messages)
- Canvas state (all sections, all items, all metadata)
- Extraction links (message → canvas item mapping)
- Status changes (timestamped)
- Brief drafts and final versions

### Where It Lives
- Ideas stored in Project Studio database (SQLite)
- Approved briefs also written to `projects/<name>/brief.md` (for department agent consumption)
- Canvas snapshots stored for audit trail

_Created: 2026-03-22_
_Updated: 2026-03-22 — Added extraction mechanism, mode protocol, visual specs_
