# OpenClaw commands

Reference for slash commands and directives that the OpenClaw gateway treats as actions when sent as chat messages.

## Purpose

Mission Control sends messages via `chat.send`. Any message starting with `/` (and some with `!`) is interpreted by the gateway as a command or directive, not as user text to the model.

## Contents

- [Slash commands](./slash-commands.md) — Full list and usage (session, model, config, etc.)

## Usage in Mission Control

- **New Chat:** Sends `/new` to the current session via `chat.send` (resets context in-place; same session key).
- **User-typed commands:** You can type e.g. `/status`, `/model list`, `/help` in the message box and send; the gateway handles them and does not pass them to the model.
- Commands are gateway-controlled; enable/disable and allowlists are in OpenClaw config (`commands.*`).

## Source

OpenClaw docs: [Slash commands](https://docs.clawd.bot/tools/slash-commands).
