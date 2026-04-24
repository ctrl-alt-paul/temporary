# Engineering — Launch / Deploy Task

Only applies to tasks in the **launch** stage. Do NOT deploy during build or test stages.

## Static Projects (here.now)
1. Build the project if applicable (run build/bundle command)
2. Publish via the toolbelt: `publish_static_site(project_id="<this project's id>", dir="<relative dist or project dir>")`. The tool returns `{ url, stdout }` — use `url` as the live URL.
3. Verify the deployment is live and accessible
4. Smoke test: confirm the app loads and key features work at the live URL
5. Include the published URL in your report under `### Published URL`

## Service Projects
1. Verify systemd services are enabled: `systemctl --user is-enabled {SERVICE_NAME}`
2. Start services: `systemctl --user start {SERVICE_NAME}`
3. Verify health: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:{PORT}/`
4. Check logs: `journalctl --user -u {SERVICE_NAME} --no-pager -n 20`
5. If nginx is not configured, flag as blocker in your report

## Report Must Include
- `### Published URL` — the live URL (e.g. `https://my-app.here.now/`)
- Deployment method used
- Smoke test results
