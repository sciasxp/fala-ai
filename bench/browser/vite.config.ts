// Servidor do teste de runtime: npx vite --config bench/browser/vite.config.ts   (da raiz do repositório)
import { createReadStream, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const root = resolve(import.meta.dirname, '../..');
const bench = resolve(root, 'bench');

export default defineConfig({
  root: import.meta.dirname,
  define: { __ORT_DIST__: JSON.stringify(`/@fs${root}/node_modules/onnxruntime-web/dist/`) },
  server: { port: 5199, fs: { allow: [root] } },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  plugins: [{
    name: 'bench-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0]!;
        const file = url.startsWith('/models/') ? resolve(bench, url.slice(1)) : url === '/texts.json' ? resolve(bench, 'texts.json') : null;
        if (!file || !file.startsWith(bench) || !existsSync(file)) return next();
        res.setHeader('content-type', 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
  }],
});
