# Engineering — Testing: Static Projects

Static projects are multi-file HTML/CSS/JS with no server or build pipeline.

## How to Test
1. Verify files exist: `ls -la {file}`
2. Validate HTML structure: `grep -c '<!DOCTYPE html>' {file}` → must return 1
3. Check for required elements: `grep` for `<canvas>`, `<script>`, etc. as specified
4. Check file is not empty: `wc -c {file}` → must be > 0
5. Preview test: `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:9091/preview/{PROJECT_ID}/{filename}` → must return 200
6. Content check: `curl -s http://127.0.0.1:9091/preview/{PROJECT_ID}/{filename} | head -5`
7. Run any tests in `tests/` directory

Your prompt includes `PROJECT_ID` for constructing preview URLs.

## Do NOT
- Do NOT start any HTTP server (`python3 -m http.server`, `npx serve`, `node http`, etc.)
- Do NOT allocate or listen on any port
- The `/preview/` endpoint already serves your project files — use it
