import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, process.cwd(), '');
  if (!process.env.SUPABASE_URL && env.SUPABASE_URL) {
    process.env.SUPABASE_URL = env.SUPABASE_URL;
  }
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY) {
    process.env.SUPABASE_SERVICE_ROLE_KEY = env.SUPABASE_SERVICE_ROLE_KEY;
  }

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
              const token = url.searchParams.get('token') || undefined;
              const {default: handler} = await import('./api/calendar.js');
              const fakeReq = {
                method: req.method || 'GET',
                query: {filter, token},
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

          server.middlewares.use('/api/holidays', async (req, res) => {
            try {
              const url = new URL(req.url || '/', 'http://localhost:3000');
              const query = Object.fromEntries(url.searchParams.entries());
              const chunks: Buffer[] = [];
              for await (const chunk of req) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
              }
              const rawBody = Buffer.concat(chunks).toString('utf8').trim();
              let parsedBody: Record<string, unknown> = {};
              if (rawBody) {
                try {
                  parsedBody = JSON.parse(rawBody);
                } catch {
                  parsedBody = {};
                }
              }
              const {default: handler} = await import('./api/holidays.js');
              const fakeReq = {
                method: req.method || 'POST',
                headers: req.headers || {},
                query,
                body: parsedBody,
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
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({error: '無法取得官方休市日，請手動新增或稍後再試'}));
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
