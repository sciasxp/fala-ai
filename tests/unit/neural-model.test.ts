// Motor neural com o modelo de verdade (Kokoro q8, o mesmo do produto) e o ORT WASM no Node. O modelo e a voz ficam
// fora do git, em bench/models/kokoro-web/; sem eles, este arquivo aparece como pulado no resultado do vitest.
import { existsSync, readFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import * as ort from 'onnxruntime-web';
import { beforeAll, describe, expect, it } from 'vitest';
import { SAMPLE_RATE, inputIds, prepare, styleFor, wordEvents, type Chunk } from '../../lib/neural/kokoro';

const DIR = 'bench/models/kokoro-web';
const present = existsSync(`${DIR}/model_quantized.onnx`) && existsSync(`${DIR}/pf_dora.bin`);
const SENTENCES = [
  'Depois, ative o modo de desenvolvedor e selecione a pasta do projeto.',
  'Lá fora, a chuva caía devagar sobre os telhados de Ouro Preto.',
];

describe.skipIf(!present)('Kokoro q8 com o modelo local', () => {
  let session: ort.InferenceSession;
  let voice: Float32Array;

  beforeAll(async () => {
    await initialize();
    await setVoice('pt-br');
    voice = new Float32Array(new Uint8Array(readFileSync(`${DIR}/pf_dora.bin`)).buffer);
    ort.env.wasm.numThreads = 4; // só para o teste andar mais rápido; no produto cada worker tem 1 thread
    session = await ort.InferenceSession.create(new Uint8Array(readFileSync(`${DIR}/model_quantized.onnx`)));
  }, 60_000);

  function only(text: string): Chunk {
    const [c, ...rest] = prepare(text, 'pt-BR', getPhonemes);
    expect(rest).toEqual([]);
    return c!;
  }

  // Cada síntese leva ~2 s; os testes de uma mesma frase reaproveitam o resultado.
  const done = new Map<string, Promise<{ audio: Float32Array; durations: Float32Array }>>();
  function synth(chunk: Chunk, speed = 1) {
    const key = `${chunk.tokens.join()}@${speed}`;
    if (!done.has(key)) {
      done.set(key, session.run({
        input_ids: new ort.Tensor('int64', inputIds(chunk.tokens), [1, chunk.tokens.length + 2]),
        style: new ort.Tensor('float32', styleFor(voice, chunk.tokens.length), [1, 256]),
        speed: new ort.Tensor('float32', new Float32Array([speed]), [1]),
      }).then((out) => ({ audio: out.waveform!.data as Float32Array, durations: out.durations!.data as Float32Array })));
    }
    return done.get(key)!;
  }

  const rms = (audio: Float32Array, from: number, to: number) => {
    const a = Math.round(from * SAMPLE_RATE);
    const b = Math.round(to * SAMPLE_RATE);
    let sum = 0;
    for (let i = a; i < b; i++) sum += audio[i]! ** 2;
    return Math.sqrt(sum / (b - a));
  };

  it.each(SENTENCES)('áudio = 600 amostras por quadro arredondado: %s', async (text) => {
    const chunk = only(text);
    const { audio, durations } = await synth(chunk);
    expect(durations.length).toBe(chunk.tokens.length + 2);
    const frames = Array.from(durations, (d) => Math.max(1, Math.round(d))).reduce((a, b) => a + b, 0);
    expect(audio.length).toBe(frames * 600);
  }, 30_000);

  it.each(SENTENCES)('a primeira palavra marca o fim do silêncio inicial: %s', async (text) => {
    const chunk = only(text);
    const { audio, durations } = await synth(chunk);
    const first = wordEvents(chunk, durations)[0]!.at;
    expect(rms(audio, 0, first)).toBeLessThan(0.005);
    expect(rms(audio, first, first + 0.1)).toBeGreaterThan(0.03);
  }, 30_000);

  it.each(SENTENCES)('um evento por palavra, em ordem, dentro do áudio: %s', async (text) => {
    const chunk = only(text);
    const { audio, durations } = await synth(chunk);
    const events = wordEvents(chunk, durations);
    expect(events).toHaveLength(chunk.words.length);
    events.slice(1).forEach((e, i) => expect(e.at).toBeGreaterThan(events[i]!.at));
    expect(events.at(-1)!.at).toBeLessThan(audio.length / SAMPLE_RATE);
  }, 30_000);

  it('velocidade 1,5: áudio mais curto e palavras mais cedo', async () => {
    const chunk = only(SENTENCES[0]!);
    const normal = await synth(chunk, 1);
    const fast = await synth(chunk, 1.5);
    expect(fast.audio.length).toBeLessThan(normal.audio.length * 0.75);
    const lastNormal = wordEvents(chunk, normal.durations).at(-1)!.at;
    const lastFast = wordEvents(chunk, fast.durations).at(-1)!.at;
    expect(lastFast).toBeLessThan(lastNormal * 0.75);
  }, 30_000);
});
