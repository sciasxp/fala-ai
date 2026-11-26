// Banca rodada 13, lado do navegador: Kitten e Kokoro no WebGPU, o parágrafo frase a frase (como o leitor pede hoje)
// contra o parágrafo inteiro numa síntese só; no Kokoro, também o fp32 contra o int8 só nos pesos. Cada amostra vai em
// WAV para o r13.mjs.
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import espeakData from 'espeak-phonemizer/dist/data/data.data?url';
import espeakManifest from 'espeak-phonemizer/dist/data/manifest.json?url';
import espeakWasm from 'espeak-phonemizer/dist/wasm/espeak-ng.wasm?url';
import { createKitten } from '../../entrypoints/engine/models/kitten';
import { createKokoro } from '../../entrypoints/engine/models/kokoro';
import type { NaturalModel, Session } from '../../entrypoints/engine/models/model';
import { createWorkerPool } from '../../entrypoints/engine/worker-pool';
import { createEspeakTie } from '../../lib/neural/espeak';
import kittenData from '../../lib/neural/kitten-espeak/data.data?url';
import kittenManifest from '../../lib/neural/kitten-espeak/manifest.json';
import { castDoubleToFloat } from '../../lib/neural/onnx-cast';
import { segmentSentences } from '../../lib/text';

const TEXTS: Record<string, { lang: string; text: string }> = {
  pg1: { lang: 'pt-BR', text: 'A prefeitura anunciou que a ponte ficará fechada por seis meses. A medida, porém, não agradou os comerciantes. Eles dizem que o movimento já caiu bastante desde o começo das obras.' },
  pg2: { lang: 'pt-BR', text: 'Muita gente acha que o café tira o sono de todo mundo. Na verdade, o efeito varia de pessoa para pessoa. Isso acontece porque cada organismo processa a cafeína num ritmo diferente.' },
  pg3: { lang: 'pt-BR', text: 'Quando Marina abriu a porta, a casa estava completamente escura. Ela chamou pelo irmão duas vezes, mas ninguém respondeu. Foi então que ouviu uma risada abafada vindo da cozinha.' },
  pg4: { lang: 'pt-BR', text: 'Por que os dias passam mais depressa quando estamos ocupados? A resposta está na atenção. Quanto menos olhamos para o relógio, menor é a sensação de espera.' },
  eg1: { lang: 'en-US', text: 'The city announced that the bridge will stay closed for six months. Local shop owners, however, are not happy about it. They say business has already dropped since the work began.' },
  eg2: { lang: 'en-US', text: 'When Maria opened the door, the house was completely dark. She called her brother twice, but nobody answered. That was when she heard a muffled laugh coming from the kitchen.' },
};
const PT = ['pg1', 'pg2', 'pg3', 'pg4'];
const KITTEN: [string, string[]][] = [['kt_beatriz', PT], ['kt_rafael', PT]];
const KOKORO: [string, string[]][] = [['pf_dora', PT], ['pm_alex', PT], ['am_michael', ['eg1', 'eg2']]];
const SR = 24000;
/** O intervalo entre duas frases na reprodução do produto (LEAD_S em playback.ts). */
const BETWEEN = Math.round(0.05 * SR);

const log = async (line: string) => {
  document.getElementById('log')!.textContent += `${line}\n`;
  await fetch('/log', { method: 'POST', body: line });
};
const bytes = async (url: string) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
};

/** WAV PCM16 mono, no volume das outras bancas (RMS -20 dBFS, pico até -1 dBFS: build_page.py). */
function wav(samples: Float32Array): Blob {
  const rms = Math.sqrt(samples.reduce((n, x) => n + x * x, 0) / samples.length) || 1;
  const level = 10 ** (-20 / 20) / rms;
  const peak = samples.reduce((n, x) => Math.max(n, Math.abs(x * level)), 0) || 1;
  const gain = level * Math.min(1, 10 ** (-1 / 20) / peak);
  const pcm = Int16Array.from(samples, (x) => Math.round(Math.max(-1, Math.min(1, x * gain)) * 32767));
  const h = new DataView(new ArrayBuffer(44));
  const tag = (at: number, s: string) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  h.setUint32(4, 36 + pcm.byteLength, true);
  tag(8, 'WAVEfmt ');
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true); // PCM
  h.setUint16(22, 1, true);
  h.setUint32(24, SR, true);
  h.setUint32(28, SR * 2, true);
  h.setUint16(32, 2, true);
  h.setUint16(34, 16, true);
  tag(36, 'data');
  h.setUint32(40, pcm.byteLength, true);
  return new Blob([h.buffer, pcm]);
}

function join(parts: Float32Array[], gap: number): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0) + gap * (parts.length - 1));
  parts.reduce((at, p) => (out.set(p, at), at + p.length + gap), 0);
  return out;
}

async function run(
  engine: string,
  file: string,
  cases: [string, string[]][],
  make: (session: () => Promise<Session>) => NaturalModel,
  modes: ('frase' | 'grupo')[],
) {
  let worker: Worker | undefined;
  const session = await createWorkerPool({
    spawn: () => (worker = new Worker(new URL('../../entrypoints/engine/webgpu-worker.ts', import.meta.url), { type: 'module' })),
    size: 1,
    threads: 1,
    model: castDoubleToFloat(await bytes(`/models/${file}`)),
  });
  const model = make(async () => session);
  for (const [voice, ids] of cases) {
    for (const id of ids) {
      const { text, lang } = TEXTS[id]!;
      const sentences = segmentSentences(text, lang).map((x) => text.slice(x.start, x.end));
      if (sentences.length !== 3) throw new Error(`${id}: ${sentences.length} frases`);
      for (const mode of modes) {
        const parts: Float32Array[] = [];
        for (const piece of mode === 'frase' ? sentences : [text]) {
          const chunks = await model.synth(piece, lang, voice, 1);
          // Cortada em mais de um trecho, a amostra não mede o que diz medir.
          if (chunks.length !== 1) throw new Error(`${engine} ${voice} ${id} ${mode}: ${chunks.length} trechos`);
          parts.push(chunks[0]!.audio);
        }
        const audio = join(parts, BETWEEN);
        if (!audio.some((x) => x !== 0) || !audio.every(Number.isFinite)) throw new Error(`${engine} ${voice} ${id} ${mode}: áudio inválido`);
        const name = `${engine}__${mode}__${voice}__${id}`;
        await fetch(`/wav?${name}`, { method: 'POST', body: wav(audio) });
        await log(`${name}: ${(audio.length / SR).toFixed(2)} s`);
      }
    }
  }
  worker?.terminate();
}

async function main() {
  await fetch('/texts13', { method: 'POST', body: JSON.stringify(TEXTS) });
  await initialize({ wasm: espeakWasm, manifest: espeakManifest, data: espeakData });
  const kokoro = (session: () => Promise<Session>) => createKokoro({
    session,
    file: (p) => bytes(`/models/kokoro-web/${p.replace('voices/', '')}`),
    espeak: async (v) => (await setVoice(v), getPhonemes),
  });
  await run('kitten', 'kitten-mini/kitten_tts_2_mini_int4.onnx', KITTEN, (session) => createKitten({
    session,
    file: (p) => bytes(`/models/kitten-mini/${p}`),
    espeak: async (v) => createEspeakTie(espeakWasm, { files: kittenManifest.files, data: await bytes(kittenData) }, v),
  }), ['frase', 'grupo']);
  await run('dq8', 'kokoro-web/model_dq8.onnx', KOKORO, kokoro, ['frase', 'grupo']);
  await run('fp32', 'kokoro-web/model.onnx', KOKORO, kokoro, ['frase']);
}

main().catch((e) => log(`ERRO: ${(e as Error).message}`)).finally(() => log('FIM'));
