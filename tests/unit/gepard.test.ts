// Partes puras do gepard: repetição do texto (casos tirados do gepard_inference em Python), amostragem, fp16, a
// política dos pedaços do codec e o tempo estimado das palavras.
import { describe, expect, it } from 'vitest';
import {
  chunkWords, DECODE_POLICY, embedRows, estimateWords, f16, lettersOf, sampleFrame, shouldDecode, textIds,
  type GepardConfig,
} from '../../lib/neural/gepard';

const cfg = {
  special_tokens: { start_of_text: 248073, end_of_text: 248074, start_of_speech: 248070 },
  text_repetition: { enabled: true, target_text_tokens: 16, apply_below: 13, max_repeats: 8 },
} as GepardConfig;
const S = 248073, E = 248074, A = 248070;

describe('textIds', () => {
  it('repete o texto curto como o treino: só a última cópia leva o início da fala', () => {
    expect(textIds([7], cfg)).toEqual([...Array(7).fill([S, 7, E]).flat(), S, 7, E, A]); // 8 cópias (o teto)
    expect(textIds([1, 2, 3], cfg)).toEqual([...Array(5).fill([S, 1, 2, 3, E]).flat(), S, 1, 2, 3, E, A]);
    const twelve = Array.from({ length: 12 }, (_, i) => i);
    expect(textIds(twelve, cfg)).toEqual([S, ...twelve, E, S, ...twelve, E, A]);
  });

  it('não repete a partir de apply_below tokens nem texto vazio', () => {
    const thirteen = Array.from({ length: 13 }, (_, i) => i);
    expect(textIds(thirteen, cfg)).toEqual([S, ...thirteen, E, A]);
    expect(textIds([], cfg)).toEqual([S, E, A]);
  });
});

describe('sampleFrame', () => {
  it('amostra cada cabeça no próprio trecho dos logits', () => {
    // cabeça 0 (3 códigos): o 2 domina; cabeça 1 (2 códigos): o 0 domina
    const logits = [0, 0, 50, 50, 0];
    expect([...sampleFrame(logits, [3, 2], 1, () => 0.5)]).toEqual([2n, 0n]);
  });

  it('com temperatura baixa fica no máximo; com o sorteio no fim vai ao último código', () => {
    expect([...sampleFrame([1, 2, 1.5], [3], 0.01, () => 0.99)]).toEqual([1n]);
    expect([...sampleFrame([0, 0, 0], [3], 1, () => 0.999)]).toEqual([2n]);
  });
});

describe('fp16', () => {
  it('converte os bits', () => {
    expect(f16(0x3c00)).toBe(1);
    expect(f16(0xc000)).toBe(-2);
    expect(f16(0x3555)).toBeCloseTo(1 / 3, 3);
    expect(f16(0x0001)).toBe(2 ** -24);
    expect(f16(0x7c00)).toBe(Infinity);
  });

  it('lê as linhas pedidas da tabela', () => {
    const table = new Uint16Array([0x3c00, 0x4000, 0x4200, 0x4400]); // 2 linhas de 2: [1, 2], [3, 4]
    expect([...embedRows(table, [1, 0, 1], 2)]).toEqual([3, 4, 1, 2, 3, 4]);
  });
});

describe('shouldDecode', () => {
  const t = { now: 1000, playEnd: 5000, frameMs: 27, decodeMs: 30, audioMs: 46.4 };
  it('o primeiro pedaço sai com `first` quadros', () => {
    expect(shouldDecode(DECODE_POLICY.first - 1, 0, t)).toBe(false);
    expect(shouldDecode(DECODE_POLICY.first, 0, t)).toBe(true);
  });
  it('depois acumula até o máximo enquanto há folga', () => {
    expect(shouldDecode(20, 12, t)).toBe(false);
    expect(shouldDecode(DECODE_POLICY.max, 12, t)).toBe(true);
  });
  it('sai antes se esperar mais um quadro arriscar pausa', () => {
    expect(shouldDecode(3, 12, { ...t, now: 5000 - 27 - 30 - 100 })).toBe(true);
    expect(shouldDecode(3, 12, { ...t, now: 5000 - 27 - 30 - 101 })).toBe(false);
    expect(shouldDecode(0, 12, { ...t, now: 9999 })).toBe(false);
  });
  it('atrasado, não decodifica pedaço que não se paga: espera o mínimo (codec ÷ ganho por quadro)', () => {
    const late = { ...t, now: 9999, frameMs: 36, decodeMs: 300 }; // WebKit: 300 / (46,4 − 36) → 29 quadros
    expect(shouldDecode(28, 12, late)).toBe(false);
    expect(shouldDecode(29, 12, late)).toBe(true);
    expect(shouldDecode(DECODE_POLICY.max, 12, { ...late, frameMs: 50 })).toBe(true); // sem ganho: só no máximo
    expect(shouldDecode(39, 12, { ...late, frameMs: 50 })).toBe(false);
  });
});

describe('palavras', () => {
  const words = [{ start: 0, end: 3 }, { start: 4, end: 9 }, { start: 10, end: 12 }]; // "Sol nasce cedo" (aprox.)
  it('estima o início de cada palavra pelas letras', () => {
    const placed = estimateWords(words, 0.1);
    expect(placed.map((w) => +w.at.toFixed(2))).toEqual([0, 0.4, 1]);
    expect(lettersOf(words)).toBe(13);
  });

  it('põe cada palavra no pedaço que a cobre, com o tempo relativo a ele', () => {
    const placed = estimateWords(words, 0.1);
    expect(chunkWords(placed, 0, 0.5, false).map((e) => [+e.at.toFixed(2), e.event.charIndex])).toEqual([[0, 0], [0.4, 4]]);
    expect(chunkWords(placed, 0.5, 2, true).map((e) => [+e.at.toFixed(2), e.event.charIndex])).toEqual([[0.5, 10]]);
  });

  it('no último pedaço, as palavras que a estimativa jogou para depois do fim cabem no que resta dele', () => {
    const placed = estimateWords(words, 1); // estimativa lenta demais: 0, 4 e 10 s
    const ev = chunkWords(placed, 0, 3, true);
    expect(ev.map((e) => e.event.charIndex)).toEqual([0, 4, 10]);
    expect(ev.every((e) => e.at < 3)).toBe(true);
  });
});
