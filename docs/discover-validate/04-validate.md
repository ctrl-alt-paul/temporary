# Validate Capability

Stress-tests ideas, proposals, and **existing apps** with real market data before committing resources.

## Entry Points

Validation isn't just "should I build this?" — it's also "what do I do with what I already have?"

| Trigger | Source | Key Question |
|---|---|---|
| Proposal → Validate | Proposals page | Should I explore this further? |
| Idea → Validate | Ideas Lab | Is this idea worth a brief? |
| Project → Validate | Project Detail page | Can I monetise this? Who's the audience? How do I launch? |
| Standalone | Proposals page or Chat | Quick research on a concept I described |

### Project Validation (New)

This is the critical addition. For apps already built or imported into PS:

**What the CEO is asking:**
- Can this make money? How?
- Who is the actual audience? How big?
- Who are my competitors? How do I compare?
- What's my go-to-market path?
- What features am I missing before I can charge?
- Is there even a market for this?

**Context available (from PS):**
- Project brief (if exists)
- Current feature set (from brief or code analysis)
- Tech stack
- Project stage
- Any existing competitive notes from Ideas Lab/Project Chat

**This is triggered from the Project Detail page** — a "Market Analysis" button alongside existing project actions. Report lives on the project, not on a proposal.

## What Validation Produces

A **Validation Report** — structured, evidence-based, attached to its source (proposal, idea, or project).

### Report Sections

All reports share a core structure, but emphasis shifts based on the entry point.

#### 1. Competitor Landscape
- Who else does this? (names, URLs, pricing)
- What do they do well? What do users hate?
- Pricing tiers and models
- Market positioning (premium, budget, freemium, open-source)
- **Your position**: how does this project/idea compare? Advantages? Gaps?
- Feature comparison matrix (for project validation: what you have vs what they have)

#### 2. Demand Signals
- Reddit/forum thread counts + sentiment
- App store review themes (for competing apps)
- "I wish there was..." / "why isn't there..." patterns
- Search volume proxies (Brave Search trends)
- **Signal quality**: real sustained demand or vocal minority?

#### 3. Target User Profile
- Who specifically has this problem?
- How do they currently solve it?
- Willingness to pay signals
- User segments: primary vs. secondary
- **For projects**: does your current feature set serve these users? What's the gap?

#### 4. Monetisation Analysis
- Revenue models that fit (freemium, subscription, one-time, open-core, marketplace)
- Pricing benchmarks from competitors
- Willingness to pay evidence (paid alternatives, frustration with free tools)
- Estimated revenue potential: pricing × addressable users
- **Recommended pricing strategy** with rationale
- Free tier vs paid tier feature split suggestion

#### 5. Go-to-Market
- Distribution channels (app store, SEO, communities, direct, partnerships)
- Marketing effort: what's the minimum viable launch?
- Communities where target users already gather
- Content/SEO opportunities
- Launch sequence recommendation (soft launch → beta → public)
- **For projects**: what needs to happen before launch? (features, polish, landing page)

#### 6. Effort vs. Opportunity
- Build effort: S/M/L (for ideas/proposals), or "effort to launch-ready" (for projects)
- Key technical challenges
- Required integrations or APIs
- Maintenance burden
- Market size proxy
- **ROI estimate**: effort to reach revenue vs. expected monthly revenue

#### 7. Risks & Blockers
- Technical risks (API dependencies, platform risk)
- Market risks (dominant incumbent, shrinking market, fad vs trend)
- Execution risks (complexity, design needs, support burden)
- Regulatory (fintech, privacy, platform policies)
- **For projects**: specific risks to monetising what's already built

#### 8. Recommendation

**For proposals/ideas** — one of:
- **Pursue** — strong signal, clear gap, buildable, monetisable
- **Park** — interesting but not compelling now
- **Kill** — weak signal, crowded, high risk, not worth it

**For projects** — one of:
- **Monetise Now** — market exists, app is ready (or near-ready), here's how
- **Monetise After** — market exists, but you need [specific features/changes] first
- **Pivot** — the app has value but the current positioning won't work; here's a better angle
- **Open Source / Free** — no viable monetisation path, but open-sourcing builds reputation/portfolio
- **Shelve** — no market, no audience, not worth the maintenance

With rationale (3-5 sentences), confidence level (high/medium/low), and next steps.

## Validation Process

### Step 1 — Context Gathering
Collect everything available about the subject:
- For proposals: summary, evidence, analysis
- For ideas: canvas state, conversation highlights
- For projects: brief, feature list, tech stack, stage, any existing market notes

### Step 2 — Research (Brave Search)
Targeted searches based on context:
- "[subject] competitors"
- "[subject] pricing"
- "[subject] reviews complaints"
- "[subject] reddit discussion"
- "[subject] market size"
- "[subject] alternatives"
- "[subject] monetisation" / "how to monetise [category]"
- "[subject] go to market strategy [category]"
- Sector-specific searches

Standard: 8-12 queries. Deep: 15-25 queries.

### Step 3 — Analyse (LLM Pass 1)
Feed all search results + context to LLM:
- Structured JSON output matching the report schema
- Must cite sources for every claim
- Different system prompt per entry point (proposal vs project vs idea)

### Step 4 — Challenge (LLM Pass 2)
Sceptical review of the draft report:
- "Poke holes. What's the bull case overstating? What risks are underweighted?"
- Counter-arguments added to each section
- Confidence level adjusted

### Step 5 — Synthesise
Final report with both perspectives. Clear recommendation with next steps.

## Validation Report Storage

```
validation_reports
├── id
├── proposal_id     (nullable)
├── idea_id         (nullable)
├── project_id      (nullable)    ← NEW: for project validation
├── status          (running / completed / failed)
├── depth           (standard / deep)
├── report_json     (full structured report)
├── recommendation
├── confidence      (high / medium / low)
├── cost_usd
├── tokens_input / tokens_output
├── model_used
├── search_queries_used
├── created_at / completed_at
```

Reports can be re-run (new version, old archived). A project can have multiple validation reports over time as the app evolves.

## Cost Expectations

| Depth | Searches | LLM Passes | Est. Cost |
|---|---|---|---|
| Standard | 8-12 | 2 (analyse + challenge) | $0.50-1.50 |
| Deep | 15-25 | 3 (analyse + challenge + synthesis) | $1.50-3.00 |

Standard is default. Deep for high-stakes decisions (e.g., "should I invest 2 weeks building this out?").

## UI Integration

### On Proposals Page
- "Validate" button on proposal cards → runs validation, shows report inline

### On Ideas Lab
- "Validate" button in canvas footer → report as side panel or new section
- Results feed into conversation with Dex

### On Project Detail Page (New)
- **"Market Analysis" button** in the project header actions area
- Opens a panel/tab showing validation report
- If no report exists: "Run Market Analysis" with depth selector
- If report exists: shows latest report with "Re-run" option
- Report sections collapsible, same visual style as proposal detail
- Verdict bar at top: "Monetise Now" / "Monetise After [features]" / etc.
- **Action buttons on the report:**
  - "Discuss with Dex" → opens Project Chat with report context
  - "Create tasks from recommendations" → extracts actionable items to project tasks
  - "Export as brief update" → updates project brief with market insights

### On Project Chat (Context)
When a project has a validation report, it's included in Dex's context:
- Dex can reference competitor data, pricing benchmarks, user profiles
- "Based on the market analysis, your main competitor charges $9.95/mo..."
- Grounds Project Chat conversations in real data

### Standalone
- From Proposals page: "Validate a concept..." → text input → runs validation
- Saved but not linked to any entity

## Scenario: Validating PLYNK-IO

Paul imports PLYNK-IO into PS. It's a hardware-software bridge app, already built, ready to release.

**Paul opens PLYNK-IO project → clicks "Market Analysis" → Standard depth.**

**Report comes back ($1.20):**

**Competitor Landscape:**
- Cool Term, PuTTY, Serial Monitor — all free/open-source, basic serial tools
- Tera Term — powerful but ugly, Windows-only, no modern UI
- CoolTerm — macOS focused, $0 but donation-ware, limited protocol support

**Demand Signals:**
- Moderate. Maker/IoT community growing. Arduino/ESP32 forums show frustration with existing serial tools.
- Niche but passionate. 12 Reddit threads in r/arduino, r/esp32 about "better serial monitor."

**Monetisation Analysis:**
- Hard to charge for a serial monitor (open-source alternatives exist)
- **Angle: premium features** — protocol analysis, logging, multi-device, macros, hardware profiles
- **Recommended: freemium.** Free basic serial, $4.99/mo or $29 one-time for pro features.
- Alternative: open-source core + paid cloud sync/device profiles

**Go-to-Market:**
- Arduino forums, r/arduino, r/esp32, Hackaday, maker YouTube channels
- Product Hunt launch (maker tools do well there)
- Minimal landing page + direct download
- SEO: "best serial monitor 2026", "Arduino serial tool"

**Recommendation: Monetise After**
- "Strong product in a real niche. Freemium model viable but needs premium feature differentiation first. Add protocol analysis + hardware profiles + logging before launch. Estimated 2-3 weeks of feature work."
- Confidence: Medium
- Next steps: 1) Add premium features, 2) Landing page, 3) Product Hunt launch

**Paul clicks "Discuss with Dex"** → Project Chat opens with report context.
Paul: "What do you think about the freemium angle?"
Dex (with report in context): "The data shows no competitor charges successfully for basic serial. Your moat is the UI + multi-protocol support. I'd go one-time purchase ($29), not subscription — this audience hates subscriptions for tools. The open-source alternatives set a $0 baseline, so your paid features need to clearly save time..."

_Created: 2026-04-02_
