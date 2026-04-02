# Implementation Plan

Four phases. Each is independently testable. Dependencies noted.

## Prerequisites

Before starting:
- [ ] 6 HIGH bugs fixed (done — on branch)
- [ ] Codebase refactor Phase 1 quick wins (recommended but not blocking)
- [ ] Brave Search API confirmed working via OC skill

## Phase 1 — Proposals Foundation

**Goal:** Proposals table, CRUD API, basic UI page. No scanning yet — proposals created manually for testing.

### Tasks
1. **Migration: proposals table** — create `proposals` table per data model spec
2. **Backend: proposalService.js** — CRUD operations, list with filters, approve/reject/shelve/merge flows
3. **Backend: API routes** — all `/api/proposals/*` endpoints
4. **Frontend: ProposalService.ts** — typed service layer for proposal API
5. **Frontend: Proposals page** — list view with tabs (pending/approved/shelved/all), proposal cards
6. **Frontend: Proposal detail view** — full evidence, analysis, actions
7. **Frontend: Nav update** — add Proposals to sidebar + mobile nav
8. **Frontend: Dashboard integration** — proposal count metric, proposal cards in approval queue

### Validation
- Can create proposals manually via API
- Proposals page lists, filters, and navigates to detail
- Approve routes to Ideas Lab (creates idea with pre-populated canvas)
- Approve routes to Project Chat (for feature type with target_project_id)
- Reject/shelve/merge work correctly
- Dashboard shows pending proposal count

### Dependencies
- Ideas Lab service (for canvas pre-population on approve)
- Project Chat service (for feature proposal routing)

### Estimated Effort: Medium (8-12 tasks)

---

## Phase 2 — Discover (Scanning)

**Goal:** Scan engine that uses Brave Search + LLM to produce proposals. Manual trigger first.

### Tasks
1. **Migration: scan_runs + scan_profiles tables**
2. **Backend: scanService.js** — scan execution engine
   - Brave Search integration (via fetch to Brave API)
   - LLM prompt construction per scan mode (open, competitive, feature)
   - Response parsing → proposal creation
   - Cost tracking per scan run
3. **Backend: scanProfileService.js** — CRUD for scan profiles
4. **Backend: API routes** — `/api/scans/*`, `/api/scan-profiles/*`
5. **Backend: Smart merge** — deduplication + merge logic before proposals hit CEO
6. **Frontend: Scan trigger UI** — "Run Scan" dropdown on Proposals page
7. **Frontend: Scan profile management** — Settings → Discovery tab
8. **Frontend: Scan history panel** — past runs with cost + proposal count
9. **Prompt engineering** — one prompt per scan mode (open, competitive, feature), tuned for structured output

### Validation
- Manual scan trigger produces proposals from Brave Search results
- Quick depth works reliably (~$0.10-0.30 per scan)
- Deep depth follows up on initial findings (~$0.50-2.00)
- Smart merge combines similar signals before CEO sees them
- Scan profiles can be created, edited, tested
- Costs tracked accurately per scan run

### Dependencies
- Phase 1 (proposals exist)
- Brave Search API key configured

### Estimated Effort: Large (10-15 tasks)

---

## Phase 3 — Validate

**Goal:** Validation workflow that stress-tests proposals or ideas with targeted research.

### Tasks
1. **Migration: validation_reports table**
2. **Backend: validationService.js** — validation engine
   - Multi-query Brave Search (competitors, pricing, demand, reviews)
   - LLM analysis pass (structured report)
   - LLM challenge pass (sceptical counter-analysis)
   - Report compilation
   - Cost tracking
3. **Backend: API routes** — `/api/validations/*`
4. **Frontend: Validate button** on proposal cards + Ideas Lab
5. **Frontend: Validation report display** — inline on proposal detail, expandable sections
6. **Frontend: Ideas Lab integration** — "Validate" in canvas footer, report as side panel
7. **Frontend: Standalone validation** — validate an idea by description (not tied to proposal)

### Validation
- Validate produces structured report with competitor landscape, demand signals, recommendation
- Challenge pass actually pokes holes (not just agrees with first pass)
- Report attached to proposal/idea and viewable inline
- Standard depth: 8-12 searches, ~$0.50-1.50
- Deep depth: 15-25 searches, ~$1.50-3.00
- Costs tracked

### Dependencies
- Phase 1 (proposals exist)
- Brave Search API

### Estimated Effort: Medium (8-10 tasks)

---

## Phase 4 — Automation (Cron + Escalation)

**Goal:** Scheduled scans, auto-escalation, notifications.

### Tasks
1. **Backend: scan scheduler** — cron-style job runner for scan profiles
   - Reads `scan_profiles` with schedule + enabled
   - Executes scans at configured intervals
   - Respects monthly budget cap
2. **Backend: auto-escalation** — quick scan detects strong signal → triggers deep scan
3. **Backend: notification hooks** — new proposals push to Dashboard + (future) OC channels
4. **Backend: digest generation** — weekly summary of pending proposals
5. **Frontend: schedule config** — Settings → Discovery → cron interval per profile
6. **Frontend: notification badge** — Proposals nav item shows pending count

### Validation
- Scheduled scans run at configured intervals
- Auto-escalation triggers deep scan on strong signals
- Monthly budget cap stops scans when exceeded
- Dashboard shows notification of new proposals
- Weekly digest summarises pending proposals

### Dependencies
- Phases 1-3 (all core functionality exists)
- Decision: use PS's own setInterval/cron or integrate with OC scheduler?

### Estimated Effort: Medium (6-8 tasks)

---

## Build Order Summary

```
Phase 1 (Proposals)     ← start here, testable immediately
    │
    ├─→ Phase 2 (Discover)    ← requires Phase 1
    │
    └─→ Phase 3 (Validate)    ← requires Phase 1, parallel with Phase 2
              │
              └─→ Phase 4 (Automation)  ← requires Phases 1-3
```

Phases 2 and 3 can be built in parallel after Phase 1. Phase 4 ties everything together.

## Total Estimated Effort

| Phase | Tasks | Complexity |
|---|---|---|
| 1 — Proposals | 8-12 | Medium |
| 2 — Discover | 10-15 | Large |
| 3 — Validate | 8-10 | Medium |
| 4 — Automation | 6-8 | Medium |
| **Total** | **32-45** | — |

_Created: 2026-04-02_
