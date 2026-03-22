# Cost Management

## Philosophy
Token costs are the primary operating expense. Without controls, a single runaway task can burn through budget silently. Every task gets a budget, every overrun gets flagged.

## Budget Structure

### Company Level
- **Monthly token budget**: Set by CEO in Settings
- **Burn rate dashboard**: Real-time spend vs. budget on CEO dashboard
- **Alert thresholds**: 50%, 75%, 90% of monthly budget triggers notification

### Project Level
- **Project budget**: Estimated at brief generation, approved by CEO
- **Phase budgets**: Each phase (spec, design, build, test, launch) gets a slice
- **Actual vs. estimated**: Tracked per phase, visible on project page

### Task Level
- **Task estimate**: Dex estimates token cost before assigning to department
- **Hard cap**: Task cannot exceed 120% of estimate without pausing
- **Overrun protocol**: Pause → notify Dex → Dex decides: extend (within project budget) or escalate to CEO

## Estimation Model

Token estimates are rough but useful. Based on:

| Task Type | Estimate Range |
|---|---|
| Research/analysis | 5,000–15,000 tokens |
| Spec writing | 10,000–30,000 tokens |
| Design spec | 8,000–20,000 tokens |
| Code implementation (small) | 15,000–40,000 tokens |
| Code implementation (medium) | 40,000–100,000 tokens |
| Code implementation (large) | 100,000–300,000 tokens |
| Test plan + execution | 10,000–30,000 tokens |
| Code review | 5,000–15,000 tokens |

These calibrate over time as actual data accumulates. Dex adjusts estimates based on historical accuracy.

## Model Cost Awareness

Different models have different costs. Department model selection considers:

| Model | Cost Tier | Best For |
|---|---|---|
| Claude Opus | $$$ | Complex reasoning, orchestration, critical decisions |
| Claude Sonnet | $$ | Most department work — good balance |
| Claude Haiku / cheaper | $ | Simple formatting, classification, lightweight tasks |

Dex routes sub-tasks to cheaper models when quality isn't sacrificed:
- Formatting/templating → cheaper model
- Analysis/implementation → standard model
- Critical reasoning/orchestration → premium model

## Tracking

### What Gets Tracked
- Input tokens per task
- Output tokens per task
- Model used
- Department
- Project
- Timestamp
- Estimated vs. actual

### Dashboard View
CEO dashboard shows:
- **Monthly burn**: bar chart, actual vs. budget
- **Per-project costs**: breakdown by project
- **Per-department costs**: which departments are expensive
- **Cost efficiency**: estimated vs. actual trending over time
- **Alerts**: any tasks that overran, any budgets approaching limits

## Guardrails

| Rule | Action |
|---|---|
| Task exceeds 120% of estimate | Pause task, notify Dex |
| Project exceeds 80% of budget | Alert CEO |
| Project exceeds 100% of budget | Pause all project work, escalate to CEO |
| Monthly company budget at 90% | Alert CEO, suggest prioritisation |
| Monthly company budget exhausted | Pause all non-critical work |

## Cost Reports

Weekly cost report generated automatically:
- Total spend
- Spend by project
- Spend by department
- Top 5 most expensive tasks
- Budget utilisation %
- Trend vs. previous week

Report delivered to CEO via dashboard notification.

_Created: 2026-03-22_
