/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Dev: /api/* -> the FastAPI backend, so no CORS setup is needed.
  // shortcut: deploy (Vercel) needs a rewrite or VITE_API_URL pointing at the backend.
  // Component tests: Vitest in a simulated browser (jsdom), with Testing Library.
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'] },
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', rewrite: (path) => path.replace(/^\/api/, '') },
    },
  },
})
