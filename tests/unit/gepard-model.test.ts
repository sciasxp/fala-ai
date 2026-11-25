// O modelo Gepard com uma rede falsa: a lista de trechos cresce durante a geração, cada trecho só fica pronto depois
// que o seguinte entra nela, as frases são geradas uma por vez e uma falha chega ao trecho esperado.
import { describe, expect, it, vi } from 'vitest';
import type { GepardConfig } from '../../lib/neural/gepard';
import { createGepard, type GepardNet } from '../../entrypoints/engine/models/gepard';

vi.mock('@huggingface/tokenizers', () => ({
  Tokenizer: class {
    encode(text: string) {
      return { ids: [...text].map((_, i) => i % 4) };
    }
  },
}));

const HOP = 4;
const cfg = {
  special_tokens: { start_of_text: 5, end_of_text: 6, start_of_speech: 7 },
  vocab_sizes: [2, 2],
  text_repetition: { enabled: false, target_text_tokens: 16, apply_below: 13, max_repeats: 8 },
  hidden_size: 2, vocab_size: 8, layers: 1, kv_heads: 1, head_dim: 1,
  sample_rate: 100, hop: HOP, codec_chunk: 64, codec_context: 24,
  temperature: 0.3, stop_threshold: 0.5, voice_tokens: 1,
} satisfies GepardConfig;

/** Rede que para depois de `frames` quadros; `log` registra a ordem das chamadas. */
function fakeNet(frames: number, log: string[], fail?: string): GepardNet {
  let n = 0;
  const out = () => ({ logits: new Float32Array([0, 0, 0, 0]), stop: n >= frames ? 10 : -10 });
  return {
    async start(_e, length) {
      n = 0;
      log.push(`start ${length}`);
      return out();
    },
    async next() {
      n++;
      return out();
    },
    async decode(codes) {
      if (fail) throw new Error(fail);
      log.push('decode');
      return new Float32Array((codes.length / 2) * HOP).fill(1);
    },
    end: () => void log.push('end'),
  };
}

function setup(frames: number, fail?: string) {
  const log: string[] = [];
  let t = 0;
  const enc = (o: unknown) => new TextEncoder().encode(JSON.stringify(o));
  const model = createGepard({
    net: async () => fakeNet(frames, log, fail),
    file: async (p) => (p === 'gepard.json' ? enc(cfg) : p.startsWith('voices/') ? new Uint8Array(4 * 2) : enc({})),
    blob: async () => new Blob([new Uint8Array(8 * 2 * 2)]),
    now: () => (t += 1), // relógio que anda 1 ms por leitura: a reprodução simulada nunca fica para trás
    rand: () => 0.5,
  });
  return { model, log };
}

describe('modelo Gepard', () => {
  it('entrega a frase em vários trechos, e a lista cresce antes de cada um ficar pronto', async () => {
    const { model } = setup(100);
    const parts = await model.parts('Olá mundo.', 'pt-BR', 'gp_dev', 1);
    expect(parts).toHaveLength(1);
    const chunks = [];
    for (let i = 0; i < parts.length; i++) {
      chunks.push(await parts[i]!);
      if (i < parts.length - 1) expect(parts.length).toBeGreaterThan(i + 1);
    }
    // 12 no primeiro pedaço e no máximo 40 depois: 100 quadros dão pelo menos 4 trechos.
    expect(chunks.length).toBeGreaterThanOrEqual(4);
    expect(chunks[0]!.audio.length).toBe(12 * HOP);
    expect(chunks.reduce((n, c) => n + c.audio.length, 0)).toBe(100 * HOP);
    for (const c of chunks.slice(1)) expect(c.audio.length).toBeLessThanOrEqual(40 * HOP);
    // As duas palavras aparecem uma vez cada, em ordem.
    const words = chunks.flatMap((c) => c.events.map((e) => e.event.charIndex));
    expect(words).toEqual([0, 4]);
  });

  it('frase curta: um trecho só, o último', async () => {
    const { model } = setup(3);
    const parts = await model.parts('Sim.', 'pt-BR', 'gp_dev', 1);
    expect((await parts[0]!).audio.length).toBe(3 * HOP);
    expect(parts).toHaveLength(1);
  });

  it('gera uma frase por vez, na ordem dos pedidos', async () => {
    const { model, log } = setup(5);
    const a = await model.parts('Um.', 'pt-BR', 'gp_dev', 1);
    const b = await model.parts('Dois dois.', 'pt-BR', 'gp_dev', 1);
    await Promise.all([...a, ...b]);
    expect(log.filter((l) => l !== 'decode')).toEqual(['start 7', 'end', 'start 14', 'end']);
  });

  it('a falha da rede chega ao trecho esperado', async () => {
    const { model } = setup(20, 'GPU perdida');
    const parts = await model.parts('Olá.', 'pt-BR', 'gp_dev', 1);
    await expect(parts[0]!).rejects.toThrow('GPU perdida');
  });

  it('frase sem palavras: nenhum trecho', async () => {
    const { model } = setup(5);
    expect(await model.parts('…', 'pt-BR', 'gp_dev', 1)).toEqual([]);
  });
});
