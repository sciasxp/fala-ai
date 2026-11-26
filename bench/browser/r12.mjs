// Banca rodada 12: gera no Zigzag as amostras do Kokoro (bench/browser/r12.ts) em bench/out/r12/raw/. Roda da raiz:
// node bench/browser/r12.mjs   e, dentro de bench/: .venv/bin/python build_page.py r12
// Precisa de bench/models/kokoro-web/ (q8, model_dq8.onnx de bench/kokoro_dq8.py e vozes).
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { createServer } from 'vite';

const RAW = 'bench/out/r12/raw';
rmSync(RAW, { recursive: true, force: true });
mkdirSync(RAW, { recursive: true });
let finish;
const finished = new Promise((r) => (finish = r));
let failed = false;
const receive = (handle) => (req, res) => {
  const chunks = [];
  req.on('data', (d) => chunks.push(d));
  req.on('end', () => {
    handle(Buffer.concat(chunks), req.url);
    res.end();
  });
};
const server = await createServer({
  configFile: 'bench/browser/vite.config.ts',
  server: { port: 5198 },
  plugins: [{
    name: 'amostras',
    configureServer(s) {
      s.middlewares.use('/wav', receive((body, url) => writeFileSync(`${RAW}/${basename(url.split('?')[1])}`, body)));
      s.middlewares.use('/log', receive((body) => {
        const line = body.toString();
        console.log(line);
        failed ||= line.startsWith('ERRO');
        if (line === 'FIM') finish(true);
      }));
    },
  }],
});
await server.listen();
execFileSync('open', ['-a', 'Zigzag', new URL('r12.html', server.resolvedUrls.local[0]).href]);
const done = await Promise.race([finished, new Promise((r) => setTimeout(r, 10 * 60_000, false))]);
await server.close();
if (!done) console.error('não terminou em 10 min');
process.exit(done && !failed ? 0 : 1);
