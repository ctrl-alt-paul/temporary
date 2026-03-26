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
Write to `{PROJECT_DIRECTORY}/docs/qa/{task-title-slug}.md`:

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
```

## Severity Ratings
- **Critical**: App crashes, data loss, security vulnerability
- **High**: Feature doesn't work as specified, major UX issue
- **Medium**: Feature works but with rough edges, minor UX issues
- **Low**: Cosmetic, polish, nice-to-have improvements
