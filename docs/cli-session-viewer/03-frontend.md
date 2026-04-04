# 03 — Frontend

## Chat Page Changes

### ToolCallBlock Enhancement

When a ToolCallBlock's `toolName` is `exec` and the `input` contains a recognised CLI agent command (`claude`, `cursor`, `codex`), show a "Session" button alongside the existing expand/collapse.

```tsx
// In ToolCallBlock or a wrapper in ChatPage
const isCliAgent = toolName === 'exec' && 
  typeof input === 'object' && 
  /\b(claude|cursor|codex)\b/.test(input.command || '')

{isCliAgent && watchSessionId && (
  <button onClick={() => setCliViewer(watchSessionId)}>
    <Terminal className="w-3 h-3" /> Session
  </button>
)}
```

### Session ID Detection

Two approaches to link a tool call to a watch session:

**Option A: Dex includes session ID in output**
After creating the watch session, Dex includes the session ID in a follow-up message or the tool result. The Chat page parses it from tool_result content.

**Option B: PS scans for active sessions**
Chat page polls `GET /api/cli-watch` for active sessions. When a new one appears during an active tool call, auto-link it. Simple but slightly racy.

**Recommended: Option A** — explicit and reliable. Dex already follows a multi-step pattern (setsid + check). Adding a register call is trivial.

### Dialog Integration

Reuse `CliSessionDialog` with a new data source:

```tsx
// Current: reads from task transcript endpoint
queryFn: () => fetch(`/api/tasks/${taskId}/transcript?attempt=${attempt}`)

// New mode: reads from cli-watch endpoint  
queryFn: () => fetch(`/api/cli-watch/${watchSessionId}/transcript`)
```

Add a `source` prop to CliSessionDialog:
```tsx
interface CliSessionDialogProps {
  // Existing
  taskId?: string
  attempt?: number
  // New
  watchSessionId?: string  // if set, reads from /api/cli-watch/ instead
  isLive?: boolean
  onClose: () => void
}
```

The dialog rendering is identical — same event parsing, same ToolCallBlock expansion, same scroll behaviour. Only the data source changes.

### Raw Log Fallback

If the session is `.log` (not `.jsonl`), show a simple scrolling terminal-style viewer:

```tsx
function RawLogViewer({ sessionId }: { sessionId: string }) {
  // Poll /api/cli-watch/:id/log?offset=N
  // Render as <pre> with auto-scroll
  // Reuse useAutoScroll hook
}
```

This is the fallback for non-structured output (e.g. Codex which may not support stream-json).

### State Management

```tsx
// In ChatPage
const [cliViewer, setCliViewer] = useState<string | null>(null)  // watch session ID

// Render
{cliViewer && (
  <CliSessionDialog
    watchSessionId={cliViewer}
    isLive={true}
    onClose={() => setCliViewer(null)}
  />
)}
```

## No Changes Needed

- SessionViewerDialog — only for OC gateway sessions, not relevant here
- PipelineLogDialog — pipeline-specific, not relevant
- Existing CliSessionDialog rendering — all reused as-is

_Created: 2026-04-04_
