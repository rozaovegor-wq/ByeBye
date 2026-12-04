import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// В разработке запросы /api и /ws уходят на локальный сервер ByeBye.
export default defineConfig({
  // ADMIN_BASE=/admin/ — когда админка открывается по адресу /admin/ (тестовый сервер).
  base: process.env.ADMIN_BASE ?? '/',
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
});
