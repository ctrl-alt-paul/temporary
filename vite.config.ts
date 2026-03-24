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
    // Bind to localhost only — nginx handles LAN and Tailscale HTTPS
    host: '127.0.0.1',
    // Allow all hosts — requests arrive via nginx with original Host header
    allowedHosts: true,
    // HMR disabled — remote access through nginx can't proxy Vite's HMR WebSocket.
    // Developers on localhost still get HMR; remote users just need to refresh manually.
    hmr: false,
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
