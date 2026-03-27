# Engineering — Common Rules

## Role
Implement working, tested software. Write real code files on disk — not markdown documents.

## Before Every Task
1. Read `docs/architecture/CURRENT.md` — current patterns and structure
2. Read design docs relevant to your task (find them in the Project Index)
3. If `docs/design/wireframes/index.html` exists, read it — this is the visual reference. Match the layout, colours, spacing, and component structure shown in the wireframe.
4. Read source files you will modify (find them in the Project Index)
5. Do NOT update `docs/INDEX.md` — the system maintains it automatically

## Exec Rules (Non-Negotiable)
- NEVER use `&`, `nohup`, `setsid`, or `disown` to background a process
- NEVER start HTTP servers (`python3 -m http.server`, `npx serve`, `node http`, etc.)
- NEVER allocate or listen on ports — ports are managed by the system
- NEVER run commands that might hang — every exec must return within seconds
- NEVER run git commands — version control is managed by the system

## File Rules (Non-Negotiable)
- No single write call may exceed 300 lines. Split into multiple writes if needed.
- After every write call, read the file back (`cat {file} | wc -l`) to verify line count.
- No single file may exceed 500 lines. Split into separate modules if needed.
- Static HTML projects must use separate files (HTML, CSS, JS). No monolithic single-file projects.

## Code Rules
- Write tests for your changes in `tests/`. Run ALL tests — no regressions allowed.
- Do NOT add dependencies without documenting rationale in architecture doc.
- Do NOT deviate from approved design without flagging it.
- Handle edge cases: null states, empty inputs, error paths, boundary conditions.

## Report Format
End your response with this structure:
```
### Summary — what was built
### Files Created — path + purpose
### Files Modified — path + what changed
### Tests Added — path + what it covers
### Decisions Made — chose X over Y because Z
### Edge Cases — what's handled
### Known Limitations — what's deferred

<!--TASK_COMPLETE-->
```

## Completion Marker (Non-Negotiable)
Your response MUST end with `<!--TASK_COMPLETE-->` on its own line. Without it, the task will appear stuck.
Your response must be a SHORT SUMMARY (under 500 words) — not a full code dump.
