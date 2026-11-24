// Modelo de voz natural Kitten 2 mini: só pt-BR. Qualquer idioma pedido sai pelo espeak pt-br e pelo normalizador pt (o
// catálogo só tem vozes do Kitten em pt-BR). As vozes vêm todas num .npz; o espeak é uma instância própria, com tie.
import { KITTEN_PREFIX, KITTEN_VOICES_PATH } from '../../../lib/neural/catalog';
import { finishChunk, prepare, SAMPLE_RATE, styleFor, wordEvents, withGaps, type EspeakTie } from '../../../lib/neural/kitten';
import { normalizePtBR } from '../../../lib/neural/normalize';
import { readNpz } from '../../../lib/neural/npz';
import { retrying, type ModelPorts, type NaturalModel } from './model';

export function createKitten(ports: ModelPorts<EspeakTie>): NaturalModel {
  const pack = retrying(async () => readNpz(await ports.file(KITTEN_VOICES_PATH)));
  const espeak = retrying(() => ports.espeak('pt-br'));
  /** `kt_beatriz` é a entrada `beatriz` do .npz. */
  async function voice(id: string): Promise<Float32Array> {
    const row = (await pack())[id.slice(KITTEN_PREFIX.length)];
    if (!row) throw new Error(`voz ${id} fora do .npz`);
    return row;
  }

  return {
    async synth(text, lang, id, speed) {
      const [v, session, tie] = await Promise.all([voice(id), ports.session(), espeak()]);
      const parts = await Promise.all(
        prepare(text, lang, tie, normalizePtBR).map(async (chunk, i) => {
          const { tokens } = chunk;
          const { audio, durations } = await session.run(BigInt64Array.from(tokens, BigInt), styleFor(v, tokens.length), speed);
          // O mesmo `first` nos dois: o tempo das palavras conta o corte do começo que finishChunk faz.
          return { audio: finishChunk(audio, durations, i === 0), events: wordEvents(chunk, durations, audio.length, i === 0) };
        }),
      );
      const audios = withGaps(parts.map((c) => c.audio));
      return parts.map((c, i) => ({ audio: audios[i]!, sampleRate: SAMPLE_RATE, events: c.events }));
    },
    async prepare() {
      await Promise.all([ports.session(), espeak()]);
    },
  };
}
