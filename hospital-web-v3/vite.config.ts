import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  return {
    base: '/CareNexus/',
    plugins: [react()],
    resolve: {
      dedupe: ['react', 'react-dom']
    },
    server: {
      port: 5194,
      proxy: { '/v2': { target: env.VITE_BACKEND || 'http://127.0.0.1:18092', changeOrigin: true } }
    }
  }
})
