/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';

/**
 * Dev only: serve /tiles/<version>/<name>.pmtiles from the pipeline's DATA_DIR with HTTP range support, the way the
 * nginx container does in production. ATLAS_DATA_DIR defaults to ../data (the repo's local build output).
 */
function serveTiles(): Plugin {
  const dataDir = path.resolve(process.env.ATLAS_DATA_DIR ?? path.join(import.meta.dirname, '..', 'data'));
  return {
    name: 'atlas-tiles',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/tiles\/(v\d{8}(?:-\d+)?)\/(areas\.pmtiles|points\.pmtiles|overlays\.pmtiles|heat\.pmtiles|table\.json)$/.exec(req.url?.split('?')[0] ?? '');
        if (!m) return next();
        const file = path.join(dataDir, m[1]!, m[2]!);
        let size: number;
        try {
          size = statSync(file).size;
        } catch {
          res.statusCode = 404;
          return res.end();
        }
        const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
        res.setHeader('accept-ranges', 'bytes');
        res.setHeader('content-type', m[2]!.endsWith('.json') ? 'application/json' : 'application/octet-stream');
        if (range) {
          const start = Number(range[1]);
          const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
          res.statusCode = 206;
          res.setHeader('content-range', `bytes ${start}-${end}/${size}`);
          res.setHeader('content-length', String(end - start + 1));
          createReadStream(file, { start, end }).pipe(res);
        } else {
          res.setHeader('content-length', String(size));
          createReadStream(file).pipe(res);
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serveTiles()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  build: {
    // Stable entry names: pre-rendered area pages load /assets/app.js and /assets/app.css (D-115).
    rollupOptions: {
      output: {
        entryFileNames: 'assets/app.js',
        chunkFileNames: 'assets/[name]-[hash].js',
        // The maplibre-gl 6 worker is emitted as .js, not .mjs, so nginx serves it with a JavaScript MIME type.
        assetFileNames: (info) => {
          const name = info.names?.[0] ?? '';
          if (name.endsWith('.css') && name.startsWith('index')) return 'assets/app.css';
          if (name.endsWith('.mjs')) return 'assets/[name]-[hash].js';
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: process.env.ATLAS_API_URL ?? 'http://localhost:3000', changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
});
