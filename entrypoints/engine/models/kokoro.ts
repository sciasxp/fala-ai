// Modelo de voz natural Kokoro (q8, com timestamps): pt, es e en pelo espeak do espeak-phonemizer, uma voz por arquivo.
import { voicePath } from '../../../lib/neural/catalog';
import { inputIds, prepare, SAMPLE_RATE, styleFor, wordEvents, type Phonemize } from '../../../lib/neural/kokoro';
import { normalizePtBR } from '../../../lib/neural/normalize';
import { normalizeEnUS } from '../../../lib/neural/normalize-en';
import { withWhole, type ModelPorts, type NaturalModel } from './model';

const ESPEAK: Record<string, string> = { pt: 'pt-br', es: 'es', en: 'en-us' };
const espeakVoice = (lang: string) => ESPEAK[lang.slice(0, 2).toLowerCase()] ?? ESPEAK.pt!;
/** Espanhol sem normalizador: o espeak lê os números e símbolos sozinho. */
const normalizerFor = (lang: string) => (lang.startsWith('pt') ? normalizePtBR : lang.startsWith('en') ? normalizeEnUS : undefined);

/** `cut`: cortar cada frase nas pausas internas (`prepare`), para a sessão ter vários workers na mesma frase. */
export function createKokoro(ports: ModelPorts<Phonemize>, { cut = false } = {}): NaturalModel {
  const voices = new Map<string, Promise<Float32Array>>();
  /** Cada voz é um .bin de 510 linhas de estilo; uma falha não fica guardada. */
  function voice(id: string): Promise<Float32Array> {
    let v = voices.get(id);
    if (!v) {
      v = ports.file(voicePath(id)).then((b) => new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4));
      voices.set(id, v);
      v.catch(() => voices.delete(id));
    }
    return v;
  }

  return withWhole({
    async parts(text, lang, id, speed) {
      const [v, session, getPhonemes] = await Promise.all([voice(id), ports.session(), ports.espeak(espeakVoice(lang))]);
      const normalize = normalizerFor(lang);
      const phonemize: Phonemize = normalize ? (t) => getPhonemes(normalize(t)) : getPhonemes;
      return prepare(text, lang, phonemize, cut).map(async (chunk) => {
        const { audio, durations } = await session.run(inputIds(chunk.tokens), styleFor(v, chunk.tokens.length), speed);
        return { audio, sampleRate: SAMPLE_RATE, events: wordEvents(chunk, durations) };
      });
    },
    async prepare(lang) {
      await Promise.all([ports.session(), ports.espeak(espeakVoice(lang))]);
    },
  });
}
