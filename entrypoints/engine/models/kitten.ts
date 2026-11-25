// Modelo de voz natural Kitten 2 mini: só pt-BR. Qualquer idioma pedido sai pelo espeak pt-br e pelo normalizador pt (o
// catálogo só tem vozes do Kitten em pt-BR). As vozes vêm todas num .npz; o espeak é uma instância própria, com tie.
import { KITTEN_PREFIX, KITTEN_VOICES_PATH } from '../../../lib/neural/catalog';
import { finish, prepare, SAMPLE_RATE, styleFor, withGap, type EspeakTie } from '../../../lib/neural/kitten';
import { normalizePtBR } from '../../../lib/neural/normalize';
import { readNpz } from '../../../lib/neural/npz';
import { retrying, withWhole, type ModelPorts, type NaturalModel } from './model';

/** `cut`: cortar cada frase nas pausas internas (`prepare`), para a sessão ter vários workers na mesma frase. */
export function createKitten(ports: ModelPorts<EspeakTie>, { cut = false } = {}): NaturalModel {
  const pack = retrying(async () => readNpz(await ports.file(KITTEN_VOICES_PATH)));
  const espeak = retrying(() => ports.espeak('pt-br'));
  /** `kt_beatriz` é a entrada `beatriz` do .npz. */
  async function voice(id: string): Promise<Float32Array> {
    const row = (await pack())[id.slice(KITTEN_PREFIX.length)];
    if (!row) throw new Error(`voz ${id} fora do .npz`);
    return row;
  }

  return withWhole({
    async parts(text, lang, id, speed) {
      const [v, session, tie] = await Promise.all([voice(id), ports.session(), espeak()]);
      const chunks = prepare(text, lang, tie, normalizePtBR, cut);
      return chunks.map(async (chunk, i) => {
        const { tokens } = chunk;
        const { audio, durations } = await session.run(BigInt64Array.from(tokens, BigInt), styleFor(v, tokens.length), speed);
        const part = finish(chunk, audio, durations, i === 0);
        return { audio: i < chunks.length - 1 ? withGap(part.audio) : part.audio, sampleRate: SAMPLE_RATE, events: part.events };
      });
    },
    async prepare() {
      await Promise.all([ports.session(), espeak()]);
    },
  });
}
