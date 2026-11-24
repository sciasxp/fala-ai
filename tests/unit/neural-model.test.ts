// O Modelo Kokoro do motor (entrypoints/engine/models/kokoro.ts) com o modelo de verdade (Kokoro q8, o mesmo do
// produto), o espeak do espeak-phonemizer e o ORT WASM no Node. O modelo e a voz ficam fora do git, em
// bench/models/kokoro-web/; sem eles, este arquivo aparece como pulado no resultado do vitest.
import { existsSync, readFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import { beforeAll, describe, expect, it } from 'vitest';
import { createKokoro } from '../../entrypoints/engine/models/kokoro';
import type { NaturalModel, Session, SynthChunk } from '../../entrypoints/engine/models/model';
import { ortSession } from './ort-session';

const DIR = 'bench/models/kokoro-web';
const present = existsSync(`${DIR}/model_quantized.onnx`) && existsSync(`${DIR}/pf_dora.bin`);
const SENTENCES = [
  'Depois, ative o modo de desenvolvedor e selecione a pasta do projeto.',
  'Lá fora, a chuva caía devagar sobre os telhados de Ouro Preto.',
];
const wordCount = (text: string) => text.match(/\p{L}+/gu)!.length;

describe.skipIf(!present)('Kokoro q8 com o modelo local', () => {
  let model: NaturalModel;
  /** As durações que a sessão devolveu, para conferir o áudio contra elas. */
  const durationsOf = new Map<Float32Array, Float32Array>();

  beforeAll(async () => {
    await initialize();
    // 4 threads só para o teste andar mais rápido.
    const ort = await ortSession(`${DIR}/model_quantized.onnx`, 4);
    const session: Session = {
      async run(ids, style, speed) {
        const out = await ort.run(ids, style, speed);
        durationsOf.set(out.audio, out.durations);
        return out;
      },
    };
    model = createKokoro({
      session: async () => session,
      file: async (path) => new Uint8Array(readFileSync(`${DIR}/${path.replace('voices/', '')}`)),
      espeak: async (voice) => {
        await setVoice(voice);
        return getPhonemes;
      },
    });
  }, 60_000);

  // Cada síntese leva ~2 s; os testes de uma mesma frase reaproveitam o resultado.
  const done = new Map<string, Promise<SynthChunk>>();
  function synth(text: string, speed = 1): Promise<SynthChunk> {
    const key = `${text}@${speed}`;
    if (!done.has(key)) {
      done.set(key, model.synth(text, 'pt-BR', 'pf_dora', speed).then(([c, ...rest]) => {
        expect(rest).toEqual([]);
        return c!;
      }));
    }
    return done.get(key)!;
  }

  const rms = (c: SynthChunk, from: number, to: number) => {
    const a = Math.round(from * c.sampleRate);
    const b = Math.round(to * c.sampleRate);
    let sum = 0;
    for (let i = a; i < b; i++) sum += c.audio[i]! ** 2;
    return Math.sqrt(sum / (b - a));
  };

  it.each(SENTENCES)('áudio = 600 amostras por quadro arredondado: %s', async (text) => {
    const c = await synth(text);
    const durations = durationsOf.get(c.audio)!;
    const frames = Array.from(durations, (d) => Math.max(1, Math.round(d))).reduce((a, b) => a + b, 0);
    expect(c.audio.length).toBe(frames * 600);
  }, 30_000);

  it.each(SENTENCES)('a primeira palavra marca o fim do silêncio inicial: %s', async (text) => {
    const c = await synth(text);
    const first = c.events[0]!.at;
    expect(rms(c, 0, first)).toBeLessThan(0.005);
    expect(rms(c, first, first + 0.1)).toBeGreaterThan(0.03);
  }, 30_000);

  it.each(SENTENCES)('um evento por palavra, em ordem, dentro do áudio: %s', async (text) => {
    const c = await synth(text);
    expect(c.events).toHaveLength(wordCount(text));
    c.events.slice(1).forEach((e, i) => expect(e.at).toBeGreaterThan(c.events[i]!.at));
    expect(c.events.at(-1)!.at).toBeLessThan(c.audio.length / c.sampleRate);
  }, 30_000);

  it('velocidade 1,5: áudio mais curto e palavras mais cedo', async () => {
    const normal = await synth(SENTENCES[0]!, 1);
    const fast = await synth(SENTENCES[0]!, 1.5);
    expect(fast.audio.length).toBeLessThan(normal.audio.length * 0.75);
    expect(fast.events.at(-1)!.at).toBeLessThan(normal.events.at(-1)!.at * 0.75);
  }, 30_000);
});
