// Modelo de voz natural pela interface que o motor usa, com sessão e espeak falsos: a cola de cada modelo (pads,
// linha do estilo, uma duração por token, cortes, silêncio entre trechos, normalizador e voz do espeak) sem o ONNX. Os
// testes com o modelo de verdade ficam em kitten-synth e neural-model.
import { describe, expect, it } from 'vitest';
import { createKitten } from '../../entrypoints/engine/models/kitten';
import { createKokoro } from '../../entrypoints/engine/models/kokoro';
import type { Session } from '../../entrypoints/engine/models/model';
import { KITTEN_VOICES_EN_PATH, KITTEN_VOICES_PATH, voicePath } from '../../lib/neural/catalog';
import type { Clause } from '../../lib/neural/kokoro';
import { npz } from './npz';

const SR = 24000;
/** Estilo com o número da linha em cada valor: o teste lê qual linha o modelo pediu. */
const rows = (n: number, plus = 0) => Array.from({ length: n * 256 }, (_, i) => Math.floor(i / 256) + plus);
/** Fonemas falsos: as letras do texto, sem acento. */
const letters = (text: string) => text.normalize('NFD').toLowerCase().replace(/[^a-z ]/g, '').replace(/ +/g, ' ').trim();

/** Sessão falsa: `frames` quadros por token e 600 amostras por quadro; guarda o que cada chamada recebeu. */
function fakeSession(frames = 2) {
  const calls: { ids: BigInt64Array; style: Float32Array; speed: number }[] = [];
  const session: Session = {
    async run(ids, style, speed) {
      calls.push({ ids: ids.slice(), style: style.slice(), speed });
      return { audio: new Float32Array(ids.length * frames * 600).fill(0.5), durations: new Float32Array(ids.length).fill(frames) };
    },
  };
  return { session, calls };
}

function kokoro(file: (path: string) => Promise<Uint8Array> = async () => new Uint8Array(Float32Array.from(rows(510)).buffer), split = false) {
  const { session, calls } = fakeSession();
  const espeakVoices: string[] = [];
  const phonemized: string[] = [];
  const model = createKokoro({
    session: async () => ({ ...session, split }),
    file,
    espeak: async (voice) => {
      espeakVoices.push(voice);
      return (text: string): Clause[] => {
        phonemized.push(text);
        return [{ phonemes: letters(text), terminator: '' }];
      };
    },
  });
  return { model, calls, espeakVoices, phonemized };
}

function kitten(file: (path: string) => Promise<Uint8Array> = async () => npz({ beatriz: rows(60), camila: rows(60, 1000) }), split = false) {
  const { session, calls } = fakeSession();
  const espeakVoices: string[] = [];
  const phonemized: string[] = [];
  const model = createKitten({
    session: async () => ({ ...session, split }),
    file,
    espeak: async (voice) => {
      espeakVoices.push(voice);
      return (text: string) => {
        phonemized.push(text);
        return letters(text);
      };
    },
  });
  return { model, calls, espeakVoices, phonemized };
}

const LONG = Array.from({ length: 12 }, () => 'Ela leu o livro devagar na varanda de casa, sem pressa nenhuma').join(', ') + '.';
const wordCount = (text: string) => text.match(/\p{L}+/gu)!.length;

describe('Kokoro', () => {
  it('pads nas pontas, estilo da linha do número de tokens e um evento por palavra, em ordem', async () => {
    const paths: string[] = [];
    const { model, calls } = kokoro(async (path) => {
      paths.push(path);
      return new Uint8Array(Float32Array.from(rows(510)).buffer);
    });
    const [chunk, ...rest] = await model.synth('Ela leu o livro.', 'pt-BR', 'pf_dora', 1);
    expect(rest).toEqual([]);
    expect(paths).toEqual([voicePath('pf_dora')]);
    const { ids, style } = calls[0]!;
    expect([ids[0], ids.at(-1)]).toEqual([0n, 0n]);
    expect(style[0]).toBe(ids.length - 3); // linha n - 1, com n tokens sem os pads
    expect(chunk!.sampleRate).toBe(SR);
    const at = chunk!.events.map((e) => e.at);
    expect(chunk!.events.map((e) => e.event.charIndex)).toEqual([0, 4, 8, 10]);
    at.slice(1).forEach((x, k) => expect(x).toBeGreaterThan(at[k]!));
    expect(at.at(-1)!).toBeLessThan(chunk!.audio.length / SR);
  });

  it('espeak e normalizador de cada idioma; espanhol vai sem normalizador', async () => {
    const cases = [['pt-BR', 'pt-br', 'Custou R$ 5.', true], ['en-US', 'en-us', 'It cost $5.', true], ['es-ES', 'es', 'Costó $5.', false]] as const;
    for (const [lang, voice, text, normalized] of cases) {
      const { model, espeakVoices, phonemized } = kokoro();
      await model.synth(text, lang, 'pf_dora', 1);
      expect(espeakVoices).toEqual([voice]);
      expect(phonemized[0]!.includes('$')).toBe(!normalized);
    }
  });

  it('velocidade vai para a sessão', async () => {
    const { model, calls } = kokoro();
    await model.synth('Ela leu.', 'pt-BR', 'pf_dora', 1.5);
    expect(calls[0]!.speed).toBe(1.5);
  });

  it('voz que falha ao carregar não fica guardada', async () => {
    let fail = true;
    const { model } = kokoro(async () => {
      if (fail) {
        fail = false;
        throw new Error('rede');
      }
      return new Uint8Array(Float32Array.from(rows(510)).buffer);
    });
    await expect(model.synth('Ela leu.', 'pt-BR', 'pf_dora', 1)).rejects.toThrow('rede');
    await expect(model.synth('Ela leu.', 'pt-BR', 'pf_dora', 1)).resolves.toHaveLength(1);
  });

  it('preparar abre a sessão e o espeak do idioma', async () => {
    const { model, espeakVoices } = kokoro();
    await model.prepare('en-US');
    expect(espeakVoices).toEqual(['en-us']);
  });

  it('com corte: uma sessão por pedaço da frase, em ordem, com todas as palavras; sem corte, uma só', async () => {
    const text = 'À noite, o pai saiu; depois voltou.';
    const withCut = kokoro(undefined, true);
    const chunks = await withCut.model.synth(text, 'pt-BR', 'pf_dora', 1);
    expect(withCut.calls).toHaveLength(3);
    expect(chunks.map((c) => c.events.map((e) => text.slice(e.event.charIndex!, e.event.charIndex! + e.event.length!)))).toEqual([
      ['À', 'noite'],
      ['o', 'pai', 'saiu'],
      ['depois', 'voltou'],
    ]);
    const without = kokoro();
    await without.model.synth(text, 'pt-BR', 'pf_dora', 1);
    expect(without.calls).toHaveLength(1);
  });
});

describe('Kitten', () => {
  it('tokens com os pads, estilo da linha com eles, a voz certa do .npz e um evento por palavra', async () => {
    const paths: string[] = [];
    const { model, calls } = kitten(async (path) => {
      paths.push(path);
      return npz({ beatriz: rows(60), camila: rows(60, 1000) });
    });
    const [chunk, ...rest] = await model.synth('Ela leu o livro.', 'pt-BR', 'kt_beatriz', 1);
    expect(rest).toEqual([]);
    expect(paths).toEqual([KITTEN_VOICES_PATH]);
    const { ids, style } = calls[0]!;
    expect(style[0]).toBe(Math.min(ids.length, 60) - 1); // linha n - 1, com os pads e o "…" contando
    expect(chunk!.sampleRate).toBe(SR);
    expect(chunk!.events.map((e) => e.event.charIndex)).toEqual([0, 4, 8, 10]);
    // Trecho único: fica a pausa do começo, sai a do fim menos um quadro, sem silêncio depois.
    expect(chunk!.audio.length).toBe(ids.length * 2 * 600 - 600);
  });

  it('frase longa: trechos em ordem, silêncio depois de cada um menos o último, pausa do começo cortada nos seguintes', async () => {
    const { model, calls } = kitten();
    const chunks = await model.synth(LONG, 'pt-BR', 'kt_camila', 1);
    expect(chunks.length).toBeGreaterThan(1);
    expect(calls[0]!.style[0]).toBeGreaterThanOrEqual(1000); // camila
    chunks.forEach((c, i) => {
      const wave = calls[i]!.ids.length * 2 * 600;
      const cut = i === 0 ? 600 : 1200; // o fim menos um quadro; nos seguintes, também o começo
      const gap = i < chunks.length - 1 ? 0.15 * SR : 0;
      expect(c.audio.length).toBe(wave - cut + gap);
      for (const e of c.events) expect(e.at).toBeGreaterThanOrEqual(0);
      for (const e of c.events) expect(e.at).toBeLessThan(c.audio.length / SR);
    });
    expect(chunks.flatMap((c) => c.events)).toHaveLength(wordCount(LONG));
  });

  it('com corte: uma sessão por pedaço da frase, em ordem, com o silêncio entre eles e todas as palavras', async () => {
    const text = 'À noite, o pai saiu; depois voltou.';
    const { model, calls } = kitten(undefined, true);
    const chunks = await model.synth(text, 'pt-BR', 'kt_beatriz', 1);
    expect(calls).toHaveLength(3);
    expect(chunks).toHaveLength(3);
    expect(chunks.map((c) => c.events.map((e) => text.slice(e.event.charIndex!, e.event.charIndex! + e.event.length!)))).toEqual([
      ['À', 'noite'],
      ['o', 'pai', 'saiu'],
      ['depois', 'voltou'],
    ]);
    chunks.forEach((c, i) => expect(c.audio.length).toBe(calls[i]!.ids.length * 2 * 600 - (i === 0 ? 600 : 1200) + (i < 2 ? 0.15 * SR : 0)));
  });

  it('sem corte: a mesma frase vai inteira numa sessão', async () => {
    const { model, calls } = kitten();
    await model.synth('À noite, o pai saiu; depois voltou.', 'pt-BR', 'kt_beatriz', 1);
    expect(calls).toHaveLength(1);
  });

  it('voz em inglês: o .npz, o espeak e o normalizador são os do inglês, com os símbolos do misaki', async () => {
    const paths: string[] = [];
    const { model, espeakVoices, phonemized } = kitten(async (path) => {
      paths.push(path);
      return npz({ grace: rows(60) });
    });
    await model.synth('It cost $5.', 'pt-BR', 'kt_grace', 1);
    expect(paths).toEqual([KITTEN_VOICES_EN_PATH]);
    expect(espeakVoices).toEqual(['en-us']);
    expect(phonemized[0]).not.toContain('$');
  });

  it('voz em português: qualquer idioma passa pelo espeak pt-br e pelo normalizador pt', async () => {
    const { model, espeakVoices, phonemized } = kitten();
    await model.synth('Custou R$ 5.', 'en-US', 'kt_beatriz', 1);
    expect(espeakVoices).toEqual(['pt-br']);
    expect(phonemized[0]).not.toContain('$');
  });

  it('voz fora do .npz falha', async () => {
    await expect(kitten().model.synth('Ela leu.', 'pt-BR', 'kt_zeca', 1)).rejects.toThrow('fora do .npz');
  });

  it('.npz que falha ao baixar não fica guardado; o espeak abre uma vez só', async () => {
    let fail = true;
    const { model, espeakVoices } = kitten(async () => {
      if (fail) {
        fail = false;
        throw new Error('rede');
      }
      return npz({ beatriz: rows(60) });
    });
    await expect(model.synth('Ela leu.', 'pt-BR', 'kt_beatriz', 1)).rejects.toThrow('rede');
    await expect(model.synth('Ela leu.', 'pt-BR', 'kt_beatriz', 1)).resolves.toHaveLength(1);
    await model.prepare('pt-BR');
    expect(espeakVoices).toEqual(['pt-br']);
  });
});
