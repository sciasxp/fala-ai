// Gepard 1.0 (TTS autorregressivo, Apache-2.0): as partes puras do laço de geração, sem ONNX. O passo do backbone, o
// embedding de áudio e o codec rodam no worker (entrypoints/engine/gepard-worker.ts); aqui ficam a montagem do texto,
// a amostragem, a leitura dos embeddings de texto, a decisão de quando decodificar e o tempo estimado das palavras.
// A conversão e as medições estão em bench/gepard_onnx.py e bench/browser/gepard.html.
import type { SpeechEvent } from '../messages';

/** O gepard.json do repositório (bench/gepard_onnx.py pack). */
export interface GepardConfig {
  special_tokens: { start_of_text: number; end_of_text: number; start_of_speech: number };
  vocab_sizes: number[];
  text_repetition: { enabled: boolean; target_text_tokens: number; apply_below: number; max_repeats: number };
  hidden_size: number;
  vocab_size: number;
  layers: number;
  kv_heads: number;
  head_dim: number;
  sample_rate: number;
  /** Amostras de áudio por quadro. */
  hop: number;
  /** Quadros por chamada do codec de T fixo e, deles, quantos são contexto (o campo receptivo do codec causal). */
  codec_chunk: number;
  codec_context: number;
  temperature: number;
  stop_threshold: number;
  voice_tokens: number;
}

/**
 * Os ids de texto do modelo, com a repetição adaptativa do treino (gepard_inference/text_repetition.py): um texto
 * curto entra R vezes para o modelo "pegar" o texto, e só a última cópia leva o início da fala.
 *   [ (SOT texto EOT) × (R−1) | SOT texto EOT SOS ]
 */
export function textIds(tokens: readonly number[], cfg: GepardConfig): number[] {
  const { start_of_text: sot, end_of_text: eot, start_of_speech: sos } = cfg.special_tokens;
  const r = cfg.text_repetition;
  const n = tokens.length;
  let R = 1;
  if (r.enabled && n > 0 && n < r.apply_below && n < r.target_text_tokens) {
    R = Math.max(1, Math.min(Math.ceil(r.target_text_tokens / n), r.max_repeats));
  }
  const block = [sot, ...tokens, eot];
  return [...Array.from({ length: R - 1 }, () => block).flat(), ...block, sos];
}

/** Um quadro de áudio: um código por cabeça, amostrado com temperatura (sem top-k, como no padrão do gepard). */
export function sampleFrame(logits: ArrayLike<number>, vocab: readonly number[], temperature: number, rand: () => number): BigInt64Array {
  const frame = new BigInt64Array(vocab.length);
  let o = 0;
  vocab.forEach((n, h) => {
    let max = -Infinity;
    for (let i = 0; i < n; i++) max = Math.max(max, logits[o + i]!);
    const p = new Float64Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += p[i] = Math.exp((logits[o + i]! - max) / temperature);
    let u = rand() * sum;
    let i = 0;
    while (i < n - 1 && (u -= p[i]!) > 0) i++;
    frame[h] = BigInt(i);
    o += n;
  });
  return frame;
}

/** fp16 (os bits, como no Uint16Array da tabela) para número. */
export function f16(h: number): number {
  const e = (h >> 10) & 0x1f;
  const m = h & 0x3ff;
  const s = h & 0x8000 ? -1 : 1;
  if (e === 0) return s * m * 2 ** -24;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * 2 ** (e - 15);
}

/** As linhas `ids` da tabela de embeddings de texto (fp16 cru, `dim` por linha), em float32. */
export function embedRows(table: Uint16Array, ids: readonly number[], dim: number): Float32Array {
  const out = new Float32Array(ids.length * dim);
  ids.forEach((id, r) => {
    const base = id * dim;
    for (let i = 0; i < dim; i++) out[r * dim + i] = f16(table[base + i]!);
  });
  return out;
}

/**
 * Pedaços adaptativos do codec (medido em bench/browser/gepard.html): o primeiro tem `first` quadros, para começar a
 * tocar cedo; depois os quadros se acumulam até `max`, mas o pedaço sai antes se esperar mais um quadro arriscar
 * pausa na reprodução. Tempos em ms desde o início da frase; `playEnd` é o fim do áudio já entregue; `audioMs` é o
 * áudio de um quadro.
 */
export interface DecodePolicy {
  first: number;
  max: number;
  /** Folga contra o ruído da medição: com 60 ms sobravam pausas de 10–20 ms, com 100 nenhuma. */
  margin: number;
}
export const DECODE_POLICY: DecodePolicy = { first: 12, max: 40, margin: 100 };

export function shouldDecode(
  pending: number,
  decoded: number,
  t: { now: number; playEnd: number; frameMs: number; decodeMs: number; audioMs: number },
  p: DecodePolicy = DECODE_POLICY,
): boolean {
  if (pending <= 0) return false;
  if (decoded === 0) return pending >= p.first;
  if (pending >= p.max) return true;
  // Um pedaço só se paga se o áudio dele (n × audioMs) cobre o custo de gerá-lo e decodificá-lo (n × frameMs + codec).
  // Menor que isso, decodificar cedo só atrasa mais: no WebKit (codec ~300 ms) a geração atrasada caía para pedaços de
  // 1 quadro e o RTF ia a 7.
  const gain = t.audioMs - t.frameMs;
  const least = gain > 0 ? Math.ceil(t.decodeMs / gain) : p.max;
  return pending >= least && t.now + t.frameMs + t.decodeMs + p.margin >= t.playEnd;
}

/** Média móvel do custo de um quadro ou do codec. */
export const ema = (prev: number | null, x: number, keep = 0.8) => (prev === null ? x : keep * prev + (1 - keep) * x);

/**
 * O gepard não diz quando cada palavra é falada: o tempo é estimado pelas letras, com a duração por letra das frases
 * anteriores (`secondsPerLetter`). `words` são as palavras do texto lido (charIndex/length nele).
 */
export interface TimedWord {
  start: number;
  end: number;
  /** Letras faladas, quando diferem das escritas ("21h30" → "vinte e uma horas e trinta"). */
  letters?: number;
}
const spoken = (w: TimedWord) => w.letters ?? w.end - w.start + 1; // +1: o espaço ou a pontuação depois da palavra

export function estimateWords(words: readonly TimedWord[], secondsPerLetter: number) {
  let letters = 0;
  return words.map((w) => {
    const at = letters * secondsPerLetter;
    letters += spoken(w);
    return { at, charIndex: w.start, length: w.end - w.start };
  });
}

/** Letras que contam no tempo de uma frase (mesma conta de `estimateWords`). */
export const lettersOf = (words: readonly TimedWord[]) => words.reduce((n, w) => n + spoken(w), 0);

/**
 * Os eventos de palavra de um pedaço que cobre [from, to) s da frase, com o tempo relativo ao início do pedaço. No
 * último pedaço entram as palavras que sobraram (a estimativa passou do fim real), espalhadas pelo que resta dele.
 */
export function chunkWords(
  placed: readonly { at: number; charIndex: number; length: number }[],
  from: number,
  to: number,
  last: boolean,
): { at: number; event: SpeechEvent }[] {
  const mine = placed.filter((w) => w.at >= from && (last || w.at < to));
  const late = last ? mine.filter((w) => w.at >= to) : [];
  const onTime = mine.filter((w) => w.at < to);
  const span = to - from;
  const start = onTime.length ? onTime[onTime.length - 1]!.at - from : 0;
  return [
    ...onTime.map((w) => ({ at: w.at - from, event: { type: 'word', charIndex: w.charIndex, length: w.length } })),
    ...late.map((w, i) => ({
      at: start + ((span - start) * (i + 1)) / (late.length + 1),
      event: { type: 'word', charIndex: w.charIndex, length: w.length },
    })),
  ];
}
