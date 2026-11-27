// Banca rodada 15: Kitten em en-US (Grace e Vincent). Pelo espeak en-us do pacote do Kitten, com o mapa do
// EspeakFallback do misaki e o normalizador en (o que a extensão poderia fazer), contra os fonemas de referência
// (bench/gen15.py) e contra a Michael do Kokoro. Frase a frase, com a pausa do produto. Monta os pares às cegas em
// bench/escuta-r15/; a chave fica em bench/out/r15/key.json. Rodar de novo troca a chave. Da raiz:
// npx vitest run --config bench/browser/vitest.config.ts bench/browser/r15.bench.ts --disableConsoleIntercept
import { randomBytes, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import { it } from 'vitest';
import { createKitten } from '../../entrypoints/engine/models/kitten';
import { createKokoro } from '../../entrypoints/engine/models/kokoro';
import type { SynthChunk } from '../../entrypoints/engine/models/model';
import { PAUSES, trimPause } from '../../entrypoints/engine/pause';
import { createEspeakTie } from '../../lib/neural/espeak';
import { finishChunk, styleFor, tokens, withGaps } from '../../lib/neural/kitten';
import { normalizeEnUS } from '../../lib/neural/normalize-en';
import { readNpz } from '../../lib/neural/npz';
import { ortSession } from '../../tests/unit/ort-session';

const T = 'bench/models/kitten-mini';
const K = 'bench/models/kokoro-web';
const OUT = 'bench/out/r15';
const PAGE = 'bench/escuta-r15';
const SR = 24000;
const VOICES = ['grace', 'vincent'];

/** O mapa do `EspeakFallback` do misaki (en-us, versão None), na ordem dele: chaves maiores primeiro. */
const E2M: [string, string][] = [
  ['ʔˌn̩', 'ʔn'], ['ʔn̩', 'ʔn'], ['a^ɪ', 'I'], ['a^ʊ', 'W'], ['d^ʒ', 'ʤ'], ['e^ɪ', 'A'], ['t^ʃ', 'ʧ'],
  ['ɔ^ɪ', 'Y'], ['ə^l', 'ᵊl'], ['ʲo', 'jo'], ['ʲə', 'jə'], ['e', 'A'], ['ʲ', ''], ['ɚ', 'əɹ'], ['r', 'ɹ'], ['x', 'k'],
  ['ç', 'k'], ['ɐ', 'ə'], ['ɬ', 'l'], ['̃', ''],
];
const AFTER: [string, string][] = [['o^ʊ', 'O'], ['ɜːɹ', 'ɜɹ'], ['ɜː', 'ɜɹ'], ['ɪə', 'iə'], ['ː', ''], ['o', 'ɔ'], ['ɾ', 'T'], ['ʔ', 't'], ['^', '']];
const swap = (s: string, map: [string, string][]) => map.reduce((out, [a, b]) => out.replaceAll(a, b), s);
const english = (ps: string) => swap(swap(ps.replaceAll('͡', '^'), E2M).replace(/(\S)̩/g, 'ᵊ$1').replaceAll('̩', ''), AFTER);

function wav(samples: Float32Array): Buffer {
  const rms = Math.sqrt(samples.reduce((n, x) => n + x * x, 0) / samples.length) || 1;
  const level = 10 ** (-20 / 20) / rms;
  const peak = samples.reduce((n, x) => Math.max(n, Math.abs(x * level)), 0) || 1;
  const gain = level * Math.min(1, 10 ** (-1 / 20) / peak);
  const pcm = Int16Array.from(samples, (x) => Math.round(Math.max(-1, Math.min(1, x * gain)) * 32767));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.byteLength, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24);
  h.writeUInt32LE(SR * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.byteLength, 40);
  return Buffer.concat([h, Buffer.from(pcm.buffer)]);
}

/** As frases como a extensão toca: pontas encurtadas e a folga de 50 ms entre uma e outra. */
function play(sentences: Float32Array[][], model: 'kitten' | 'kokoro'): Float32Array {
  const parts: Float32Array[] = [];
  sentences.forEach((chunks, s) => {
    if (s) parts.push(new Float32Array(0.05 * SR));
    chunks.forEach((audio, i) => {
      const chunk: SynthChunk = { audio, sampleRate: SR, events: [] };
      parts.push(trimPause(chunk, PAUSES[model]!, 1, i === 0, i === chunks.length - 1).audio);
    });
  });
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  if (!out.some((x) => x !== 0) || !out.every(Number.isFinite)) throw new Error('áudio inválido');
  return out;
}

it('Kitten em inglês', async () => {
  const texts = JSON.parse(readFileSync('bench/r15_texts.json', 'utf8')) as Record<string, string[]>;
  const reference = JSON.parse(readFileSync(`${OUT}/fonemas.json`, 'utf8')) as Record<string, string[][]>;

  // Os dados do Kitten têm o en_dict, mas não a voz en-US (257 bytes): ela entra no fim do bloco.
  const { files } = JSON.parse(readFileSync('lib/neural/kitten-espeak/manifest.json', 'utf8')) as { files: Record<string, { offset: number; length: number }> };
  const base = readFileSync('lib/neural/kitten-espeak/data.data');
  const enUs = readFileSync('bench/.venv/lib/python3.12/site-packages/espeakng_loader/espeak-ng-data/lang/gmw/en-US');
  files['lang/gmw/en-US'] = { offset: base.length, length: enUs.length };
  const data = new Uint8Array(Buffer.concat([base, enUs]));
  const tie = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data }, 'en-us');

  const voicesEn = new Uint8Array(readFileSync(`${T}/voices_en.npz`));
  const pack = readNpz(voicesEn);
  const session = await ortSession(`${T}/kitten_tts_2_mini_int4.onnx`, 4);
  const kitten = createKitten({ session: async () => session, file: async () => voicesEn, espeak: async () => (t) => english(tie(t)) });
  // O modelo do produto normaliza em português: aqui o texto já chega normalizado em inglês, e o normalizador pt não
  // pode tocar nele. A conferência abaixo acusa se tocar.
  const { normalizePtBR } = await import('../../lib/neural/normalize');

  await initialize();
  await setVoice('en-us');
  const kk = await ortSession(`${K}/model_dq8.onnx`, 4);
  const kokoro = createKokoro({ session: async () => kk, file: async (p) => new Uint8Array(readFileSync(`${K}/${p.replace('voices/', '')}`)), espeak: async () => getPhonemes });

  const clips = new Map<string, Buffer>();
  for (const [id, sentences] of Object.entries(texts)) {
    const michael: Float32Array[][] = [];
    for (const s of sentences) michael.push((await kokoro.synth(s, 'en-US', 'am_michael', 1)).map((c) => c.audio));
    clips.set(`michael__${id}`, wav(play(michael, 'kokoro')));
    for (const voice of VOICES) {
      const spoken: Float32Array[][] = [];
      const ref: Float32Array[][] = [];
      for (const [k, s] of sentences.entries()) {
        const normalized = normalizeEnUS(s);
        if (normalizePtBR(normalized) !== normalized) console.warn(`normalizador pt mexe em ${id}: ${normalizePtBR(normalized)}`);
        spoken.push((await kitten.synth(normalized, 'en-US', `kt_${voice}`, 1)).map((c) => c.audio));
        const chunks: Float32Array[] = [];
        for (const [i, ps] of reference[id]![k]!.entries()) {
          const ids = tokens(ps);
          const { audio, durations } = await session.run(BigInt64Array.from(ids, BigInt), styleFor(pack[voice]!, ids.length), 1);
          chunks.push(finishChunk(audio, durations, i === 0));
        }
        ref.push(withGaps(chunks));
      }
      clips.set(`espeak__${voice}__${id}`, wav(play(spoken, 'kitten')));
      clips.set(`ref__${voice}__${id}`, wav(play(ref, 'kitten')));
    }
    console.log(id, english(tie(normalizeEnUS(sentences[0]!))), '\n   ref', reference[id]![0]!.join(' '));
  }

  rmSync(`${PAGE}/clips`, { recursive: true, force: true });
  mkdirSync(`${PAGE}/clips`, { recursive: true });
  const shuffle = <V>(a: V[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [a[i], a[j]] = [a[j]!, a[i]!];
    }
    return a;
  };
  const pairs = Object.keys(texts).flatMap((text) => VOICES.flatMap((voice) => [
    { text, voice, question: 'g2p', sides: [['espeak', `espeak__${voice}__${text}`], ['ref', `ref__${voice}__${text}`]] },
    { text, voice, question: 'kokoro', sides: [['espeak', `espeak__${voice}__${text}`], ['michael', `michael__${text}`]] },
  ]));
  const key: Record<string, unknown> = {};
  const page = shuffle(pairs).map(({ sides, ...pair }) => {
    const id = randomBytes(3).toString('hex');
    const order = shuffle([...sides]);
    const [a, b] = order.map(([, name]) => {
      const clip = randomBytes(3).toString('hex');
      writeFileSync(`${PAGE}/clips/${clip}.wav`, clips.get(name!)!);
      return clip;
    });
    key[id] = { ...pair, a: order[0]![0], b: order[1]![0] };
    return { id, lang: 'en-US', text: texts[pair.text]!.join(' '), a, b };
  });
  writeFileSync(`${PAGE}/clips.js`, `window.BANCA = ${JSON.stringify(page)};\n`);
  writeFileSync(`${OUT}/key.json`, JSON.stringify(key, null, 2));
  console.log(`${page.length} pares em ${PAGE}/index.html`);
}, 900_000);
