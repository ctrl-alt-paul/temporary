# 10f — Left Rail

240px collapsible sidebar within the Dex HQ page. Two sections: Projects and Sessions.

---

## 1. Component

**File:** `src/features/dex/components/LeftRail.tsx`

Collapsible: 240px expanded → 56px collapsed (icon-only). Toggle button at bottom (same pattern as global Sidebar).

---

## 2. Projects section

**Data:** `GET /api/dex/read/projects` (existing — returns all projects with status).

Each project card:

```tsx
<ProjectCard
  project={project}
  selected={selectedProjectId === project.id}
  onSelect={() => selectProject(project.id)}
  onModeChange={(mode) => updateMode(project.id, mode)}
  onNavigate={() => navigate(`/projects/${project.id}`)}
/>
```

**ProjectCard layout:**
- Colour dot (from `project.colour` or fallback)
- Project name (truncated)
- Live status line: "idle" / "Knox building" / "waiting on gate" — derived from active tasks/jobs
- Mode dropdown: `<Select>` with manual/supervised/autonomous/continuous. On change: `POST /api/dex/invoke` with `{ tool: 'set_autonomy_mode', input: { project_id, mode }, ctx: { actor: 'ceo' } }`
- `↗` button → `navigate(`/projects/${project.id}`)`

Click on card (not dropdown, not `↗`) → filters chat sessions and activity feed to that project. Visual: selected state with left border accent.

**Live status resolution:** Query active tasks for the project. Priority: `in_progress` task → show agent + task type. `pending_approval` → "waiting on gate". No active → "idle".

---

## 3. Sessions section

**Data:** `dex_sessions` table via new `GET /api/dex/sessions` endpoint.

**Hook:** `src/features/dex/hooks/useDexSessions.ts`

Sessions list:
- `· Global` — always first, always present. Created on first Dex HQ visit if not exists.
- `· {Project Name}` — one per project with Dex HQ interaction. Auto-created on first message scoped to that project.
- `· [+ New ad-hoc]` — button at bottom. Opens `InputDialog` for session name. Creates `type = 'adhoc'` session.

Each session row:
- Name (Global / project name / user-given title)
- Unread badge (count of `dex_messages` since last `last_active_at` update)
- Right-click context menu: Archive, Rename, Delete (ad-hoc only)

Selected session: highlighted with `bg-bg-tertiary text-accent-cyan`.

**Auto-creation of per-project sessions:** When user sends a message with `@ProjectName` mention from Global session, and no per-project session exists, one is auto-created and the message routes there.

---

## 4. Collapsed state

When collapsed (56px):
- Projects: colour dots only (no text)
- Sessions: first letter of session name
- Tooltip on hover shows full name
- `[+ New ad-hoc]` becomes a `+` icon

---

## 5. API endpoints needed

**New route:** `server/routes/dexSessions.js`

```
GET    /api/dex/sessions                → list non-archived, non-system sessions
POST   /api/dex/sessions                → create session { type, project_id?, title? }
PATCH  /api/dex/sessions/:id            → update { title?, archived?, last_active_at? }
DELETE /api/dex/sessions/:id            → hard delete (ad-hoc only)
GET    /api/dex/sessions/:id/messages   → paginated messages for a session
POST   /api/dex/sessions/:id/messages   → add message { role, body, plan_json?, meta_json? }
```

**Service:** `server/services/dex/sessionService.js` — CRUD backed by `dex_sessions` + `dex_messages` tables.

_Last updated: 2026-04-16_
