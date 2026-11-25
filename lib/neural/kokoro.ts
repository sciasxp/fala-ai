// Motor neural (Kokoro), parte pura: texto → tokens do modelo, palavra → primeiro token dela e, depois da síntese,
// o instante de cada palavra a partir das durações. Sem ORT nem espeak aqui: o fonemizador entra como parâmetro.
//
// A frase é fonemizada inteira (a pronúncia em contexto é melhor: artigos átonos, ligações, siglas) e cada palavra
// também sozinha, só para saber quais tokens da frase são dela. As duas sequências são alinhadas por distância de
// edição, o que resiste a números que viram várias palavras e a palavras que o espeak junta ("out of" → ˌaʊɾəv).

import type { SpeechEvent } from '../messages';
import { VOCAB } from './vocab';

/** Uma cláusula do espeak, como o `getPhonemes` do espeak-phonemizer devolve (com a voz da língua já escolhida). */
export interface Clause {
  phonemes: string;
  terminator: string;
}
export type Phonemize = (text: string) => Clause[];

export const SAMPLE_RATE = 24000;
/** O modelo gera 600 amostras por quadro de duração. */
const SAMPLES_PER_FRAME = 600;
/**
 * O som sai uns 3 quadros (75 ms) antes do que as durações dizem: medido no envelope do q8 e igual ao `- 3` do
 * `join_timestamps` do kokoro de referência.
 */
const LEAD_FRAMES = 3;
const STYLE_DIM = 256;
/** Contexto de 512 tokens, menos os dois pads. */
const MAX_TOKENS = 510;
/** Alvo ao dividir uma frase longa: a frase inteira pode render mais tokens que a soma das palavras soltas. */
const CHUNK_TOKENS = 400;
const SPACE = VOCAB[' ']!;

export interface ChunkWord {
  /** Posição da palavra na frase, como no evento `word` do chrome.tts. */
  charIndex: number;
  length: number;
  /** Índice, em `tokens`, do primeiro token da palavra. */
  token: number;
}

/** Um trecho sintetizado de uma vez. Frases curtas têm um só. */
export interface Chunk {
  /** Tokens do Kokoro, sem os pads. */
  tokens: number[];
  words: ChunkWord[];
}

/** Fonemas IPA → ids do Kokoro. O NFD separa os diacríticos (ɐ̃ → ɐ + ◌̃), que o vocabulário tem à parte. */
export function toTokens(phonemes: string): number[] {
  const out: number[] = [];
  for (const ch of phonemes.normalize('NFD')) {
    const id = VOCAB[ch];
    if (id !== undefined) out.push(id);
  }
  return out;
}

/** Entrada `input_ids` do modelo: os tokens entre dois pads (0). */
export function inputIds(tokens: readonly number[]): BigInt64Array {
  const ids = new BigInt64Array(tokens.length + 2);
  tokens.forEach((t, i) => (ids[i + 1] = BigInt(t)));
  return ids;
}

/**
 * Linha de estilo da voz (arquivo .bin: 510 linhas de 256 floats) para uma entrada de n tokens: `voice[n - 1]`.
 * É uma cópia, para poder ser transferida a um worker sem levar a voz inteira junto.
 */
export function styleFor(voice: Float32Array, nTokens: number): Float32Array {
  const rows = voice.length / STYLE_DIM;
  const row = Math.min(Math.max(nTokens, 1), rows) - 1;
  return voice.slice(row * STYLE_DIM, (row + 1) * STYLE_DIM);
}

const phonemesOf = (clauses: Clause[]) =>
  clauses
    .map((c) => c.phonemes + c.terminator)
    .filter((c) => c.trim())
    .join(' ');

const segmenters = new Map<string, Intl.Segmenter>();
export function words(text: string, lang: string): { start: number; end: number }[] {
  let s = segmenters.get(lang);
  if (!s) segmenters.set(lang, (s = new Intl.Segmenter(lang, { granularity: 'word' })));
  return [...s.segment(text)].filter((w) => w.isWordLike).map((w) => ({ start: w.index, end: w.index + w.segment.length }));
}

/**
 * Prepara uma frase para o modelo: um ou mais trechos com os tokens e o primeiro token de cada palavra.
 * `text` é a frase como o reader a lê; os `charIndex` apontam para ela.
 *
 * `cut`: um trecho por pausa interna (, ; :), para vários workers dividirem a mesma frase (pool sem threads, fase 12).
 * Muda a entonação nas emendas.
 */
export function prepare(text: string, lang: string, phonemize: Phonemize, cut = false): Chunk[] {
  const ws = words(text, lang);
  if (!ws.length) return [];
  // Cada palavra leva junto o que vem até a próxima (pontuação, "%", "$"), que o espeak lê com ela. A que sai muda
  // sozinha (o "R$" de "R$ 49,90") vai junto com a seguinte, que então é lida como na frase ("49 reais e 90 centavos").
  let carry = '';
  const pieces = ws.map((w, i) => {
    const piece = carry + text.slice(w.start, ws[i + 1]?.start ?? text.length);
    const tokens = toTokens(phonemesOf(phonemize(piece)));
    carry = tokens.length ? '' : piece;
    return tokens;
  });
  const endsClause = ws.map((w, i) => /[,;:.!?…]/.test(text.slice(w.end, ws[i + 1]?.start ?? text.length)));

  const chunks: Chunk[] = [];
  for (const [first, end] of groups(pieces.map((p) => p.length + 1), endsClause, cut)) {
    const from = first === 0 ? 0 : ws[first]!.start;
    const to = end < ws.length ? ws[end]!.start : text.length;
    const tokens = toTokens(phonemesOf(phonemize(text.slice(from, to))));
    if (!tokens.length) continue;
    if (tokens.length > MAX_TOKENS) throw new Error(`trecho com ${tokens.length} tokens (máximo ${MAX_TOKENS})`);

    // Palavras soltas em sequência, separadas por espaço, cada token rotulado com o número da palavra.
    const solo: number[] = [];
    const label: number[] = [];
    for (let i = first; i < end; i++) {
      if (i > first) {
        solo.push(SPACE);
        label.push(-1);
      }
      for (const t of pieces[i]!) {
        solo.push(t);
        label.push(i);
      }
    }
    const owner = align(solo, label, tokens);
    // O espaço entre palavras nunca é o começo de uma.
    const starts: number[] = [];
    for (let i = first; i < end; i++) starts.push(owner.findIndex((o, k) => o === i && tokens[k] !== SPACE));
    // Palavra sem token (o "R" de "R$ 10", que o normalizador lê depois do número): começa junto com a seguinte.
    for (let k = starts.length - 2; k >= 0; k--) if (starts[k]! < 0) starts[k] = starts[k + 1]!;
    let token = 0;
    const chunkWords: ChunkWord[] = starts.map((at, k) => {
      token = Math.max(token, at); // mantém a ordem
      const w = ws[first + k]!;
      return { charIndex: w.start, length: w.end - w.start, token };
    });
    chunks.push({ tokens, words: chunkWords });
  }
  return chunks;
}

/**
 * Divide as palavras em grupos de até CHUNK_TOKENS, de preferência depois de uma pontuação. [início, fim). `each`: fecha
 * o grupo em toda pontuação.
 */
function groups(sizes: number[], endsClause: boolean[], each: boolean): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  while (start < sizes.length) {
    let end = start;
    let size = 0;
    let cut = -1;
    while (end < sizes.length && (end === start || size + sizes[end]! <= CHUNK_TOKENS)) {
      size += sizes[end]!;
      if (endsClause[end]) cut = end + 1;
      end++;
      if (each && endsClause[end - 1]) break;
    }
    if (end < sizes.length && cut > start) end = cut;
    out.push([start, end]);
    start = end;
  }
  return out;
}

/**
 * Alinha `a` (rotulada por `labels`) a `b` pela distância de edição e devolve o rótulo de cada token de `b`
 * (-1 se ele não corresponde a nenhum token de `a`).
 */
export function align(a: readonly number[], labels: readonly number[], b: readonly number[]): number[] {
  const n = a.length;
  const m = b.length;
  const w = m + 1;
  const d = new Uint16Array((n + 1) * w);
  const cost = (i: number, j: number) => (a[i - 1] === b[j - 1] ? 0 : 1);
  for (let j = 0; j <= m; j++) d[j] = j;
  for (let i = 1; i <= n; i++) {
    d[i * w] = i;
    for (let j = 1; j <= m; j++) {
      d[i * w + j] = Math.min(d[(i - 1) * w + j - 1]! + cost(i, j), d[(i - 1) * w + j]! + 1, d[i * w + j - 1]! + 1);
    }
  }
  const out = new Array<number>(m).fill(-1);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const here = d[i * w + j]!;
    if (here === d[(i - 1) * w + j - 1]! + cost(i, j)) out[--j] = labels[--i]!;
    else if (here === d[(i - 1) * w + j]! + 1) i--;
    else j--;
  }
  return out;
}

/**
 * Eventos `word` de um trecho já sintetizado, com o instante (em segundos, a partir do início do áudio do trecho)
 * em que cada palavra começa. `durations` é a saída do modelo: uma por token, incluindo os dois pads.
 */
export function wordEvents(chunk: Chunk, durations: ArrayLike<number>): { at: number; event: SpeechEvent }[] {
  if (durations.length !== chunk.tokens.length + 2) {
    throw new Error(`${durations.length} durações para ${chunk.tokens.length} tokens (esperado tokens + 2)`);
  }
  // O modelo arredonda cada duração (mínimo de um quadro) antes de gerar o áudio, então a soma é exata.
  const startFrame = [0];
  for (let k = 0; k < durations.length; k++) startFrame.push(startFrame[k]! + Math.max(1, Math.round(durations[k]!)));
  return chunk.words.map((w) => ({
    at: (Math.max(0, startFrame[w.token + 1]! - LEAD_FRAMES) * SAMPLES_PER_FRAME) / SAMPLE_RATE, // +1: o pad inicial
    event: { type: 'word', charIndex: w.charIndex, length: w.length },
  }));
}
