# 10b — Settings Backend

Wire all hardcoded values to `dex_settings` KV store. Add API routes for the settings UI.

---

## 1. New API routes

**File:** `server/routes/dexSettings.js`

```
GET  /api/dex/settings           → settingsService.listAll()
GET  /api/dex/settings/:key      → settingsService.get(key)
PUT  /api/dex/settings/:key      → settingsService.set(key, req.body.value)
PUT  /api/dex/settings           → bulk update { settings: { key: value, ... } }
```

Validation: reject unknown keys (maintain an allowlist in the route). Reject invalid types per key (e.g. `heartbeat_event_poll_sec` must be a positive integer).

---

## 2. Hardcode → settings.get() migration

Each service currently hardcodes a value that should read from settings. Changes are small — replace the constant with a `settings.get()` call.

| Service file | Current hardcode | Replace with |
|---|---|---|
| `dex/heartbeatService.js:28` | `const FAST_TICK_MS = 5_000` | `settings.get('heartbeat_event_poll_sec', 5) * 1000` |
| `dex/heartbeatService.js:30` | `const STALL_THRESHOLD_MINUTES = 60` | `settings.get('heartbeat_stall_scan_min', 60)` |
| `dex/heartbeatService.js:29` | `const RECONCILE_INTERVAL_MS = 5 * 60 * 1000` | `settings.get('heartbeat_reconcile_min', 5) * 60 * 1000` |
| `notificationDispatcher.js` | hardcoded severity→channel map | Read `settings.get('escalation_routing', DEFAULT)` |
| `notificationDispatcher.js` | hardcoded bundle window | Read `settings.get('notification_bundle_window_min', 5)` |
| `dex/toolbelt.js` | implicit concurrency cap from agent_config | Also check `settings.get('global_concurrency_cap', 6)` |

**Pattern:** Read setting at tick/call time (not module load). This means changes take effect without server restart.

```js
// Before
const FAST_TICK_MS = 5_000

// After
function getFastTickMs() {
  return settings.get('heartbeat_event_poll_sec', 5) * 1000
}
```

For the heartbeat, since it uses `setInterval`, re-read the interval on each tick and only recreate the timer if it changed.

---

## 3. Settings key validation

**File:** `server/routes/dexSettings.js`

Maintain a `SETTINGS_SCHEMA` map that defines type + constraints per key:

```js
const SETTINGS_SCHEMA = {
  default_autonomy_mode: { type: 'string', enum: ['manual','supervised','autonomous','continuous'] },
  global_concurrency_cap: { type: 'integer', min: 1, max: 20 },
  heartbeat_event_poll_sec: { type: 'integer', min: 1, max: 300 },
  dex_chat_engine: { type: 'string', enum: ['openclaw','claude-code','codex','cursor'] },
  dex_chat_model: { type: 'string_or_null' },
  persona_prompt: { type: 'string_or_null' },
  danger_zone_allowlist: { type: 'object' },
  escalation_routing: { type: 'object' },
  // ... all 26 keys
}
```

PUT rejects keys not in the schema. PUT rejects values that fail type/constraint check. GET returns all keys with their current values + schema metadata (so the UI can render appropriate inputs).

---

## 4. Frontend service

**File:** `src/services/DexSettingsService.ts`

```ts
export async function listSettings(): Promise<DexSetting[]>
export async function getSetting(key: string): Promise<DexSettingValue>
export async function updateSetting(key: string, value: unknown): Promise<void>
export async function bulkUpdateSettings(settings: Record<string, unknown>): Promise<void>
```

**Types file:** `src/types/dexSettings.ts` — `DexSetting`, `DexSettingValue`, `DexSettingsSchema`.

_Last updated: 2026-04-16_
