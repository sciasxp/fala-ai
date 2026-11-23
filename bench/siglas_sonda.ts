// Sonda: como os dois espeaks leem uma lista de siglas (da raiz): node bench/siglas_sonda.ts SIGLA...
import { readFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import { createEspeakTie } from '../lib/neural/espeak.ts';
const DIR = 'bench/models/kitten-mini/espeak';
await initialize();
await setVoice('pt-br');
const { files } = JSON.parse(readFileSync(`${DIR}/manifest.json`, 'utf8'));
const kitten = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data: new Uint8Array(readFileSync(`${DIR}/data.data`)) }, 'pt-br');
for (const w of process.argv.slice(2)) {
  const t = `o ${w} de`;
  console.log(`${w.padEnd(10)}${getPhonemes(t).map((c) => c.phonemes).join(' ').padEnd(40)}${kitten(t).replaceAll('͡', '')}`);
}
