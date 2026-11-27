// Modelo de voz natural Kitten 2 mini, em pt-BR e en-US. O idioma é o da voz, e não o pedido: é ele que escolhe o
// espeak, o normalizador e o .npz das vozes. O espeak é uma instância própria por idioma, com tie.
import { KITTEN_PREFIX, KITTEN_VOICES_EN_PATH, KITTEN_VOICES_PATH, NEURAL_PREFIX, NEURAL_VOICES } from '../../../lib/neural/catalog';
import { finish, prepare, SAMPLE_RATE, styleFor, withGap, type EspeakTie } from '../../../lib/neural/kitten';
import { americanEspeak } from '../../../lib/neural/kitten-en';
import { normalizePtBR } from '../../../lib/neural/normalize';
import { normalizeEnUS } from '../../../lib/neural/normalize-en';
import { readNpz } from '../../../lib/neural/npz';
import { retrying, withWhole, type ModelPorts, type NaturalModel } from './model';

type Lang = 'pt' | 'en';
const langOf = (lang: string): Lang => (lang.startsWith('en') ? 'en' : 'pt');
/** O idioma de uma voz do catálogo; a que não está nele conta como pt. */
const voiceLang = (id: string) => langOf(NEURAL_VOICES.find((v) => v.voiceName === NEURAL_PREFIX + id)?.lang ?? 'pt');

export function createKitten(ports: ModelPorts<EspeakTie>): NaturalModel {
  function language(voices: string, espeakVoice: string, normalize: (t: string) => string, adapt = (tie: EspeakTie) => tie) {
    return {
      pack: retrying(async () => readNpz(await ports.file(voices))),
      espeak: retrying(async () => adapt(await ports.espeak(espeakVoice))),
      normalize,
    };
  }
  const languages: Record<Lang, ReturnType<typeof language>> = {
    pt: language(KITTEN_VOICES_PATH, 'pt-br', normalizePtBR),
    en: language(KITTEN_VOICES_EN_PATH, 'en-us', normalizeEnUS, americanEspeak),
  };
  /** `kt_beatriz` é a entrada `beatriz` do .npz do idioma dela. */
  async function voice(id: string): Promise<Float32Array> {
    const row = (await languages[voiceLang(id)].pack())[id.slice(KITTEN_PREFIX.length)];
    if (!row) throw new Error(`voz ${id} fora do .npz`);
    return row;
  }

  return withWhole({
    async parts(text, lang, id, speed) {
      const { espeak, normalize } = languages[voiceLang(id)];
      const [v, session, tie] = await Promise.all([voice(id), ports.session(), espeak()]);
      const chunks = prepare(text, lang, tie, normalize, session.split);
      return chunks.map(async (chunk, i) => {
        const { tokens } = chunk;
        const { audio, durations } = await session.run(BigInt64Array.from(tokens, BigInt), styleFor(v, tokens.length), speed);
        const part = finish(chunk, audio, durations, i === 0);
        return { audio: i < chunks.length - 1 ? withGap(part.audio) : part.audio, sampleRate: SAMPLE_RATE, events: part.events };
      });
    },
    async prepare(lang) {
      await Promise.all([ports.session(), languages[langOf(lang)].espeak()]);
    },
  });
}
