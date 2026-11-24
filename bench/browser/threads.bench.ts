// Fase 9, passo 2b: o mesmo trecho com 1 e com 4 threads do ORT WASM (no Node). O número de threads vale para o
// processo todo a partir da primeira sessão, então cada medida roda num processo próprio:
// THREADS=1 npx vitest run --config bench/browser/vitest.config.ts bench/browser/threads.bench.ts
// THREADS=4 npx vitest run --config bench/browser/vitest.config.ts bench/browser/threads.bench.ts
import * as ort from 'onnxruntime-web';
import { it } from 'vitest';
import { kittenEngine, measure, sentencesOf } from './ttfa';

it('Kitten int4: tempo por frase com THREADS threads', async () => {
  const threads = Number(process.env.THREADS ?? 1);
  ort.env.wasm.numThreads = threads;
  const e = await kittenEngine();
  let ms = 0;
  let s = 0;
  for (const t of e.texts) {
    for (const row of await measure(e, sentencesOf(t.text, e.lang).map((x) => e.tokens(x)))) {
      for (const c of row) {
        ms += c.ms;
        s += c.s;
      }
    }
  }
  console.log(`threads ${threads}: ${(ms / 1000).toFixed(1)} s para ${s.toFixed(0)} s de fala, RTF ${(ms / 1000 / s).toFixed(3)}`);
  await e.release();
}, 1_800_000);
