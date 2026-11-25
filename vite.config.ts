import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1', port: 5173, strictPort: true,
    proxy: {
      '/device-api': {
        target: process.env.RINGO_DEVICE_BRIDGE_URL || 'http://127.0.0.1:2702',
        rewrite: path => path.replace(/^\/device-api/, ''),
      },
    },
  },
})
