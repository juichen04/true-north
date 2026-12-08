import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      {
        name: 'lifeos-calendar-ics-dev',
        configureServer(server) {
          server.middlewares.use('/api/calendar.ics', async (req, res) => {
            try {
              const url = new URL(req.url || '/', 'http://localhost:3000');
              const filter = url.searchParams.get('filter') || 'all';
              const uid = url.searchParams.get('uid') || undefined;
              const token = url.searchParams.get('token') || undefined;
              const {default: handler} = await import('./api/calendar.js');
              const fakeReq = {
                method: req.method || 'GET',
                query: {filter, uid, token},
              };
              const fakeRes = {
                setHeader(k: string, v: string) {
                  res.setHeader(k, v);
                },
                status(code: number) {
                  res.statusCode = code;
                  return this;
                },
                json(obj: unknown) {
                  res.setHeader('Content-Type', 'application/json; charset=utf-8');
                  res.end(JSON.stringify(obj));
                },
                send(body: string) {
                  res.end(body);
                },
              };
              await handler(fakeReq, fakeRes);
            } catch (err) {
              res.statusCode = 500;
              res.end('Failed to generate ICS');
            }
          });
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
