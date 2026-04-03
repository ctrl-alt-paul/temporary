# Proposals System

The central artifact. All Discover outputs land here. CEO reviews and routes.

## What a Proposal Is

A structured, evidence-backed suggestion. Not a vague idea — it has data behind it.

```
┌──────────────────────────────────────────────────┐
│ 🟢 Strong Signal                    market_gap   │
│                                                  │
│ CDR Bill Tracker for Australian Consumers        │
│                                                  │
│ 47 threads across r/AusFinance and r/australia   │
│ asking for automated bill tracking. Existing     │
│ solutions (Pocketsmith, Frollo) don't use CDR    │
│ for real-time data. Gap: real-time CDR-powered   │
│ bill forecasting for everyday consumers.         │
│                                                  │
│ Effort: Medium    Dex: Explore ▸                 │
│ Source: Reddit Scan · 12 Apr 2026                │
├──────────────────────────────────────────────────┤
│ [Approve → Ideas Lab]  [Validate]  [Shelve]  [✗]│
└──────────────────────────────────────────────────┘
```

## Proposal Types

| Type | Source | Routes To |
|---|---|---|
| `new_product` | Open scan, competitive scan | Ideas Lab |
| `market_gap` | Open scan, competitive scan | Ideas Lab |
| `feature` | Feature scan, competitive scan | Project Chat |
| `improvement` | Feature scan | Project Chat |

## Proposal Fields

| Field | Purpose |
|---|---|
| `title` | Clear, descriptive name |
| `type` | new_product / market_gap / feature / improvement |
| `status` | pending / approved / rejected / shelved / merged |
| `source` | Which scan produced it (reddit_scan / hn_scan / brave_search / manual / etc.) |
| `signal_strength` | weak / moderate / strong (based on evidence volume + quality) |
| `summary` | 2-3 sentence overview — the "elevator pitch" |
| `evidence_json` | Array of evidence items: { url, title, source, relevance_note, date } |
| `analysis_json` | Structured analysis: market_size, target_users, competitive_landscape, risks, monetisation_angle |
| `target_project_id` | For feature/improvement: which existing project |
| `recommendation` | explore / build / watch / skip |
| `recommendation_rationale` | Why this recommendation |
| `estimated_effort` | small / medium / large |
| `scan_id` | Which scan run produced this |
| `ceo_notes` | CEO's notes on review |
| `validation_id` | Links to validation results (if validated) |

## Proposal Lifecycle

```
Scan produces raw findings
        │
        ▼
Smart Merge (combine similar signals)
        │
        ▼
   ┌─ pending ─┐
   │           │
   ▼           ▼
approved    rejected / shelved
   │
   ├─→ Ideas Lab (new_product, market_gap)
   │     Canvas pre-populated from proposal data
   │
   ├─→ Project Chat (feature, improvement)
   │     Appears as suggested feature in project context
   │
   └─→ Validate (any type, CEO triggers)
         Deep research pass → updates proposal with validation data
```

## Smart Merge

Before CEO sees proposals, similar ones are combined:

- Semantic similarity check (same problem, same users, overlapping keywords)
- Combined evidence (all sources preserved)
- Signal strength upgraded if multiple sources confirm
- One synthesis prompt to cluster and merge — not expensive

**Example:** Reddit scan finds 7 threads about bill tracking. X scan finds 3 tweets. Merged into 1 proposal with `signal_strength: strong`, 10 evidence items.

## CEO Actions

| Action | What Happens |
|---|---|
| **Approve → Ideas Lab** | Creates idea with pre-populated canvas. Proposal status → approved. |
| **Approve → Project Chat** | For feature/improvement types. Creates suggestion in target project. Status → approved. |
| **Validate** | Triggers deep validation pass. Results attached to proposal. Proposal stays pending. |
| **Shelve** | Parked for later. Can be unshelved. |
| **Reject** | Archived with reason. If same signal surfaces 3x, auto-shelve future matches. |
| **Merge** | Combine with another proposal or existing idea. Evidence merged. |

## Canvas Pre-Population (Ideas Lab Route)

When a proposal is approved to Ideas Lab, the new idea's canvas is seeded:

| Canvas Section | Populated From |
|---|---|
| Problem | `summary` + evidence highlights |
| Target Users | `analysis_json.target_users` |
| Core Features | `analysis_json.suggested_features` (if present) |
| Risks | `analysis_json.risks` |
| Open Questions | Auto-generated: "Validate market size", "Identify willingness to pay", "Check regulatory requirements" |
| Constraints | Auto-generated from estimated_effort |

This gives Ideas Lab a running start — Paul isn't starting from blank canvas.

## Notifications

- New proposals: shown on Dashboard in approval queue
- Strong signals: immediate notification (future: push via OC channels)
- Weekly digest: summary of all pending proposals (if > 0)

## Deduplication

- Before creating a proposal, check existing pending/shelved proposals for similarity
- If similar exists: merge evidence into existing proposal, update signal_strength
- Similarity check: title similarity + overlap in evidence URLs

_Created: 2026-04-02_
