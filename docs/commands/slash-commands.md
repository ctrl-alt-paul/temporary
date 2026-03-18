# OpenClaw slash commands reference

Commands are handled by the gateway. Most must be sent as a **standalone message** starting with `/`. The host-only bash command uses `! ` (with `/bash ` as an alias).

**Authorization:** Set via `commands.allowFrom` or channel allowlists and `commands.useAccessGroups`. Unauthorized senders see directives/commands treated as plain text.

**Directives** (e.g. `/think`, `/model`) can appear inline in a message; they are stripped before the model sees the rest. **Commands** are typically standalone `/...` messages.

---

## Session and run control

| Command | Description |
|--------|-------------|
| `/new [model]` | Start a fresh session (reset context in-place). Optional model hint (e.g. `/new opus`). Same session key. |
| `/reset` | Alias for `/new`. |
| `/stop` | Halt current execution (abort run). |
| `/restart` | Restart (enabled by default; `commands.restart: false` to disable). |
| `/compact [instructions]` | Trigger message compaction. Text-only. |

---

## Model and behavior (directives)

| Command | Description |
|--------|-------------|
| `/model`, `/models` | Select or list LLM (e.g. `/model opus`, `/model list`, `/model openai/gpt-5.2`). |
| `/think`, `/thinking`, `/t` | Set reasoning depth (choices depend on model/provider). |
| `/fast status\|on\|off` | Fast mode. Omit arg to see current state. |
| `/verbose on\|full\|off`, `/v` | Toggle debugging visibility. |
| `/reasoning on\|off\|stream`, `/reason` | Separate reasoning message (e.g. `Reasoning:` prefix). |
| `/queue` | Queue options (e.g. `debounce:2s cap:25`). Send `/queue` to see current. |
| `/elevated on\|off\|ask\|full`, `/elev` | Exec elevation; `full` skips exec approvals. |
| `/exec host= security= ask= node=` | Exec config. Send `/exec` to show current. |

---

## Info and help

| Command | Description |
|--------|-------------|
| `/help` | Display help. |
| `/commands` | Show all available commands. |
| `/status` | Current status (e.g. provider usage/quota). |
| `/whoami`, `/id` | Show sender id. |
| `/context [list\|detail\|json]` | Explain context; `detail` shows per-file/tool/skill/system sizes. |
| `/usage off\|tokens\|full\|cost` | Per-response usage footer or local cost summary. |

---

## Config and admin (owner-only; many off by default)

| Command | Description | Config flag |
|--------|-------------|------------|
| `/config show\|get\|set\|unset` | Read/write `openclaw.json`. | `commands.config: true` |
| `/debug show\|set\|unset\|reset` | Runtime overrides (not persisted). | `commands.debug: true` |
| `/plugins list\|show\|enable\|disable` | Plugin discovery and toggles. | `commands.plugins: true` |
| `/mcp show\|get\|set\|unset` | OpenClaw MCP server config. | `commands.mcp: true` |
| `/send on\|off\|inherit` | Toggle message sending. | owner-only |
| `/allowlist` | List/add/remove allowlist entries. | `commands.config: true` for add/remove |

---

## Other commands

| Command | Description |
|--------|-------------|
| `/skill [input]` | Run a skill by name. |
| `/btw` | Ephemeral side question (not written to history; doesn’t change context). |
| `/approve allow-once\|allow-always\|deny` | Resolve exec approval prompts. |
| `/export-session [path]`, `/export` | Export current session to HTML. |
| `/tell`, `/steer` | Steer a running sub-agent. |
| `/kill` | Abort one or all running sub-agents (no confirmation). |
| `/acp` | ACP runtime (spawn/cancel/steer/close/status/…). |
| `/subagents list\|kill\|log\|info\|send\|steer\|spawn` | Sub-agent control. |
| `/focus`, `/unfocus`, `/agents` | Discord thread binding. |
| `/session max-age`, `/session idle` | Thread max-age / idle unfocus. |
| `/dock-slack`, `/dock-discord`, `/dock-telegram` | Switch replies to that channel. |
| `/tts off\|always\|inbound\|tagged\|status\|…` | TTS control. |
| `/activation mention\|always` | Groups only. |

---

## Bash (host-only)

| Command | Description | Config |
|--------|-------------|--------|
| `! ` | Run host shell command (one at a time). | `commands.bash: true` + tools.elevated |
| `/bash ` | Alias for `! `. | Same |
| `!stop`, `/bash stop` | Stop running bash job (optional `sessionId`). | |
| `!poll`, `/bash poll` | Check output/status (optional `sessionId`). | |

---

## Notes

- **Optional `:`** — Many commands accept `:` before args (e.g. `/think: high`, `/help:`).
- **Inline shortcuts** — `/help`, `/commands`, `/status`, `/whoami` can be embedded in a message; they run and are stripped, rest goes to the model.
- **Command-only** — Unauthorized command-only messages are ignored; inline `/...` is treated as plain text.
- **New chat** — In Mission Control, “New Chat” sends `/new` to the current session (Option A); no new session key.

Source: [OpenClaw Slash commands](https://docs.clawd.bot/tools/slash-commands).
