import { readFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import { beforeAll, describe, expect, it } from 'vitest';
import { inputIds, prepare, styleFor, toTokens, wordEvents, type Chunk } from '../../lib/neural/kokoro';
import { VOCAB } from '../../lib/neural/vocab';

const ESPEAK: Record<string, string> = { 'pt-BR': 'pt-br', es: 'es', 'en-US': 'en-us' };
const symbol = Object.fromEntries(Object.entries(VOCAB).map(([k, v]) => [v, k]));

beforeAll(() => initialize());

async function chunksOf(text: string, lang: string): Promise<Chunk[]> {
  await setVoice(ESPEAK[lang]!);
  return prepare(text, lang, getPhonemes);
}

/** "palavra=fonemas dela", com os tokens da frase inteira divididos pelo primeiro token de cada palavra. */
async function segments(text: string, lang: string): Promise<string[]> {
  const [c, ...rest] = await chunksOf(text, lang);
  expect(rest).toEqual([]);
  return c!.words.map((w, i) => {
    const toks = c!.tokens.slice(w.token, c!.words[i + 1]?.token ?? c!.tokens.length);
    const ph = toks.map((t) => symbol[t]).join('').normalize('NFC').trimEnd();
    return `${text.slice(w.charIndex, w.charIndex + w.length)}=${ph}`;
  });
}

describe('toTokens', () => {
  it('separa os diacríticos (NFD) e descarta o que não está no vocabulário', () => {
    expect(toTokens('õ')).toEqual([VOCAB.o, VOCAB['̃']]);
    expect(toTokens('x1')).toEqual([VOCAB.x]);
  });
});

describe('inputIds', () => {
  it('põe os tokens entre dois pads', () => {
    expect([...inputIds([5, 7])]).toEqual([0n, 5n, 7n, 0n]);
  });
});

describe('styleFor', () => {
  const voice = Float32Array.from({ length: 510 * 256 }, (_, i) => Math.floor(i / 256));
  it.each([
    [1, 0],
    [10, 9],
    [510, 509],
    [600, 509],
    [0, 0],
  ])('%i tokens → linha %i', (n, row) => {
    const s = styleFor(voice, n);
    expect(s.length).toBe(256);
    expect(s.every((x) => x === row)).toBe(true);
  });
});

describe('prepare', () => {
  it('sintetiza a frase fonemizada inteira, não a soma das palavras soltas', async () => {
    const text = 'Em 15 de março de 2026, o Banco Central reduziu a taxa Selic para 10,75% ao ano.';
    const [c] = await chunksOf(text, 'pt-BR');
    const whole = getPhonemes(text).map((x) => x.phonemes + x.terminator).join(' ');
    expect(c!.tokens).toEqual(toTokens(whole));
  });

  it('números viram várias palavras faladas e ficam com a palavra escrita', async () => {
    expect(await segments('Em 15 de março de 2026, o Banco Central reduziu a taxa Selic para 10,75% ao ano.', 'pt-BR')).toEqual([
      'Em=eɪŋ', '15=kˈĩnzɪ', 'de=dʒɪ', 'março=mˈaɾsʊ', 'de=dʒɪ', '2026=dˈoɪz mˈiw i vˈĩntʃɪʲ isˈeɪs,', 'o=ʊ',
      'Banco=bˈɐ̃ŋkʊ', 'Central=sẽntɾˈaʊ', 'reduziu=xˌeduzˈiw', 'a=a', 'taxa=tˈaʃɐ', 'Selic=selˈik', 'para=pˌaɾɐ',
      '10,75=dˈɛz vˈiɾɡulˌɐ setˈẽntɐ isˈĩŋkʊ pˌoɾsˈẽntw', 'ao=aʊ', 'ano=ˈɐ̃nʊ.',
    ]);
  });

  it('palavra composta: o espeak junta, o alinhamento separa', async () => {
    expect(await segments('Segundo o suporte, o problema está no backend e deve ser resolvido até sexta-feira.', 'pt-BR')).toEqual([
      'Segundo=sˌeɡˈũndw', 'o=ʊ', 'suporte=sˌupˈɔɾtʃɪ,', 'o=ʊ', 'problema=pɾˌoblˈemɐ', 'está=estˌa', 'no=nʊ',
      'backend=bˌɛkˈendʒ', 'e=i', 'deve=dˈɛvɪ', 'ser=sˈeɾ', 'resolvido=xˌezowvˈidw', 'até=atˌɛ', 'sexta=sˈestɐ',
      'feira=fˈeɪɾɐ.',
    ]);
  });

  it('o espaço entre palavras não é o começo da seguinte', async () => {
    expect(await segments('Lá fora, a chuva caía devagar sobre os telhados de Ouro Preto.', 'pt-BR')).toEqual([
      'Lá=lˈa', 'fora=fˈɔɾɐ,', 'a=a', 'chuva=ʃˈuvɐ', 'caía=kˌaˈiʲɐ', 'devagar=dˌevaɡˈaɾ', 'sobre=sˈobɾiʲ', 'os=ʊs',
      'telhados=tˌeʎˈadʊz', 'de=dʒj', 'Ouro=ˈoʊɾʊ', 'Preto=pɾˈetʊ.',
    ]);
  });

  it('palavras que o espeak funde ("out of" → ˌaʊɾəv) são separadas', async () => {
    expect(await segments('Neil Armstrong stepped out of the lunar module six hours later.', 'en-US')).toEqual([
      'Neil=nˈiːl', 'Armstrong=ˈɑːɹmstɹɔŋ', 'stepped=stˈɛpt', 'out=ˌaʊɾ', 'of=əv', 'the=ðə', 'lunar=lˈuːnɚ',
      'module=mˈɑːdʒuːl', 'six=sˈɪks', 'hours=ˈaʊɚz', 'later=lˈeɪɾɚ.',
    ]);
  });

  it('em todas as frases da banca, cada palavra tem o seu primeiro token, em ordem', async () => {
    const texts: { lang: string; text: string }[] = JSON.parse(readFileSync('bench/texts.json', 'utf8'));
    for (const t of texts) {
      for (const s of new Intl.Segmenter(t.lang, { granularity: 'sentence' }).segment(t.text)) {
        const text = s.segment.trim();
        const chunks = await chunksOf(text, t.lang);
        expect(chunks).toHaveLength(1);
        const { words, tokens } = chunks[0]!;
        const expected = [...new Intl.Segmenter(t.lang, { granularity: 'word' }).segment(text)].filter((w) => w.isWordLike);
        expect(words.map((w) => text.slice(w.charIndex, w.charIndex + w.length))).toEqual(expected.map((w) => w.segment));
        words.slice(1).forEach((w, i) => expect(w.token, `${t.lang}: ${text}`).toBeGreaterThan(words[i]!.token));
        expect(words.at(-1)!.token).toBeLessThan(tokens.length);
      }
    }
  });

  it('frase longa vira vários trechos, cortados depois de vírgula, sem perder palavra', async () => {
    const text = `${Array.from({ length: 40 }, (_, i) => `o rio número ${i + 1} corre devagar,`).join(' ')} e acaba.`;
    const chunks = await chunksOf(text, 'pt-BR');
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(c.tokens.length).toBeLessThanOrEqual(510);
    const all = chunks.flatMap((c) => c.words);
    const expected = [...new Intl.Segmenter('pt-BR', { granularity: 'word' }).segment(text)].filter((w) => w.isWordLike);
    expect(all.map((w) => w.charIndex)).toEqual(expected.map((w) => w.index));
    chunks.slice(0, -1).forEach((c, k) => {
      const last = c.words.at(-1)!;
      expect(text.slice(last.charIndex + last.length, chunks[k + 1]!.words[0]!.charIndex)).toContain(',');
    });
  });

  it('sem palavras, sem trechos', async () => {
    expect(await chunksOf(' — … ', 'pt-BR')).toEqual([]);
  });
});

describe('prepare com corte nas pausas (pool sem threads)', () => {
  async function cut(text: string, lang: string) {
    await setVoice(ESPEAK[lang]!);
    return prepare(text, lang, getPhonemes, true);
  }
  const said = (text: string, c: Chunk) => c.words.map((w) => text.slice(w.charIndex, w.charIndex + w.length));

  it('um trecho por pausa interna, cada um com as suas palavras e começando na primeira', async () => {
    const text = 'À noite, o pai saiu; depois: voltou com o cachorro.';
    const chunks = await cut(text, 'pt-BR');
    expect(chunks.map((c) => said(text, c))).toEqual([['À', 'noite'], ['o', 'pai', 'saiu'], ['depois'], ['voltou', 'com', 'o', 'cachorro']]);
    for (const c of chunks) expect(c.words[0]!.token).toBe(0);
    for (const c of chunks) c.words.slice(1).forEach((w, i) => expect(w.token).toBeGreaterThan(c.words[i]!.token));
  });

  it('em inglês também', async () => {
    const text = 'When she came home, the dog was asleep.';
    expect((await cut(text, 'en-US')).map((c) => said(text, c))).toEqual([['When', 'she', 'came', 'home'], ['the', 'dog', 'was', 'asleep']]);
  });

  it('frase sem pausa interna ou com vírgula entre algarismos: igual a sem corte', async () => {
    for (const text of ['O pai saiu com o cachorro.', 'Paguei R$ 49,90 ontem.']) {
      expect(await cut(text, 'pt-BR')).toEqual(await chunksOf(text, 'pt-BR'));
    }
  });
});

describe('wordEvents', () => {
  const chunk: Chunk = {
    tokens: [1, 2, 3],
    words: [
      { charIndex: 0, length: 2, token: 0 },
      { charIndex: 3, length: 4, token: 2 },
    ],
  };

  it('soma as durações arredondadas (mín. 1 quadro de 600 amostras) até a palavra, 3 quadros antes', () => {
    // Quadros: pad 10, tokens 2, 1 (0,2 → 1), 4, pad 1. Palavra 0: 10 − 3 = 7 quadros; palavra 1: 13 − 3 = 10.
    expect(wordEvents(chunk, [10.4, 1.6, 0.2, 3.5, 1])).toEqual([
      { at: 0.175, event: { type: 'word', charIndex: 0, length: 2 } },
      { at: 0.25, event: { type: 'word', charIndex: 3, length: 4 } },
    ]);
  });

  it('não começa antes do zero', () => {
    expect(wordEvents(chunk, [1, 1, 1, 1, 1])[0]!.at).toBe(0);
  });

  it('rejeita durações que não batem com os tokens', () => {
    expect(() => wordEvents(chunk, [1, 1, 1])).toThrow(/3 durações para 3 tokens/);
  });
});
