# R18: Backend SSE Utility Extraction

**Phase:** 2
**Effort:** S
**Risk:** Low
**Dependencies:** None
**Blocked by:** None
**Unblocks:** R30

## Current State
- File(s):
  - `server/index.js` (2,449 lines) -- SSE header setup at lines 979-983 and lines 1880-1884
  - `server/services/taskRunnerService.js` (2,103 lines) -- SSE client management at lines 97-145 (`sseClients` Map, `emitProgress()`, `addSseClient()`)
- Violations: SSE header setup is duplicated at two locations in index.js with slightly different header sets. SSE client lifecycle management (Map of client Sets, cleanup on disconnect, broadcast loop) is embedded in taskRunnerService.js as infrastructure rather than being a reusable utility. See backend audit Section 6.6 and Section 9.4.

Duplication details:
- `index.js:979-983` (project-chat SSE stream): sets `Content-Type`, `Cache-Control`, `Connection`, `Access-Control-Allow-Origin`, `Access-Control-Allow-Methods`, `Access-Control-Allow-Headers`
- `index.js:1880-1884` (pipeline events SSE): sets `Content-Type`, `Cache-Control`, `Connection`, `Access-Control-Allow-Origin` (missing `Allow-Methods` and `Allow-Headers`)
- `taskRunnerService.js:97-130` (`emitProgress`): formats and writes SSE events, manages persistence to pipeline log
- `taskRunnerService.js:135-145` (`addSseClient`): registers response objects in a Map keyed by projectId, handles cleanup on `close`

## What To Do

1. **Create `server/utils/sse.js`** with 3 exported functions:

   a. **`setupSseResponse(res)`:**
      - Write the SSE headers to the response: `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`, plus CORS headers (`Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods`, `Access-Control-Allow-Headers: Content-Type`).
      - Call `res.writeHead(200, headers)`.
      - Optionally send an initial `event: connected\ndata: {}\n\n` message (make this configurable via a boolean param `sendConnected = false`).
      ```js
      export function setupSseResponse(res, { sendConnected = false } = {}) {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        })
        if (sendConnected) {
          res.write('event: connected\ndata: {}\n\n')
        }
      }
      ```

   b. **`formatSseEvent(event, data)`:**
      - Return the formatted SSE string: `` `event: ${event}\ndata: ${JSON.stringify(data)}\n\n` ``.
      - This extracts the formatting logic from `emitProgress` (taskRunnerService.js line 115).
      ```js
      export function formatSseEvent(event, data) {
        return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
      }
      ```

   c. **`createSseClientManager()`:**
      - Return an object with `addClient(key, res)`, `removeClient(key, res)`, `broadcast(key, event, data)`, and `getClientCount(key)` methods.
      - Internally maintain a `Map<string, Set<ServerResponse>>`.
      - `addClient` registers the response and attaches a `close` event listener to auto-remove.
      - `broadcast` writes the formatted SSE event to all clients for the given key, with try/catch per client.
      ```js
      export function createSseClientManager() {
        const clients = new Map()
        return {
          addClient(key, res) {
            if (!clients.has(key)) clients.set(key, new Set())
            clients.get(key).add(res)
            res.on('close', () => {
              const set = clients.get(key)
              if (set) {
                set.delete(res)
                if (set.size === 0) clients.delete(key)
              }
            })
          },
          broadcast(key, event, data) {
            const set = clients.get(key)
            if (!set) return 0
            const payload = formatSseEvent(event, data)
            for (const res of set) {
              try { res.write(payload) } catch { /* client disconnected */ }
            }
            return set.size
          },
          getClientCount(key) {
            return clients.get(key)?.size || 0
          },
        }
      }
      ```

2. **Refactor `server/services/taskRunnerService.js`:**
   - Add import: `import { createSseClientManager, formatSseEvent } from '../utils/sse.js'`
   - Replace the `sseClients` Map (line 98) and the `addSseClient` function (lines 135-145) with a module-level `const sseManager = createSseClientManager()`.
   - Export `addSseClient` as a thin wrapper: `export function addSseClient(projectId, res) { sseManager.addClient(projectId, res) }`.
   - Refactor `emitProgress` (lines 105-130) to use `sseManager.broadcast(projectId, event, data)` instead of the manual iteration loop (lines 114-118). Keep the pipeline log persistence logic (lines 121-129) in place -- that is domain-specific, not SSE infrastructure.
   - Update the logging at lines 111-113 to use `sseManager.getClientCount(projectId)` instead of manually checking `clients.size`.

3. **Refactor `server/index.js` at line 979-983 (project-chat SSE):**
   - Add import: `import { setupSseResponse } from './utils/sse.js'` (adjust path relative to index.js location).
   - Replace the 5-line `res.writeHead(200, { ... })` block at lines 979-983 with `setupSseResponse(res)`.

4. **Refactor `server/index.js` at line 1880-1884 (pipeline events SSE):**
   - Replace the 4-line `res.writeHead(200, { ... })` block at lines 1880-1884 with `setupSseResponse(res, { sendConnected: true })`.
   - Remove the separate `res.write("event: connected\ndata: {}\n\n")` call at line 1886 (now handled by `setupSseResponse`).

## New Files Created
| File | Purpose | Est. Lines |
|------|---------|-----------|
| `server/utils/sse.js` | SSE response setup, event formatting, and client lifecycle management | ~50 |

## Files Modified
| File | Change |
|------|--------|
| `server/services/taskRunnerService.js` | Replace `sseClients` Map + manual iteration with `createSseClientManager()`; simplify `emitProgress` and `addSseClient` |
| `server/index.js` | Replace 2 inline SSE header blocks (lines 979-983, 1880-1884) with `setupSseResponse()` calls |

## Validation Checklist
- [ ] All tests pass (`npm test`)
- [ ] App builds (`npm run build`)
- [ ] No new TypeScript errors
- [ ] Pipeline events SSE endpoint (`GET /api/pipeline/events`) connects and receives events
- [ ] Project Chat SSE stream (`POST /api/project-chat/:id/stream`) connects and streams responses
- [ ] SSE clients are cleaned up on disconnect (no memory leak)
- [ ] Pipeline log persistence (emitProgress DB writes) still works
- [ ] Multiple SSE clients for the same project all receive broadcast events
- [ ] CORS headers are present on both SSE endpoints

## Notes
- The two SSE header blocks in index.js have slightly different CORS headers. `index.js:979-983` includes `Access-Control-Allow-Methods` and `Access-Control-Allow-Headers` while `index.js:1880-1884` does not. The unified `setupSseResponse` should include all CORS headers for consistency.
- The `emitProgress` function in taskRunnerService.js does two things: (1) broadcast to SSE clients and (2) persist to the pipeline log DB. After refactoring, `emitProgress` should still exist as a domain function that calls `sseManager.broadcast()` and then does the DB persistence. Do not move the DB logic into the SSE utility.
- The `server/utils/` directory may not exist yet. Create it before writing `sse.js`.
- The SSE client manager is currently only used for pipeline events (keyed by projectId). The project-chat SSE stream in index.js does not use the client manager pattern -- it is a single-request stream that ends when the LLM response is complete. Only refactor the header setup for that endpoint, not the client management.
