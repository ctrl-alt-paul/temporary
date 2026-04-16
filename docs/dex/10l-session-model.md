# 10l — Session Model & Memory Architecture

Session lifecycle, memory layers, lazy summarisation, notes compaction.

---

## 1. Session types

| Type | Creation | Scope | Project ID | Purpose |
|---|---|---|---|---|
| `global` | Auto on first visit | All projects | NULL | Default home, cross-project ops, strategic |
| `project` | Auto on first interaction | One project | Set | Project-specific conversation |
| `adhoc` | Manual via [+ New] | User-defined | Optional | Topic-scoped ("Q3 planning") |
| `system` | By ledger/toolbelt | Internal | Optional | Not shown in UI — internal tracking |

---

## 2. Session lifecycle

### Creation
- **Global**: `ensureGlobalSession()` called on DexHqPage mount. Creates if not exists (one global session per installation).
- **Project**: auto-created when user sends a message with `@ProjectName` or selects a project in the left rail and sends a message. Also auto-created when Dex initiates a project-specific message.
- **Ad-hoc**: manual creation via [+ New ad-hoc] button → `InputDialog` for title.

### Session selection
- Left rail click → set `activeSessionId` in `useDexSessions` hook
- URL param: `/dex?session={id}` for deep-linking

### Archive
- Right-click → Archive on any session. Sets `archived = 1`.
- Archived sessions disappear from sidebar but remain in DB.
- Ad-hoc sessions: "Delete" option hard-deletes (with confirmation).

### Dex-initiated message routing
Dex/heartbeat writes `dex_messages` to the appropriate session:
- Cross-project event → Global session
- Project-specific event → that project's session (create if needed)
- Unread badge incremented on the target session

---

## 3. Memory layers (spec §3.2)

| Layer | Storage | Loaded when | Budget |
|---|---|---|---|
| Persona prompt | `dex_settings['persona_prompt']` | Always (injected as system prompt prefix) | ~1k tokens |
| Global memory | `dex_global_notes` table | Always | ~2k tokens |
| Project memory | `dex_project_notes` table | When scoped to project | ~3k tokens |
| Session history | `dex_messages` table | For active session | ~8k verbatim + 1k summary |
| Ledger context | `audit_log` query | On demand | ~2k tokens |
| Live state | heartbeat in-memory | Always | ~1k tokens |

**Total context budget per Dex invocation: ~18k tokens.** Enforced by the context injection logic in the chat stream route.

---

## 4. Context injection

When sending a message to Dex (either transport), the backend prepends context:

**First turn in session:**
```
{persona_prompt}

--- Global Memory ---
{dex_global_notes (latest, up to 2k tokens)}

--- Project Memory --- (if project-scoped)
{dex_project_notes for this project (up to 3k tokens)}

--- Session Summary --- (if session has been summarised)
{dex_sessions.summary}

--- Recent Activity ---
{last 24h activity summary from readActivity()}

---

CEO:
{user message}
```

**Continuation (--resume or same WS session):**
Gap-line only (session context already in the CLI/OC session). Unless `last_active_at` gap exceeds threshold (`dex_settings['session_summarisation_threshold']` hours equivalent), then re-inject full context.

---

## 5. Lazy summarisation

**Trigger:** When session's verbatim message count × average token estimate exceeds `dex_settings['session_summarisation_threshold']` (default 10k tokens).

**Process:**
1. Backend job (triggered by message insert or periodic check)
2. Oldest messages rolled off (not deleted — kept in DB but excluded from context window)
3. Summary generated: send oldest messages to a cheap model (minimax/codex) with prompt "Summarise this conversation"
4. Summary stored in `dex_sessions.summary`
5. Session notes extracted and appended to `dex_project_notes` or `dex_global_notes`

**Implementation:** `server/services/dex/summarisationService.js`

---

## 6. Notes compaction

**Trigger:** `dex_settings['notes_compaction_cadence_hours']` (default 24h). Run by the heartbeat slow-tick.

**Process:**
1. Read all non-pinned notes for a scope (global or project)
2. If total exceeds ~3k tokens, send to cheap model with prompt "Compact these notes, preserving key facts"
3. Replace with single compacted note, set `compacted_from_ids` to the originals
4. Pinned notes are never compacted

**Implementation:** Already partially exists in `dex/memoryService.js` — the `compact_notes` toolbelt tool. Wire it to the heartbeat timer.

_Last updated: 2026-04-16_
