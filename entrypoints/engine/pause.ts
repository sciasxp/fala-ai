// A pausa entre duas frases da voz natural. O leitor manda uma frase por vez, e o silêncio que o modelo gera nas pontas
// de cada uma somava ~0,7 s (Kitten) e ~0,6 s (Kokoro) por emenda; nas bancas 13 e 14, a pausa curta empatou com a
// síntese do parágrafo inteiro. O fim de parágrafo e o título continuam com a pausa de antes.
import type { ModelId } from '../../lib/neural/catalog';
import type { SynthChunk } from './models/model';

/** Pausa por emenda, em s, a 1×. Sem entrada (gepard, em fluxo), o áudio fica como saiu. */
export const PAUSES: Partial<Record<ModelId, { sentence: number; paragraph: number }>> = {
  kitten: { sentence: 0.15, paragraph: 0.7 },
  kokoro: { sentence: 0.3, paragraph: 0.58 },
};
/** A folga que a reprodução já põe entre duas frases (`LEAD_S` em playback.ts). */
const PLAYBACK_GAP = 0.05;
/** Silêncio: abaixo desta fração do pico do trecho (cerca de -44 dB). */
const QUIET = 0.006;

/**
 * O trecho com o silêncio da ponta encurtado: o do começo no primeiro trecho da frase, o do fim no último, que também
 * leva em `pad` o que a reprodução acrescenta se a frase fechar um parágrafo. Nunca alonga o áudio.
 * Tudo a 1×: a reprodução encolhe a pausa junto com a fala.
 */
export function trimPause(
  chunk: SynthChunk,
  pause: { sentence: number; paragraph: number },
  first: boolean,
  last: boolean,
): SynthChunk {
  const { audio, sampleRate } = chunk;
  const pad = last ? { pad: pause.paragraph - pause.sentence } : {};
  const floor = audio.reduce((peak, x) => Math.max(peak, Math.abs(x)), 0) * QUIET;
  const loud = (x: number) => Math.abs(x) > floor;
  const start = audio.findIndex(loud);
  if (start < 0) return { ...chunk, ...pad }; // sem som, não há ponta a achar
  const keep = Math.round((Math.max(0, pause.sentence - PLAYBACK_GAP) / 2) * sampleRate);
  const from = first ? Math.max(0, start - keep) : 0;
  const to = last ? Math.min(audio.length, audio.findLastIndex(loud) + 1 + keep) : audio.length;
  return {
    ...chunk,
    ...pad,
    audio: audio.slice(from, to),
    events: chunk.events.map((e) => ({ ...e, at: Math.max(0, e.at - from / sampleRate) })),
  };
}
