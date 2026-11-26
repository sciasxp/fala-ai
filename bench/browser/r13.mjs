// Banca rodada 13: gera no Zigzag as amostras (bench/browser/r13.ts) e monta os pares às cegas em bench/escuta-r13/. A
// chave (par → o que é A e o que é B) fica em bench/out/r13/key.json, fora da página. Roda da raiz:
// node bench/browser/r13.mjs
// Precisa de bench/models/kitten-mini/ e kokoro-web/ (model_dq8.onnx, model.onnx fp32 e vozes). Rodar de novo troca a
// chave: as notas de uma geração não valem na outra.
import { execFileSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const PAGE = 'bench/escuta-r13';
const OUT = 'bench/out/r13';
const clips = new Map();
let texts;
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
  // Porta própria e sem HMR: uma aba de outra banca ainda aberta no Zigzag reconectaria, rodaria de novo e mandaria
  // amostras e erros para este servidor.
  server: { port: 5213, strictPort: true, hmr: false },
  plugins: [{
    name: 'amostras',
    configureServer(s) {
      s.middlewares.use('/texts13', receive((body) => (texts = JSON.parse(body.toString()))));
      s.middlewares.use('/wav', receive((body, url) => clips.set(url.split('?')[1], body)));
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
execFileSync('open', ['-a', 'Zigzag', new URL('r13.html', server.resolvedUrls.local[0]).href]);
const done = await Promise.race([finished, new Promise((r) => setTimeout(r, 10 * 60_000, false))]);
await server.close();
if (!done || failed) {
  console.error(done ? 'a geração falhou' : 'não terminou em 10 min');
  process.exit(1);
}

rmSync(`${PAGE}/clips`, { recursive: true, force: true });
mkdirSync(`${PAGE}/clips`, { recursive: true });
mkdirSync(OUT, { recursive: true });
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const pairs = [];
for (const name of clips.keys()) {
  const [engine, mode, voice, text] = name.split('__');
  if (engine === 'fp32') continue;
  const base = { voice, text, model: engine === 'kitten' ? 'kitten' : 'kokoro' };
  if (mode === 'frase') pairs.push({ ...base, question: 'agrupar', sides: [name, `${engine}__grupo__${voice}__${text}`] });
  if (mode === 'frase' && engine === 'dq8') pairs.push({ ...base, question: 'fp32', sides: [name, `fp32__frase__${voice}__${text}`] });
}
const key = {};
const page = shuffle(pairs).map(({ sides, ...pair }) => {
  const id = randomBytes(3).toString('hex');
  const order = shuffle([...sides]);
  const [a, b] = order.map((name) => {
    const body = clips.get(name);
    if (!body) throw new Error(`falta a amostra ${name}`);
    const clip = randomBytes(3).toString('hex');
    writeFileSync(`${PAGE}/clips/${clip}.wav`, body);
    return clip;
  });
  // O que muda entre os dois lados: "frase" e "grupo", ou "dq8" e "fp32".
  const label = (name) => name.split('__')[pair.question === 'fp32' ? 0 : 1];
  key[id] = { ...pair, a: label(order[0]), b: label(order[1]) };
  return { id, ...texts[pair.text], a, b };
});
// Script em vez de JSON: a página abre por file://, onde o fetch é bloqueado.
writeFileSync(`${PAGE}/clips.js`, `window.BANCA = ${JSON.stringify(page)};\n`);
writeFileSync(`${OUT}/key.json`, JSON.stringify(key, null, 2));
console.log(`${page.length} pares em ${PAGE}/index.html`);
process.exit(0);
