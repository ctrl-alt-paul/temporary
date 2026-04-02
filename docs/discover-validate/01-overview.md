# Discover & Validate — Overview

## The Problem

Paul has a platform (PS) that can build software, but no systematic way to decide **what** to build. Ideas come from gut feel, conversation, and personal interest. There's no:

- Market research pipeline
- Competitive intelligence
- Demand signal tracking
- Structured way to evaluate an idea before committing build resources

This means PS is a powerful engine with no fuel.

## What We're Building

Two capabilities that feed the front of the PS pipeline:

### Discover
Finds opportunities. Three modes:

1. **Open Scan** — "What problems exist in [sector] that nobody's solving well?"
   - Broad exploration across markets
   - Sources: Reddit, HN, Product Hunt, app store reviews, forums, Google Trends
   - Output: Proposals for new products/ideas

2. **Competitive Scan** — "What's broken about [category/tool]? Where are the gaps?"
   - Targeted analysis of existing product categories
   - Sources: competitor reviews, comparison threads, pricing pages, changelogs
   - Output: Proposals identifying specific gaps to exploit

3. **Feature Scan** — "What should we add to [existing project]?"
   - Analysis of an active PS project's competitive landscape
   - Sources: competitor features, user feedback threads, related tools
   - Output: Feature proposals that route to Project Chat (not Ideas Lab)

### Validate
Takes a proposal or idea and stress-tests it:

- Competitor landscape (who, pricing, reviews, market share)
- Demand signals (search volume proxies, forum activity, app store gaps)
- Target user profile refinement
- Effort estimate (S/M/L) vs opportunity size
- Distribution channels (how do you reach users?)
- Monetisation viability (who pays, how much, willingness)
- Final recommendation: **pursue / park / kill** with rationale

## How It Fits PS

```
                    ┌─────────────┐
                    │  Discover   │  ← cron or manual
                    │ (3 modes)   │
                    └──────┬──────┘
                           │ produces
                    ┌──────▼──────┐
                    │  Proposals  │  ← CEO inbox
                    │  (review)   │
                    └──────┬──────┘
                           │ CEO approves
                    ┌──────▼──────┐
         ┌──────────┤  Route      ├──────────┐
         │          └─────────────┘          │
         │ new idea                 feature  │
  ┌──────▼──────┐              ┌─────▼──────┐
  │  Ideas Lab  │              │ Project    │
  │  (explore)  │              │ Chat       │
  └──────┬──────┘              └─────┬──────┘
         │ brief                     │ tasks
  ┌──────▼──────┐              ┌─────▼──────┐
  │  Validate   │              │ Build      │
  │  (before    │              │ Pipeline   │
  │   build)    │              └────────────┘
  └──────┬──────┘
         │ pursue/park/kill
  ┌──────▼──────┐
  │  Project    │
  │  Pipeline   │
  └─────────────┘
```

### Key Integration Points

| PS Component | How It Connects |
|---|---|
| **Ideas Lab** | Approved proposals create an idea with pre-populated canvas (problem, users, features, risks) |
| **Project Chat** | Feature proposals appear as suggestions in the project's chat context |
| **Dashboard** | Pending proposals shown in approval queue with signal strength |
| **Credits** | All scan costs tracked per-scan, budget caps enforced |
| **Settings** | Scan configuration: sources, sectors, schedules, budgets, depth |

## Research Depth: Quick vs Deep

Not all scans need the same investment.

| Depth | What It Does | Cost | When |
|---|---|---|---|
| **Quick** | Brave Search API → structured prompt → proposals | ~$0.05-0.15 | Routine cron scans, initial exploration |
| **Deep** | Multi-pass: Brave Search → initial analysis → follow-up searches → synthesis → validation data | ~$0.50-2.00 | Manual deep dives, validating strong-signal proposals |

Quick is the default for cron. Deep is manual-trigger or auto-escalated for strong signals.

## Paul's Interests (Initial Scan Config)

- Arcade emulation / retro gaming hardware
- Software-hardware bridge apps (like PLYNK-IO)
- Personal finance / bill management (AU market)
- Developer tools / AI-assisted development
- Open to broad scans across other sectors

## Non-Goals (For Now)

- No real-time monitoring (polling, not streaming)
- No social media posting or engagement
- No automated project creation (always CEO approval)
- No direct competitor scraping (use public data + search APIs)

_Created: 2026-04-02_
