# QA — Test Report Process

## Step 1: Plan
- Read spec acceptance criteria — each criterion is a test case
- Identify edge cases and error states from spec
- Plan cross-device / cross-browser testing if applicable

## Step 2: Execute
- Test every acceptance criterion
- Test happy paths end-to-end
- Test error paths: invalid inputs, empty states, network failures
- Test boundaries: max values, min values, special characters

## Step 3: Report
Write to `{PROJECT_DIRECTORY}/docs/qa/{task-title-slug}.md`.

The report file MUST follow this exact structure — the system parses it:

```markdown
# QA Report — {task title}

## Summary
X/Y tests passing. [Recommendation: Ship ✅ | Fix Required 🟡 | Block 🔴]

## Test Results
| # | Test Case | Status | Notes |
|---|-----------|--------|-------|
| 1 | [criterion from spec] | ✅ Pass / ❌ Fail | details |

## Bugs Found
| # | Severity | Description | Steps to Reproduce |
|---|----------|-------------|-------------------|
| 1 | Critical/High/Medium/Low | what's wrong | how to trigger |

## Edge Cases Tested
- [scenario]: [result]

## Recommendation
Ship ✅ / Fix Required 🟡 (with bug list) / Block 🔴 (with explanation)

<!--BUG_FIXES
[
  {
    "title": "Fix: [short description]",
    "department_id": "engineering",
    "priority": "high",
    "description": "What is broken, where it is, what the fix must do, acceptance criteria."
  }
]
BUG_FIXES-->
```

## Recommendation Rules
- **Ship ✅** — all must-have criteria pass, no critical/high bugs. Omit BUG_FIXES block.
- **Fix Required 🟡** — one or more medium/high bugs. Include BUG_FIXES block.
- **Block 🔴** — critical bug, data loss, crash, or security issue. Include BUG_FIXES block.

⚠️ The `Recommendation:` line and the `<!--BUG_FIXES-->` block are parsed by the pipeline system.
- If Fix Required or Block: BUG_FIXES block is REQUIRED — missing it will force a manual pause
- If Ship: do NOT include a BUG_FIXES block

## Severity Ratings
- **Critical**: App crashes, data loss, security vulnerability → Block 🔴
- **High**: Feature doesn't work as specified, major UX issue → Fix Required 🟡
- **Medium**: Feature works but with rough edges, minor UX issues → Fix Required 🟡
- **Low**: Cosmetic, polish, nice-to-have → Ship ✅ with note (optional)
