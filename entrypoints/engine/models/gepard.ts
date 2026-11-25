// Modelo de voz natural Gepard 1.0 (autorregressivo, Apache-2.0; codec NVIDIA Open Model License). Diferente do Kokoro
// e do Kitten, gera em fluxo: a lista de trechos de `parts` cresce durante a geração. Cada trecho só é entregue depois
// que o próximo já existe na lista (ou no fim), então a reprodução, que percorre a lista pelo índice, sempre a vê
// completa. As frases são geradas uma por vez (uma só sessão WebGPU); a velocidade é ignorada.
import { Tokenizer } from '@huggingface/tokenizers';
import { voicePath } from '../../../lib/neural/catalog';
import {
  chunkWords, DECODE_POLICY, ema, embedRows, estimateWords, lettersOf, sampleFrame, shouldDecode, textIds, type GepardConfig,
} from '../../../lib/neural/gepard';
import { words } from '../../../lib/neural/kokoro';
import { normalizePtBR } from '../../../lib/neural/normalize';
import { retrying, withWhole, type NaturalModel, type SynthChunk } from './model';

export interface StepOut {
  logits: Float32Array;
  stop: number;
}

/** As redes ONNX do gepard (no app, ORT WebGPU: gepard-net.ts). Uma frase por vez: `start`, `next`…, `end`. */
export interface GepardNet {
  /** Zera o cache KV e roda o passo sobre a voz e o texto ([length × hidden]). */
  start(embeds: Float32Array, length: number): Promise<StepOut>;
  /** Embedding de áudio do quadro e um passo. */
  next(frame: BigInt64Array): Promise<StepOut>;
  /** Codec de T fixo: `codec_chunk` quadros por cabeça (cabeça a cabeça). */
  decode(codes: BigInt64Array): Promise<Float32Array>;
  /** Libera o cache KV da frase. */
  end(): void;
}

export interface GepardPorts {
  net(cfg: GepardConfig): Promise<GepardNet>;
  file(path: string): Promise<Uint8Array>;
  blob(path: string): Promise<Blob>;
  now?: () => number;
  rand?: () => number;
  /** Rastro das etapas (build de desenvolvimento). */
  log?: (s: string) => void;
}

/** Teto de quadros de uma frase (~46 s): uma frase de notícia não chega perto. */
const MAX_FRAMES = 1000;
/** Duração por letra antes da primeira frase medida (pt-BR lido). */
const FIRST_SECONDS_PER_LETTER = 0.065;

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function createGepard(ports: GepardPorts): NaturalModel {
  const now = ports.now ?? (() => performance.now());
  const rand = ports.rand ?? Math.random;
  const log = ports.log ?? (() => {});
  const json = async (path: string) => JSON.parse(new TextDecoder().decode(await ports.file(path))) as unknown;
  const assets = retrying(async () => {
    const [cfg, tokenizer, tokenizerConfig, table] = await Promise.all([
      json('gepard.json'), json('tokenizer.json'), json('tokenizer_config.json'), ports.blob('embed_tokens.f16.bin'),
    ]);
    return { cfg: cfg as GepardConfig, tok: new Tokenizer(tokenizer as object, tokenizerConfig as object), table };
  });
  const net = retrying(async () => {
    const cfg = (await assets()).cfg;
    const t = now();
    log('abrindo as redes');
    const n = await ports.net(cfg);
    log(`redes abertas em ${Math.round(now() - t)} ms`);
    return n;
  });
  const voices = new Map<string, Promise<Float32Array>>();
  function voice(id: string): Promise<Float32Array> {
    let v = voices.get(id);
    if (!v) {
      v = ports.file(voicePath(id)).then((b) => new Float32Array(b.slice().buffer));
      voices.set(id, v);
      v.catch(() => voices.delete(id));
    }
    return v;
  }

  // Medidas que passam de uma frase para a outra.
  let secondsPerLetter = FIRST_SECONDS_PER_LETTER;
  let frameMs: number | null = null;
  let decodeMs: number | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  /** As linhas da tabela de texto (fp16), lidas do Blob do cache sem carregar os 509 MB. */
  async function embedText(table: Blob, ids: readonly number[], dim: number): Promise<Float32Array> {
    const out = new Float32Array(ids.length * dim);
    await Promise.all(ids.map(async (id, r) => {
      const row = new Uint16Array(await table.slice(id * dim * 2, (id + 1) * dim * 2).arrayBuffer());
      out.set(embedRows(row, [0], dim), r * dim);
    }));
    return out;
  }

  /**
   * Gera uma frase e entrega o áudio em pedaços adaptativos (DECODE_POLICY). `playEnd` simula a reprodução desde o
   * primeiro pedaço, como em bench/browser/gepard.html.
   */
  async function generate(n: GepardNet, cfg: GepardConfig, input: Float32Array, length: number, onAudio: (pcm: Float32Array, last: boolean) => void) {
    const { codec_chunk: chunk, codec_context: context, hop, vocab_sizes: vocab } = cfg;
    const policy = { ...DECODE_POLICY, max: chunk - context };
    const frames: BigInt64Array[] = [];
    const t0 = now();
    let decoded = 0;
    let playEnd = 0;
    let held: Float32Array | null = null;
    const decode = async (end: number) => {
      const td = now();
      const lo = Math.max(0, decoded - context);
      const win = new BigInt64Array(vocab.length * chunk);
      for (let t = lo; t < end; t++) for (let h = 0; h < vocab.length; h++) win[h * chunk + (t - lo)] = frames[t]![h]!;
      const pcm = (await n.decode(win)).slice((decoded - lo) * hop, (end - lo) * hop);
      decodeMs = ema(decodeMs, now() - td, 0.7);
      playEnd = Math.max(playEnd, now() - t0) + ((end - decoded) * hop * 1000) / cfg.sample_rate;
      decoded = end;
      if (held) onAudio(held, false);
      else log(`primeiro pedaço em ${Math.round(now() - t0)} ms`);
      held = pcm;
    };
    log(`frase: ${length} tokens`);
    try {
      let out = await n.start(input, length);
      log(`prefill em ${Math.round(now() - t0)} ms, stop ${out.stop.toFixed(2)}`);
      for (let f = 0; f < MAX_FRAMES; f++) {
        if (frames.length && sigmoid(out.stop) > cfg.stop_threshold) break;
        const ts = now();
        const frame = sampleFrame(out.logits, vocab, cfg.temperature, rand);
        frames.push(frame);
        let spent = 0;
        const timing = { now: now() - t0, playEnd, frameMs: frameMs ?? 50, decodeMs: decodeMs ?? 30, audioMs: (hop * 1000) / cfg.sample_rate };
        if (shouldDecode(frames.length - decoded, decoded, timing, policy)) {
          const td = now();
          await decode(frames.length);
          spent = now() - td;
        }
        out = await n.next(frame);
        frameMs = ema(frameMs, now() - ts - spent);
      }
      if (decoded < frames.length) await decode(frames.length);
      onAudio(held!, true);
      log(`${frames.length} quadros em ${Math.round(now() - t0)} ms (${Math.round(frameMs ?? 0)} ms/quadro, codec ${Math.round(decodeMs ?? 0)} ms)`);
    } finally {
      n.end();
    }
  }

  return withWhole({
    async parts(text, lang, id) {
      const ws = words(text, lang);
      if (!ws.length) return [];
      const pt = lang.toLowerCase().startsWith('pt');
      // O tempo de cada palavra conta as letras faladas: em pt, as do texto normalizado ("21h30" é longo).
      const timed = ws.map((w, i) => ({
        ...w,
        letters: pt ? normalizePtBR(text.slice(w.start, ws[i + 1]?.start ?? text.length)).length : undefined,
      }));
      const [a, v, n] = await Promise.all([assets(), voice(id), net()]);
      const ids = textIds(a.tok.encode(pt ? normalizePtBR(text) : text, { add_special_tokens: false }).ids, a.cfg);
      const input = new Float32Array(v.length + ids.length * a.cfg.hidden_size);
      input.set(v);
      input.set(await embedText(a.table, ids, a.cfg.hidden_size), v.length);
      const placed = estimateWords(timed, secondsPerLetter);
      const letters = lettersOf(timed);
      const sr = a.cfg.sample_rate;

      const parts: Promise<SynthChunk>[] = [];
      let settle!: { resolve(c: SynthChunk): void; reject(e: unknown): void };
      const open = () => {
        const p = new Promise<SynthChunk>((resolve, reject) => (settle = { resolve, reject }));
        p.catch(() => {}); // quem espera o trecho recebe a falha; uma antecipada que ninguém espera não vira rejeição solta
        parts.push(p);
      };
      open();
      let from = 0;
      const job = queue.then(() => generate(n, a.cfg, input, a.cfg.voice_tokens + ids.length, (pcm, last) => {
        const to = from + pcm.length / sr;
        const current = settle;
        if (!last) open(); // o próximo entra na lista antes deste ser entregue
        current.resolve({ audio: pcm, sampleRate: sr, events: chunkWords(placed, from, to, last) });
        if (last) secondsPerLetter = ema(secondsPerLetter, to / letters, 0.5);
        from = to;
      }));
      queue = job.catch(() => {});
      job.catch((e: unknown) => settle.reject(e));
      return parts;
    },
    async prepare() {
      await net();
    },
  });
}
