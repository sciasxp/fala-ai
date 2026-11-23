// Fonemizador do Kitten contra o kittenml: os mesmos fonemas e tokens nos textos pt da banca e em kitten_frases.json.
// A referência e os dados do espeak da revisão do treino ficam fora do git, em bench/models/kitten-mini/ (gerados por
// bench/kitten_g2p_ref.py); sem eles, o bloco aparece como pulado no resultado do vitest.
//
// Textos com os caracteres em que o espeak do WASM, mais novo que o 1.52 do treino, diverge dele ficam de fora, pulados
// um a um: ele lê "✕" como "símbolo 2715", descreve o tom de pele e o U+FE0F dos emoji e não troca de língua em "α".
// A lista é a de "a X b" com ~120 símbolos, emoji e letras de outros alfabetos; o resto (⌥ ⚙ ▶ ° → ± € © д 中) bate.
// Isso fica com o normalizador.
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEspeakTie } from '../../lib/neural/espeak';
import { phonemize, tokens, type EspeakTie } from '../../lib/neural/kitten';

const DIR = 'bench/models/kitten-mini';
const SYMBOLS = /[✕✓✗★☆♪ß\uFE0F\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\p{Script=Greek}\p{Script=Hebrew}\p{Script=Devanagari}]/u;
const present = existsSync(`${DIR}/g2p.json`) && existsSync(`${DIR}/espeak/data.data`);
interface Ref {
  text: string;
  phonemes: string[];
  tokens: number[][];
}

describe.skipIf(!present)('fonemizador do Kitten contra o kittenml', () => {
  const refs: Ref[] = present ? JSON.parse(readFileSync(`${DIR}/g2p.json`, 'utf8')) : [];
  let espeak: EspeakTie;

  beforeAll(async () => {
    const { files } = JSON.parse(readFileSync(`${DIR}/espeak/manifest.json`, 'utf8'));
    const data = new Uint8Array(readFileSync(`${DIR}/espeak/data.data`));
    espeak = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data }, 'pt-br');
  });

  const name = (r: Ref) => r.text.slice(0, 60);
  for (const r of refs.filter((r) => SYMBOLS.test(r.text))) it.skip(`símbolo: ${name(r)}`);

  it.each(refs.filter((r) => !SYMBOLS.test(r.text)).map((r) => [name(r), r] as const))('%s', (_, r) => {
    const ps = phonemize(r.text, espeak);
    expect(ps).toEqual(r.phonemes);
    expect(ps.map(tokens)).toEqual(r.tokens);
  });
});
