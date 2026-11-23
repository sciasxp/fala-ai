// Gera lib/neural/symbols.ts (da raiz): node bench/simbolos.ts
//
// Varre os blocos de símbolos e emoji nos dois espeaks do produto (o do espeak-phonemizer, do Kokoro, e o da revisão
// do treino do Kitten, em bench/models/kitten-mini/espeak/) e lista os caracteres que algum deles lê pelo código
// ("✕" → "símbolo dois sete um cinco"): no espeak, um caractere sem nome no dicionário da língua. Leva uns 2 minutos.
import { readFileSync, writeFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import { createEspeakTie } from '../lib/neural/espeak.ts';

const DIR = 'bench/models/kitten-mini/espeak';
const BLOCKS = [[0xa0, 0x2ff], [0x2000, 0x2bff], [0x3000, 0x303f], [0x1f000, 0x1faff]] as const;
/** O "símbolo" sem til e colado aos algarismos é o da leitura pelo código; o com nome sai "sˈĩmbolʊ dʒɪ ...". */
const BY_CODE = 'sˈimbolʊ';

await initialize();
await setVoice('pt-br');
const { files } = JSON.parse(readFileSync(`${DIR}/manifest.json`, 'utf8'));
const kitten = await createEspeakTie(
  'node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm',
  { files, data: new Uint8Array(readFileSync(`${DIR}/data.data`)) },
  'pt-br',
);

const byCode = new Set<number>();
const assigned = new Set<number>();
for (const [from, to] of BLOCKS) {
  for (let cp = from; cp <= to; cp++) {
    const c = String.fromCodePoint(cp);
    if (/\p{Cn}/u.test(c)) continue;
    assigned.add(cp);
    const kokoro = getPhonemes(`a ${c} b`).map((x) => x.phonemes).join(' ');
    if (kokoro.includes(BY_CODE) || kitten(`a ${c} b`).includes(BY_CODE)) byCode.add(cp);
  }
}

// Faixas contíguas, passando por cima de pontos de código não atribuídos.
const ranges: [number, number][] = [];
for (const cp of [...byCode].sort((a, b) => a - b)) {
  const last = ranges.at(-1);
  let gapFree = !!last;
  for (let x = (last?.[1] ?? 0) + 1; gapFree && x < cp; x++) if (assigned.has(x)) gapFree = false;
  if (last && gapFree) last[1] = cp;
  else ranges.push([cp, cp]);
}
const u = (cp: number) => `\\u{${cp.toString(16)}}`;
const cls = ranges.map(([a, b]) => (a === b ? u(a) : `${u(a)}-${u(b)}`)).join('');

writeFileSync('lib/neural/symbols.ts', `// GERADO por bench/simbolos.ts: não edite à mão.
// Caracteres que o espeak (o do Kokoro ou o do Kitten) lê pelo código, como "✕" → "símbolo dois sete um cinco":
// ${byCode.size} caracteres de ${assigned.size} varridos em ${BLOCKS.map(([a, b]) => `U+${a.toString(16).toUpperCase()}–${b.toString(16).toUpperCase()}`).join(', ')}.
export const SPOKEN_BY_CODE = /[${cls}]/gu;
`);
console.log(`${byCode.size} caracteres em ${ranges.length} faixas`);
