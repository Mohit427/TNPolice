import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'

// Page elements are made through src/lang, which puts them in Tamil when that is the chosen language
const lang = fileURLToPath(new URL('./src/lang/jsx-runtime.js', import.meta.url))

export default defineConfig({
  plugins: [react({ jsxImportSource: '@lang' })],
  resolve: { alias: { '@lang/jsx-runtime': lang, '@lang/jsx-dev-runtime': lang } },
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 900 },
  server: { proxy: { '/api': 'http://127.0.0.1:8000' } },
})
