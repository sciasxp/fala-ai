// Fase 9, passos 1 e 2a: tempo até a primeira fala (TTFA) e engasgos (bench/browser/ttfa.ts).
// - base: o motor de hoje, frase inteira num trecho, que toca só quando a frase toda fica pronta;
// - (a) vírgulas: cada frase cortada nas pausas internas (, ; : —), cada pedaço tocando assim que fica pronto.
// npx vitest run --config bench/browser/vitest.config.ts bench/browser/ttfa.bench.ts
import { writeFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
import { it } from 'vitest';
import { kittenEngine, kokoroEngine, measure, sentencesOf, simulate, type Engine } from './ttfa';

/** Pedaços da frase nas pausas internas: a pontuação fica no pedaço da esquerda. */
export const clauses = (sentence: string) => sentence.split(/(?<=[,;:])\s+|\s+(?=—)/).filter((p) => p.trim());

it('TTFA e engasgos: motor de hoje e (a) pedaços nas vírgulas', async () => {
  ort.env.wasm.numThreads = 1;
  const rows: Record<string, unknown>[] = [];
  for (const make of [kittenEngine, kokoroEngine]) {
    const e: Engine = await make();
    for (const t of e.texts) {
      const sentences = sentencesOf(t.text, e.lang);
      const base = await measure(e, sentences.map((s) => e.tokens(s)));
      const cut = await measure(e, sentences.map((s) => clauses(s).flatMap((c) => e.tokens(c))));
      const b = simulate(base, false);
      const a = simulate(cut, true);
      rows.push({ engine: e.name, id: t.id, base: { ...b, chunks: base }, a: { ...a, chunks: cut } });
      const firstS = base[0]!.reduce((n, c) => n + c.s, 0);
      console.log(`${e.name} ${t.id}: 1ª frase ${firstS.toFixed(1)} s | hoje TTFA ${b.ttfa.toFixed(2)} s, engasgos ${b.stalls} (${b.stall.toFixed(2)} s) | (a) ${cut[0]!.length} pedaços, 1º com ${cut[0]![0]!.s.toFixed(1)} s, TTFA ${a.ttfa.toFixed(2)} s, engasgos ${a.stalls} (${a.stall.toFixed(2)} s)`);
    }
    await e.release();
  }
  writeFileSync('bench/out/ttfa.json', JSON.stringify(rows, null, 1));
}, 1_800_000);
