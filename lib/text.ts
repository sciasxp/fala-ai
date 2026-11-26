// Funções puras sobre o texto extraído (sem DOM), cobertas por testes unitários.

export interface Span {
  start: number;
  end: number;
}

const segmenters = new Map<string, Intl.Segmenter>();
function segmenter(lang: string, granularity: 'sentence' | 'word'): Intl.Segmenter {
  const key = `${lang}|${granularity}`;
  let s = segmenters.get(key);
  if (!s) segmenters.set(key, (s = new Intl.Segmenter(lang, { granularity })));
  return s;
}

/**
 * Abreviações com ponto antes de um nome ou número, em que o `Intl.Segmenter` corta a frase ("Dr. " | "Patel said",
 * "O Sr. " | "Silva chegou"): a frase cortada sai com pausa, e o normalizador não vê o nome. Só as de título, cargo e
 * mês, que não costumam fechar frase ("etc." e "Inc." fecham).
 */
const TITLE_END = new RegExp(
  `(?<![\\p{L}\\p{N}.])(?:${[
    'Sr', 'Sra', 'Srta', 'Dr', 'Dra', 'Prof', 'Profa', 'Av', 'Mr', 'Mrs', 'Ms', 'St', 'Mt', 'Ft', 'Gen', 'Sen', 'Rep',
    'Gov', 'Capt', 'Lt', 'Sgt', 'Col', 'Jan', 'Feb', 'Mar', 'Apr', 'Aug', 'Sep', 'Sept', 'Oct', 'Nov', 'Dec',
  ].join('|')})\\.$`,
  'u',
);

/** Frases com espaços aparados nas pontas; descarta trechos sem letra nem número. */
export function segmentSentences(text: string, lang: string): Span[] {
  const out: Span[] = [];
  for (const s of segmenter(lang, 'sentence').segment(text)) {
    const t = s.segment;
    const start = s.index + (t.length - t.trimStart().length);
    const end = s.index + t.trimEnd().length;
    if (!(end > start && /[\p{L}\p{N}]/u.test(t))) continue;
    const prev = out[out.length - 1];
    // Na mesma linha, a frase que acaba em abreviação de título continua na seguinte.
    if (prev && TITLE_END.test(text.slice(prev.start, prev.end)) && !text.slice(prev.end, start).includes('\n')) {
      prev.end = end;
    } else out.push({ start, end });
  }
  return out;
}

/** Para cada frase, se ela fecha um parágrafo: há quebra de linha até a seguinte, ou é a última. */
export function paragraphEnds(text: string, sentences: readonly Span[]): boolean[] {
  return sentences.map((s, i) => i === sentences.length - 1 || text.slice(s.end, sentences[i + 1]!.start).includes('\n'));
}

/** Quantos caracteres faltam, a partir de idx, para terminar a palavra que contém idx. */
export function wordLengthAt(text: string, idx: number, lang: string): number {
  const seg = segmenter(lang, 'word').segment(text).containing(idx);
  return seg ? seg.index + seg.segment.length - idx : 0;
}

/** Índice do último item com start <= off, ou -1. `items` precisa estar ordenado por start. */
export function lastAtOrBefore(items: readonly { start: number }[], off: number): number {
  let lo = 0;
  let hi = items.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (items[m]!.start <= off) {
      ans = m;
      lo = m + 1;
    } else hi = m - 1;
  }
  return ans;
}

/** Texto todo entre colchetes: notas como [1], [editar], [carece de fontes]. */
export function isBracketed(text: string): boolean {
  return /^\s*\[[^\]]*\]\s*$/.test(text);
}

/** Spans que tocam [range.start, range.end), cortados nas bordas do intervalo. */
export function clipSpans(spans: readonly Span[], range: Span): Span[] {
  return spans
    .filter((s) => s.end > range.start && s.start < range.end)
    .map((s) => ({ start: Math.max(s.start, range.start), end: Math.min(s.end, range.end) }));
}
