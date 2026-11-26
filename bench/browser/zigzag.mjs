// Abre bench/browser/zigzag.html no Zigzag e imprime o que a página mede. Roda da raiz: node bench/browser/zigzag.mjs
// Precisa de bench/models/ (Kitten int4, Kokoro q8 e model_dq8.onnx, vozes).
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const OUT = 'bench/out/zigzag.log';
mkdirSync('bench/out', { recursive: true });
writeFileSync(OUT, '');
let finish;
const finished = new Promise((r) => (finish = r));
const server = await createServer({
  configFile: 'bench/browser/vite.config.ts',
  server: { port: 5198 },
  plugins: [{
    name: 'log',
    configureServer(s) {
      s.middlewares.use('/log', (req, res) => {
        let body = '';
        req.on('data', (d) => (body += d));
        req.on('end', () => {
          console.log(body);
          appendFileSync(OUT, `${body}\n`);
          res.end();
          if (body === 'FIM') finish();
        });
      });
    },
  }],
});
await server.listen();
const url = new URL('zigzag.html', server.resolvedUrls.local[0]).href;
console.log(url);
execFileSync('open', ['-a', 'Zigzag', url]);
await Promise.race([finished, new Promise((r) => setTimeout(r, 15 * 60_000))]);
await server.close();
process.exit(0);
