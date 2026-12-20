/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Dev: /api/* -> the FastAPI backend, so no CORS setup is needed. Production calls VITE_API_URL instead (src/api.ts).
  // Component tests: Vitest in a simulated browser (jsdom), with Testing Library.
  // three.js alone is about 620 kB and loads on demand (the Start backdrop and the 3D view), so warn only above that.
  build: { chunkSizeWarningLimit: 650 },
  test: { environment: 'jsdom', setupFiles: ['./src/test/setup.ts'] },
  server: {
    proxy: {
      '/api': { target: 'http://127.0.0.1:8000', rewrite: (path) => path.replace(/^\/api/, '') },
    },
  },
})
