/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 9090,
    // Fail loud if 9090 is taken instead of silently drifting to 9092 —
    // the SPA (served by nginx proxy) assumes the dev server is on the
    // configured port, and the browser's HMR client reconnects to the
    // port it was loaded from. A drifted Vite leaves the frontend showing
    // the "dev server unreachable" overlay with no obvious cause.
    strictPort: true,
    // Bind to localhost only — nginx handles LAN and Tailscale HTTPS
    host: '127.0.0.1',
    // Allow all hosts — requests arrive via nginx with original Host header
    allowedHosts: true,
    // HMR WebSocket — use the Vite dev server directly
    hmr: true,
    // Proxy gateway WebSocket to our backend (backend holds OpenClaw connection; no browser Origin issue)
    proxy: {
      '/gateway-ws': {
        target: 'http://127.0.0.1:9091',
        ws: true,
        changeOrigin: true,
        secure: false,
      },
      '/api': {
        target: 'http://127.0.0.1:9091',
        changeOrigin: true,
        secure: false,
        // Long timeout for SSE streams — CLI review sessions can take
        // several minutes while the agent reads files and thinks.
        timeout: 600_000,
      },
    },
  },
  preview: {
    port: 9093,
    host: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
  },
})
