/**
 * Terminal WebSocket service — spawns a PTY per connection and bridges I/O.
 */
import pty from 'node-pty'

/**
 * Handle an upgraded WebSocket connection for terminal access.
 * @param {import('ws').WebSocket} ws
 */
export function handleTerminalConnection(ws) {
  const shell = process.env.SHELL || '/bin/bash'

  const term = pty.spawn(shell, [], {
    name: 'xterm-256color',
    cols: 80,
    rows: 24,
    cwd: process.env.HOME || '/home/paul',
    env: {
      ...process.env,
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
    },
  })

  console.log(`[Terminal] PTY spawned (pid=${term.pid})`)

  // PTY → WS
  term.onData((data) => {
    if (ws.readyState === 1) ws.send(data)
  })

  term.onExit(({ exitCode }) => {
    console.log(`[Terminal] PTY exited (code=${exitCode})`)
    if (ws.readyState === 1) ws.close(1000, 'Shell exited')
  })

  // WS → PTY
  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString())
      if (msg.type === 'input' && typeof msg.data === 'string') {
        term.write(msg.data)
      } else if (msg.type === 'resize' && typeof msg.cols === 'number' && typeof msg.rows === 'number') {
        term.resize(Math.max(1, msg.cols), Math.max(1, msg.rows))
      }
    } catch {
      // Non-JSON data — ignore
    }
  })

  ws.on('close', () => {
    console.log(`[Terminal] WS closed, killing PTY (pid=${term.pid})`)
    term.kill()
  })

  ws.on('error', (err) => {
    console.error(`[Terminal] WS error:`, err.message)
    term.kill()
  })
}
