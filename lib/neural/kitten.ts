// Motor neural (Kitten 2 mini), parte pura: texto → trechos de fonemas → tokens, exatamente como o frontend do
// kittenml para as línguas que vão pelo espeak (kittentts2_tiny/frontend, fonemizador v2). Em camadas, de dentro
// para fora: o `phonemizer` do Python (EspeakBackend com preserve_punctuation, with_stress e tie), o `EspeakG2P` do
// misaki (mapa dos fonemas com tie para símbolos únicos), o FOLD do treino e o corte em trechos de até 350 fonemas.
// O espeak entra como parâmetro: a fonemização com tie de espeak.ts, com os dados da revisão do treino.

import { align, words as wordSpans, type ChunkWord } from './kokoro';
import type { SpeechEvent } from '../messages';
import { VOCAB } from './vocab';

/** Texto → fonemas IPA com o tie U+0361, as cláusulas juntas por espaço (o `text_to_phonemes` do `phonemizer`). */
export type EspeakTie = (text: string) => string;

/** O vocabulário do Kokoro, com os mesmos ids, mais 6 símbolos em ids que ele não usa. */
export const KITTEN_VOCAB: Readonly<Record<string, number>> = { ...VOCAB, ʕ: 7, ħ: 8, ˤ: 26, ʑ: 27, ʏ: 28, ʉ: 29 };
/** "…": o token que o Kitten põe no fim de todo trecho, antes do pad. */
const END_TOKEN = 10;
/** p90 do tamanho, em fonemas, das frases do treino. */
const MAX_PHON = 350;

// ---- phonemizer 3.6 (punctuation.py e backend/espeak/espeak.py) -------------------------------------------------

/** As marcas padrão; vírgula e ponto entre algarismos (10,75 e 6.400) não contam. */
const MARKS = /(\s*(?:[;:!?¡¿—…"«»“”(){}[\]]|(?<![0-9])[,.]|[,.](?![0-9]))+\s*)+/gu;
const INLINE = new Set('"«»“”‘’„‹›()[]{}');
/** Aspas e parênteses não interrompem a fala: as palavras dos dois lados são fonemizadas juntas também. */
const isInline = (mark: string) => {
  const m = mark.replace(/\s/gu, '');
  return m.length > 0 && [...m].every((c) => INLINE.has(c));
};
const words = (s: string) => s.split(' ').filter(Boolean);

/**
 * `_postprocess_line`: junta as linhas, tira as marcas de troca de idioma, põe "^" no lugar do tie. Antes, tira o "ʲ"
 * que o espeak do WASM, mais novo que o 1.52 do treino, põe depois de um i diante de vogal ("dias" → d͡ʒˈiʲɐs): com os
 * mesmos dados, o 1.52 não o emite nunca em pt. Em russo o ʲ é fonema; outra língua pede outra verificação.
 */
function postprocess(line: string): string {
  line = line.replaceAll('ʲ', '');
  line = line.trim().replaceAll('\n', ' ').replaceAll('  ', ' ');
  line = line.replace(/_+/g, '_').replaceAll('_ ', ' ');
  line = line.replace(/\(.+?\)/g, '');
  if (!line) return '';
  return `${line.split(' ').map((w) => w.trim().replaceAll('͡', '^')).join(' ')} `;
}

/** `EspeakBackend.phonemize([text])` com preserve_punctuation, with_stress e tie='^'. */
function phonemizer(text: string, espeak: EspeakTie): string {
  // preserve(): os trechos entre as marcas vão ao espeak; as marcas voltam no lugar depois.
  const chunks: string[] = [];
  const parts: (number | string)[] = [];
  let cursor = 0;
  for (const m of text.matchAll(MARKS)) {
    if (m.index > cursor) parts.push(chunks.push(text.slice(cursor, m.index)) - 1);
    parts.push(m[0]);
    cursor = m.index + m[0].length;
  }
  if (cursor < text.length) parts.push(chunks.push(text.slice(cursor)) - 1);

  // inline_groups(): trechos separados só por aspas ou parênteses.
  const groups: number[][] = [];
  let group: number[] = [];
  parts.forEach((part, i) => {
    if (typeof part !== 'number') return;
    if (group.length && i >= 2 && parts[i - 2] === group.at(-1) && isInline(parts[i - 1] as string)) group.push(part);
    else {
      if (group.length > 1) groups.push(group);
      group = [part];
    }
  });
  if (group.length > 1) groups.push(group);

  const out = chunks.map((c) => postprocess(espeak(c)));
  const inContext = new Map<number, string>();
  for (const g of groups) {
    const whole = postprocess(espeak(g.map((c) => chunks[c]).join(' ')));
    // _context(): só se o grupo inteiro tem tantas palavras quanto os trechos sozinhos.
    const counts = g.map((c) => words(out[c]!).length);
    if (counts.some((n) => !n) || words(whole).length !== counts.reduce((a, b) => a + b)) continue;
    const starts = new Set<number>();
    counts.slice(0, -1).reduce((acc, n) => (starts.add(acc + n), acc + n), 0);
    const pieces = whole.split(' ');
    const cuts = [0];
    let n = 0;
    pieces.forEach((p, i) => {
      if (!p) return;
      if (starts.has(n)) cuts.push(i);
      n++;
    });
    cuts.push(pieces.length);
    g.forEach((c, k) => inContext.set(c, pieces.slice(cuts[k], cuts[k + 1]).join(' ')));
  }

  // restore()
  let result = '';
  let mark: string | null = null;
  for (const part of parts) {
    if (typeof part === 'string') {
      if (result.endsWith(' ')) result = result.slice(0, -1);
      mark = part;
      result += mark;
    } else {
      const chunk = inContext.get(part) ?? out[part]!;
      if (chunk) {
        result += chunk;
        mark = null;
      }
    }
  }
  if (mark !== null && !mark.endsWith(' ')) result += ' ';
  return result;
}

// ---- misaki EspeakG2P (versão None) e phonemize_v2 --------------------------------------------------------------

const E2M: [string, string][] = [
  ['a^ɪ', 'I'], ['a^ʊ', 'W'], ['d^z', 'ʣ'], ['d^ʒ', 'ʤ'], ['e^ɪ', 'A'], ['o^ʊ', 'O'],
  ['s^s', 'S'], ['t^s', 'ʦ'], ['t^ʃ', 'ʧ'], ['ɔ^ɪ', 'Y'], ['ə^ʊ', 'Q'],
];

/** FOLD do v1 e o FOLD_EXTRA do v2, nessa ordem. */
const FOLD: [string, string][] = [
  ['̪', ''], ['̩', ''], ['̍', ''], ['̯', ''], ['ɭ', 'l'], ['ɫ', 'l'], ['ɵ', 'ø'],
  ['ε', 'ɛ'], ['\u0005', ''], ['\u0006', ''], ['\u0007', ''], ['\u0008', ''], ['{', ''], ['}', ''], ['[', ''],
  [']', ''], ['¿', ''], ['¡', ''], [' ', ' '],
  [' ', ' '], ['\t', ' '], ['«', ''], ['»', ''], ['‘', ''], ['’', ''], ["'", ''], ['~', ''], ['·', ''], ['#', ''],
  ['g', 'ɡ'],
];

/** O texto inteiro de uma vez: fonemas já filtrados pelo vocabulário. */
function g2p(text: string, espeak: EspeakTie): string {
  text = text.replaceAll('«', '“').replaceAll('»', '”').replaceAll('(', '«').replaceAll(')', '»');
  let ps = phonemizer(text, espeak).trim();
  for (const [from, to] of E2M) ps = ps.replaceAll(from, to);
  ps = ps.replaceAll('^', '').replaceAll('-', '').replaceAll('«', '(').replaceAll('»', ')');
  ps = ps.trim();
  for (const [from, to] of FOLD) ps = ps.replaceAll(from, to);
  return [...ps].filter((c) => c in KITTEN_VOCAB).join('');
}

// ---- frontend/__init__.py: front_end e _wrap ---------------------------------------------------------------------

const SENTENCE = /(?<=[.!?…।])\s+|(?<=[。！？])/u;
const len = (s: string) => [...s].length;

/** Corta nos espaços uma sequência de fonemas maior que MAX_PHON. */
function* wrap(ps: string): Generator<string> {
  while (len(ps) > MAX_PHON) {
    const head = [...ps].slice(0, MAX_PHON).join('');
    const space = head.lastIndexOf(' ');
    const cut = space > 0 ? space : head.length;
    yield ps.slice(0, cut);
    ps = ps.slice(cut).trim();
  }
  if (ps) yield ps;
}

/**
 * Pedaços de uma frase nas pausas internas (, ; : —), com a pontuação no pedaço da esquerda. Vírgula entre
 * algarismos (49,90) não corta, porque não tem espaço depois.
 */
export const clauses = (sentence: string) => sentence.split(/(?<=[,;:])\s+|\s+(?=—)/u).filter((p) => p.trim());

/** Texto → trechos de fonemas, cada um sintetizado de uma vez. Texto longo é cortado em fim de frase. */
export function phonemize(text: string, espeak: EspeakTie): string[] {
  const whole = g2p(text, espeak);
  if (len(whole) <= MAX_PHON) return whole ? [whole] : [];
  const chunks: string[] = [];
  let cur = '';
  for (const sentence of text.split(SENTENCE)) {
    if (!sentence.trim()) continue;
    for (const ps of wrap(g2p(sentence, espeak))) {
      if (cur && len(cur) + 1 + len(ps) > MAX_PHON) {
        chunks.push(cur);
        cur = ps;
      } else cur = `${cur} ${ps}`.trim();
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

/** Entrada `input_ids` de um trecho: pad, fonemas, "…" e pad. */
export function tokens(phonemes: string): number[] {
  const ids = [0];
  for (const c of phonemes) {
    const id = KITTEN_VOCAB[c] ?? (c === '(' || c === ')' ? KITTEN_VOCAB[','] : undefined);
    if (id !== undefined) ids.push(id);
  }
  return [...ids, END_TOKEN, 0];
}

// ---- model.py: estilo e pós-processamento de cada trecho ---------------------------------------------------------

export const SAMPLE_RATE = 24000;
const STYLE_DIM = 256;
/** Silêncio entre dois trechos da mesma frase. */
const GAP_SAMPLES = 0.15 * SAMPLE_RATE;
const FADE = 120; // ~5 ms
/**
 * O som sai uns 3 quadros (75 ms) antes do que as durações dizem, como no Kokoro. Medido com o Whisper em ~180
 * palavras por voz (bench/browser/lead.bench.ts e bench/lead_whisper.py): mediana de 4,0 a 4,2 quadros no Kitten e
 * 3,6 no Kokoro, cujo valor conhecido é 3; a diferença fica abaixo de um quadro.
 */
const LEAD_FRAMES = 3;

/** Linha de estilo para uma entrada de n tokens (os pads e o "…" contam): `pack[min(n - 1, 509)]`, em cópia. */
export function styleFor(pack: Float32Array, nTokens: number): Float32Array {
  const row = Math.min(Math.max(nTokens, 1), pack.length / STYLE_DIM) - 1;
  return pack.slice(row * STYLE_DIM, (row + 1) * STYLE_DIM);
}

/**
 * O corte de um trecho: a pausa do começo (menos no primeiro trecho) e a do fim, pelas durações do pad inicial e do
 * final (um quadro fica). Num trecho curto demais para o corte, não corta nada.
 */
function cutOf(samples: number, durations: ArrayLike<number>, first: boolean) {
  let total = 0;
  for (let i = 0; i < durations.length; i++) total += durations[i]!;
  const perFrame = Math.max(1, Math.round(samples / Math.max(total, 1)));
  const lead = first ? 0 : Math.max(0, durations[0]! - 1) * perFrame;
  const trail = Math.max(0, durations[durations.length - 1]! - 1) * perFrame;
  return lead + trail + perFrame < samples ? { perFrame, lead, trail } : { perFrame, lead: 0, trail: 0 };
}

/**
 * Áudio de um trecho como o `_chunk` do kittenml: o corte de `cutOf` e fades de 5 ms. `durations` tem uma por token.
 */
export function finishChunk(wave: Float32Array, durations: ArrayLike<number>, first: boolean): Float32Array {
  const { lead, trail } = cutOf(wave.length, durations, first);
  const w = Float32Array.from(wave.subarray(lead, wave.length - trail), (x) => Math.max(-1, Math.min(1, x)));
  const f = Math.min(FADE, Math.floor(w.length / 8));
  for (let i = 0; i < f; i++) {
    const gain = f > 1 ? i / (f - 1) : 0; // np.linspace(0, 1, f)
    w[i]! *= gain;
    w[w.length - 1 - i]! *= gain;
  }
  return w;
}

/**
 * O trecho pronto: o áudio de `finishChunk` e o instante (s, desde o começo do áudio já cortado) em que cada palavra
 * começa, descontando o mesmo corte. `durations`: uma por token de entrada.
 */
export function finish(
  chunk: KittenChunk,
  wave: Float32Array,
  durations: ArrayLike<number>,
  first: boolean,
): { audio: Float32Array; events: { at: number; event: SpeechEvent }[] } {
  if (durations.length !== chunk.tokens.length) throw new Error(`${durations.length} durações para ${chunk.tokens.length} tokens`);
  const { perFrame, lead } = cutOf(wave.length, durations, first);
  const startFrame = [0];
  for (let k = 0; k < durations.length; k++) startFrame.push(startFrame[k]! + durations[k]!);
  const events = chunk.words.map((w) => ({
    at: Math.max(0, (startFrame[w.token]! - LEAD_FRAMES) * perFrame - lead) / SAMPLE_RATE,
    event: { type: 'word', charIndex: w.charIndex, length: w.length },
  }));
  return { audio: finishChunk(wave, durations, first), events };
}

/** Um trecho com o silêncio que vem depois dele, quando não é o último da frase. */
export function withGap(part: Float32Array): Float32Array {
  const out = new Float32Array(part.length + GAP_SAMPLES);
  out.set(part);
  return out;
}

/** Os trechos de uma frase com o silêncio entre eles (não depois do último). */
export function withGaps(parts: Float32Array[]): Float32Array[] {
  return parts.map((p, i) => (i === parts.length - 1 ? p : withGap(p)));
}

// ---- destaque de palavra -----------------------------------------------------------------------------------------

/** Um trecho do Kitten: os tokens de entrada (com os pads e o "…") e o primeiro token de cada palavra nele. */
export interface KittenChunk {
  tokens: number[];
  /** `token` é o índice em `tokens`, já contando o pad inicial. */
  words: ChunkWord[];
}

const SPACE = KITTEN_VOCAB[' ']!;
/** Os tokens de um trecho sem o pad inicial e sem o "…" e o pad do fim. */
const body = (t: number[]) => t.slice(1, -2);

/**
 * Prepara uma frase como o kittenml (os mesmos trechos e tokens de `phonemize`, sobre o texto normalizado) e acha o
 * primeiro token de cada palavra do texto original: cada palavra é fonemizada sozinha e alinhada, por distância de
 * edição, à sequência da frase inteira, como no Kokoro. `charIndex` aponta para `text`.
 *
 * `cut`: um trecho por pedaço de `clauses`, para vários workers dividirem a mesma frase (pool sem threads, fase 12).
 * Muda a entonação nas emendas.
 */
export function prepare(text: string, lang: string, espeak: EspeakTie, normalize: (t: string) => string, cut = false): KittenChunk[] {
  const normalized = normalize(text);
  const chunks = (cut ? clauses(normalized) : [normalized])
    .flatMap((piece) => phonemize(piece, espeak))
    .map((ps) => ({ tokens: tokens(ps), words: [] as ChunkWord[] }));
  if (!chunks.length) return [];
  // A frase inteira, trecho após trecho, e de onde veio cada token.
  const whole: number[] = [];
  const from: [number, number][] = [];
  chunks.forEach((c, k) => body(c.tokens).forEach((t, i) => {
    whole.push(t);
    from.push([k, i + 1]);
  }));
  if (!whole.length) return chunks; // só pontuação: nada para destacar

  const ws = wordSpans(text, lang);
  // Como no Kokoro: cada palavra leva o que vem até a próxima; a que sai muda vai junto com a seguinte.
  let carry = '';
  const solo: number[] = [];
  const label: number[] = [];
  ws.forEach((w, i) => {
    const piece = carry + text.slice(w.start, ws[i + 1]?.start ?? text.length);
    const toks = phonemize(normalize(piece), espeak).flatMap((ps) => body(tokens(ps)));
    carry = toks.length ? '' : piece;
    if (!toks.length) return;
    if (solo.length) {
      solo.push(SPACE);
      label.push(-1);
    }
    for (const t of toks) {
      solo.push(t);
      label.push(i);
    }
  });
  const owner = align(solo, label, whole);
  const starts = ws.map((_, i) => owner.findIndex((o, k) => o === i && whole[k] !== SPACE));
  // Palavra sem token (lida junto com a seguinte): começa com a seguinte.
  for (let i = starts.length - 2; i >= 0; i--) if (starts[i]! < 0) starts[i] = starts[i + 1]!;
  let at = 0;
  ws.forEach((w, i) => {
    if (starts[i]! >= 0) at = Math.max(at, starts[i]!); // mantém a ordem
    const [k, token] = from[at]!;
    chunks[k]!.words.push({ charIndex: w.start, length: w.end - w.start, token });
  });
  return chunks;
}
