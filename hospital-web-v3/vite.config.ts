import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: '/CareNexus/',
  plugins: [react()],
  server: {
    port: 5194,
    proxy: { '/v2': { target: process.env.VITE_BACKEND || 'http://127.0.0.1:18092', changeOrigin: true } }
  }
})
