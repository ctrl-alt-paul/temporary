# Validate Capability

Takes a proposal or idea and stress-tests it with real data before committing build resources.

## When Validation Runs

- **CEO triggers it** — "Validate" button on a proposal or idea
- **Post Ideas Lab** — before generating a brief, CEO can request validation
- **Auto-suggested** — when a proposal has `signal_strength: strong`, Dex suggests validation

Validation is always manual-trigger. No cron. It's an investment of tokens for a specific decision.

## What Validation Produces

A **Validation Report** attached to the proposal or idea. Structured, evidence-based, with a final recommendation.

### Report Sections

#### 1. Competitor Landscape
- Who else does this? (names, URLs, pricing)
- What do they do well?
- What do users complain about?
- Pricing tiers and models
- Market positioning (premium, budget, freemium, open-source)
- **Gap analysis**: what's missing that we could build?

#### 2. Demand Signals
- Reddit thread counts + sentiment (via Brave Search)
- Forum/community discussions
- App store review themes (for competing apps)
- "I wish there was..." / "why isn't there..." style queries
- Google Trends proxy (Brave Search for "[topic] trend 2026")
- **Signal quality assessment**: real demand or vocal minority?

#### 3. Target User Profile
- Who specifically has this problem?
- How do they currently solve it? (workarounds, manual processes, competitors)
- Willingness to pay signals (paid alternatives exist? frustration with free options?)
- User segments: primary (must-have) vs. secondary (nice-to-have)

#### 4. Effort vs. Opportunity
- Estimated build effort: S/M/L with rationale
- Key technical challenges identified
- Required integrations or APIs
- Maintenance burden estimate
- Market size proxy (# of potential users based on signals)
- Revenue potential (pricing × estimated addressable users)

#### 5. Distribution & Monetisation
- How do you reach users? (app store, SEO, communities, direct)
- Monetisation models that fit (freemium, subscription, one-time, open-core)
- Existing channels Paul already has access to
- Marketing effort estimate

#### 6. Risks & Blockers
- Technical risks (API dependencies, platform risk, regulatory)
- Market risks (dominant incumbent, shrinking market, fad vs trend)
- Execution risks (too complex for solo + AI, requires design/UX expertise)
- Regulatory (especially for fintech: CDR accreditation, privacy, etc.)

#### 7. Recommendation
One of:
- **Pursue** — strong signal, clear gap, buildable, monetisable. Move to Ideas Lab or brief.
- **Park** — interesting but not compelling enough now. Revisit in [timeframe].
- **Kill** — weak signal, crowded market, high risk, or not worth the effort.

With rationale (3-5 sentences, direct, no hedging).

## Validation Process

### Step 1 — Gather (Brave Search)
Multiple targeted searches:
- "[idea] competitors"
- "[idea] pricing"
- "[idea] reviews complaints"
- "[idea] reddit discussion"
- "[idea] market size"
- "[idea] alternatives"
- Sector-specific searches based on the proposal content

### Step 2 — Analyse (LLM Pass 1)
Feed all search results + proposal data to LLM:
- "You are a market analyst. Given this proposal and research data, produce a structured validation report."
- Structured JSON output matching the report schema
- Must cite sources for every claim

### Step 3 — Challenge (LLM Pass 2)
Second LLM call with the draft report:
- "You are a sceptical investor. Poke holes in this analysis. What's the bull case overstating? What risks are underweighted? Is the recommendation justified?"
- Updates report with counter-arguments and adjusted confidence

### Step 4 — Synthesise
Final report compiled with both perspectives. Recommendation includes confidence level (high/medium/low).

## Validation Report Storage

- Stored as `validation_reports` table row
- Linked to proposal via `proposal_id` or idea via `idea_id`
- Report content as structured JSON
- Cost tracked per validation run
- Can be re-run (new version, old version archived)

## Cost Expectations

| Validation Depth | Brave Searches | LLM Passes | Estimated Cost |
|---|---|---|---|
| Standard | 8-12 queries | 2 passes (analyse + challenge) | $0.50-1.50 |
| Deep | 15-25 queries | 3 passes (analyse + challenge + synthesis) | $1.50-3.00 |

Standard is the default. Deep available as option for high-stakes decisions.

## Validation in the UI

### On Proposal Card
- "Validate" button (triggers validation)
- After validation: report summary inline, expandable to full report
- Recommendation badge updates with validation result

### On Ideas Lab
- "Validate this idea" action in canvas footer
- Report appears as a new canvas section or side panel
- Feeds directly into decision-making conversation with Dex

### Standalone Validation
- CEO can validate any concept by describing it — doesn't need to be a proposal or idea
- "Validate this: [description]" → runs validation flow → produces report
- Report saved but not linked to any proposal/idea (standalone)

_Created: 2026-04-02_
