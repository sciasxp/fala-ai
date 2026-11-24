// Destaque de palavra do Kitten: o primeiro token de cada palavra no trecho e o instante dela pelas durações. Usa o
// espeak com os dados que vão na extensão (lib/neural/kitten-espeak/), então roda sem os modelos.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEspeakTie } from '../../lib/neural/espeak';
import { finish, KITTEN_VOCAB, phonemize, prepare, tokens, type EspeakTie, type KittenChunk } from '../../lib/neural/kitten';
import { normalizePtBR } from '../../lib/neural/normalize';

let espeak: EspeakTie;
beforeAll(async () => {
  const { files } = JSON.parse(readFileSync('lib/neural/kitten-espeak/manifest.json', 'utf8'));
  const data = new Uint8Array(readFileSync('lib/neural/kitten-espeak/data.data'));
  espeak = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data }, 'pt-br');
});
const prep = (text: string) => prepare(text, 'pt-BR', espeak, normalizePtBR);
const ID = Object.fromEntries(Object.entries(KITTEN_VOCAB).map(([c, i]) => [i, c]));
/** Os fonemas do trecho a partir do token da palavra, até o próximo espaço. */
const from = (c: KittenChunk, token: number) => c.tokens.slice(token).map((t) => ID[t]).join('').split(' ')[0];

describe('prepare', () => {
  it('os tokens são os do kittenml (phonemize sobre o texto normalizado)', () => {
    const text = 'O INSS pagou R$ 49,90 à Prof. Ana.';
    expect(prep(text).map((c) => c.tokens)).toEqual(phonemize(normalizePtBR(text), espeak).map(tokens));
  });

  it('cada palavra aponta para o começo dela, na ordem', () => {
    const text = 'À noite, o pai saiu com o cachorro.';
    const [c] = prep(text);
    expect(c!.words.map((w) => text.slice(w.charIndex, w.charIndex + w.length))).toEqual(['À', 'noite', 'o', 'pai', 'saiu', 'com', 'o', 'cachorro']);
    const tok = c!.words.map((w) => w.token);
    tok.slice(1).forEach((t, i) => expect(t).toBeGreaterThan(tok[i]!));
    expect(tok[0]).toBe(1); // logo depois do pad
    expect(from(c!, tok[1]!)).toMatch(/^n/);
    expect(from(c!, tok[3]!)).toMatch(/^p/);
    expect(from(c!, tok[7]!)).toMatch(/^k/);
  });

  it('número e símbolo lidos com várias palavras: a palavra seguinte continua no lugar certo', () => {
    const text = 'Paguei R$ 49,90 ontem.';
    const [c] = prep(text);
    const w = c!.words;
    expect(w.map((x) => text.slice(x.charIndex, x.charIndex + x.length))).toEqual(['Paguei', 'R', '49,90', 'ontem']);
    expect(from(c!, w.at(-1)!.token)).toMatch(/^ˈ?o/);
    expect(w[1]!.token).toBe(w[2]!.token); // o "R" é lido depois do número ("49 reais"): começa junto com ele
    w.slice(1).forEach((x, i) => expect(x.token).toBeGreaterThanOrEqual(w[i]!.token));
  });

  it('texto longo: as palavras se dividem pelos trechos, cada uma no seu', () => {
    const s = 'Depois ela voltou para casa, fez um café bem forte e ficou lendo até a hora de dormir, sem pressa nenhuma. ';
    const text = s.repeat(4).trim();
    const chunks = prep(text);
    expect(chunks.length).toBeGreaterThan(1);
    const all = chunks.flatMap((c) => c.words);
    expect(all).toHaveLength(text.split(' ').length);
    expect(all.map((w) => w.charIndex)).toEqual([...all.map((w) => w.charIndex)].sort((a, b) => a - b));
    for (const c of chunks) for (const w of c.words) expect(w.token).toBeLessThan(c.tokens.length - 2);
    // A primeira palavra de cada trecho seguinte é a primeira depois do corte, no começo do trecho.
    for (const c of chunks.slice(1)) expect(c.words[0]!.token).toBe(1);
  });

  it('só pontuação: nenhum trecho ou nenhuma palavra', () => {
    expect(prep('...').flatMap((c) => c.words)).toEqual([]);
  });
});

describe('finish: tempo das palavras', () => {
  const chunk: KittenChunk = { tokens: [0, 1, 2, 3, 10, 0], words: [{ charIndex: 0, length: 1, token: 1 }, { charIndex: 2, length: 1, token: 3 }] };
  const dur = [10, 4, 2, 6, 3, 5];
  const samples = 30 * 600;
  const at = (n: number, first: boolean, d: number[] = dur) => finish(chunk, new Float32Array(n), d, first).events.map((e) => e.at);
  it('primeiro trecho: início do token menos 3 quadros', () => {
    expect(at(samples, true)).toEqual([(7 * 600) / 24000, (13 * 600) / 24000]);
  });
  it('trecho seguinte: desconta a pausa inicial cortada (todo o pad menos um quadro)', () => {
    expect(at(samples, false)).toEqual([0, (4 * 600) / 24000]);
  });
  it('recusa durações que não batem com os tokens', () => {
    expect(() => at(samples, true, [1, 2])).toThrow();
  });
  it('trecho curto demais para o corte: o áudio fica inteiro e as palavras não descontam o corte', () => {
    // 12 amostras para 30 quadros: o pad inicial (9) + o final (4) + 1 quadro não cabem.
    expect(finish(chunk, new Float32Array(12), dur, false).audio).toHaveLength(12);
    expect(at(12, false)).toEqual([7 / 24000, 13 / 24000]);
  });
});
