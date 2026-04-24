# Ops — Deploy Process

## Static Projects (here.now)
1. Verify build output exists (dist/ or project root files)
2. Publish via the toolbelt: `publish_static_site(project_id="<this project's id>", dir="<relative build or project dir>")`. The tool returns `{ url, stdout }` — use `url` as the live URL.
3. Verify the deployment is live: `curl -s -o /dev/null -w '%{http_code}' {URL}` → 200
4. Smoke test: confirm app loads and key features work
5. Include `### Published URL` in your report

## Service Projects
1. Verify systemd units exist and are enabled: `systemctl --user is-enabled {SERVICE_NAME}`
2. Start services: `systemctl --user start {SERVICE_NAME}`
3. Verify running: `systemctl --user is-active {SERVICE_NAME}` → active
4. Health check: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:{PORT}/` → expected status
5. Check logs: `journalctl --user -u {SERVICE_NAME} --no-pager -n 20` → no errors
6. Verify nginx proxy: `curl -s -o /dev/null -w '%{http_code}' https://{TAILSCALE_HOST}/{path}/` → 200
7. If systemd or nginx is not configured, **flag as blocker** — PS auto-setup should have handled it

## Report Template
Write to `{PROJECT_DIRECTORY}/docs/ops/{task-title-slug}.md`:
```markdown
# Deploy Report — {task title}
## Deployment Method — how it was deployed
## Health Checks — what was tested and results
## Published URL — live URL (if applicable)
## Issues — any problems encountered
```
