# Engineering — Testing: Service Projects

Service projects run as systemd user services (Node.js, Python, etc.).

## How to Test
1. Start the service: `systemctl --user start {SERVICE_NAME}`
2. Verify running: `systemctl --user is-active {SERVICE_NAME}` → must return `active`
3. Wait for startup: `sleep 3`
4. Test endpoint: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:{PORT}/` → expected status
5. Check for errors: `journalctl --user -u {SERVICE_NAME} --no-pager -n 20`
6. Run project tests (e.g. `npm test`, `npx vitest run`)
7. Stop when done: `systemctl --user stop {SERVICE_NAME}`

Your prompt includes `SERVICE_NAME` and `PORT`. For multi-service projects, start the services listed in your testing instructions.

## If No Systemd Service Exists
- Flag it as a blocker in your report
- Do NOT start the app manually via `node`, `npm start`, `python`, etc.

## Do NOT
- Do NOT start the app with raw exec (`node server.js &`, `npm start &`, etc.)
- Do NOT create your own systemd service files — that is handled by the system
- Do NOT allocate ports — the port is pre-assigned and provided in your prompt
