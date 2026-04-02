# Discover & Validate — Design Index

Two new capabilities for Project Studio that close the gap between "I have a platform" and "I know what to build."

## Documents

| Doc | Purpose | Status |
|-----|---------|--------|
| [01-overview.md](./01-overview.md) | Problem, architecture, how it fits PS | Draft |
| [02-proposals.md](./02-proposals.md) | Proposal system — inbox, review, routing | Draft |
| [03-discover.md](./03-discover.md) | Discover capability — open scan, competitive scan, feature scan | Draft |
| [04-validate.md](./04-validate.md) | Validate capability — market research, competitor analysis, scoring | Draft |
| [05-data-model.md](./05-data-model.md) | DB tables, migrations, API routes | Draft |
| [06-ui.md](./06-ui.md) | Pages, components, navigation changes | Draft |
| [07-implementation.md](./07-implementation.md) | Phased build plan with dependencies | Draft |
| **Wireframes** | | |
| [wireframes/proposals-page-wireframe.html](./wireframes/proposals-page-wireframe.html) | Proposals inbox — cards, metrics, filters | ✅ |
| [wireframes/proposal-detail-wireframe.html](./wireframes/proposal-detail-wireframe.html) | Detail view + validation report | ✅ |
| [wireframes/market-analysis-wireframe.html](./wireframes/market-analysis-wireframe.html) | Project Market Analysis (PLYNK-IO) | ✅ |

**Live preview:** https://celest-hearth-mw2r.here.now/

## Key Decisions

- Proposals are the central artifact — all discovery outputs land here
- Three scan modes: Open (new ideas), Competitive (gaps), Feature (existing projects)
- Two research depths: Quick (Brave Search) and Deep (multi-pass with LLM analysis)
- Proposals route to Ideas Lab (new ideas) or Project Chat (feature ideas)
- Project validation: "Market Analysis" on existing/imported projects (monetisation, competitors, go-to-market)
- Cron OR manual trigger for all scans
- Budget-controlled — per-scan cost caps, tracked in credits system

## Dependencies on Existing PS

- Ideas Lab (idea creation, canvas pre-population)
- Project Chat (feature proposals route here)
- Credits/Cost API (budget tracking)
- Settings page (scan configuration)
- Dashboard (proposal notifications)

_Created: 2026-04-02_
