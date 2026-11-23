import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import { beforeAll, describe, expect, it } from 'vitest';
import { prepare } from '../../lib/neural/kokoro';
import { normalizePtBR } from '../../lib/neural/normalize';
import { VOCAB } from '../../lib/neural/vocab';

describe('normalizePtBR', () => {
  it.each([
    ['o SUS atende', 'o sus atende'],
    ['a UPA fechou', 'a upa fechou'],
    ['o ENEM começa', 'o Ênem começa'],
    ['a CEF abriu', 'a C.E.F. abriu'],
    ['(SUS)', '(sus)'],
  ])('sigla: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each(['SUSPENSO', 'Sus', 'o INSS', 'a SELIC', 'CEFET', 'ÊSUS'])('não mexe em "%s"', (text) => {
    expect(normalizePtBR(text)).toBe(text);
  });

  it.each([
    ['às 21h30,', 'às 20 e uma horas e 30,'],
    ['à 0h', 'à zero hora'],
    ['à 1h', 'à uma hora'],
    ['às 2h15', 'às duas horas e 15'],
    ['às 14h05', 'às 14 horas e 5'],
    ['das 9h às 18h', 'das 9 horas às 18 horas'],
    ['UPA 24h', 'upa 24 horas'],
    ['em 48h', 'em 48 horas'],
    ['32h', '30 e duas horas'],
    ['12h', '12 horas'],
  ])('hora: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each([
    ['custa R$ 49,90 e', 'custa 49 reais e 90 centavos e'],
    ['R$49,9', '49 reais e 90 centavos'],
    ['R$ 1,00', '1 real'],
    ['R$ 1,01', '1 real e 1 centavo'],
    ['R$ 0,50', '50 centavos'],
    ['R$ 1.578,00.', '1.578 reais.'],
    ['R$ 10', '10 reais'],
    ['R$ 3 mil', '3 mil reais'],
    ['R$ 2,5 milhões', '2,5 milhões de reais'],
    ['R$ 1 bilhão', '1 bilhão de reais'],
    ['valores em R$.', 'valores em reais.'],
    ['R$ ', ''],
  ])('dinheiro: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each(['h2o', '5ha', '123h', 'HTML5h', '21:30'])('não mexe em "%s"', (text) => {
    expect(normalizePtBR(text)).toBe(text);
  });
});

describe('normalizePtBR no motor', () => {
  const symbol = Object.fromEntries(Object.entries(VOCAB).map(([k, v]) => [v, k]));
  beforeAll(async () => {
    await initialize();
    await setVoice('pt-br');
  });

  /** Palavra do texto original → fonemas dela, com a normalização no fonemizador. */
  function segments(text: string): string[] {
    const [c] = prepare(text, 'pt-BR', (t) => getPhonemes(normalizePtBR(t)));
    return c!.words.map((w, i) => {
      const toks = c!.tokens.slice(w.token, c!.words[i + 1]?.token ?? c!.tokens.length);
      return `${text.slice(w.charIndex, w.charIndex + w.length)}=${toks.map((t) => symbol[t]).join('').normalize('NFC').trimEnd()}`;
    });
  }

  it('a sigla corrigida e a hora por extenso ficam com a palavra original', () => {
    expect(segments('O SUS atende às 21h30 e a CEF abre à 1h.')).toEqual([
      'O=ʊ', 'SUS=sˈuz', 'atende=ˌatˈẽndʒj', 'às=aːs', '21h30=vˈĩntʃɪ iʲ ˌumɐ ˈɔɾɐz i tɾˈĩntɐ', 'e=iʲ', 'a=a',
      'CEF=sˌeˌɛˈɛfɪʲ', 'abre=ˈabɾiʲ', 'à=ˌaː', '1h=ˌumɐ ˈɔɾɐ.',
    ]);
  });

  it('em "R$ 49,90", o R começa junto com o número, que leva "reais e centavos"', () => {
    expect(segments('O ingresso custa R$ 49,90 e o show começa às 21h30.')).toEqual([
      'O=u', 'ingresso=ˌĩŋɡɾˈɛsʊ', 'custa=kˈustɐ', 'R=', '49,90=kwˌaɾˈẽntɐ inˈɔvɪ xeˈaɪz i nˌovˈẽntɐ sˌẽntˈavʊz', 'e=iʲ',
      'o=ʊ', 'show=ʃˈoʊ', 'começa=kˌomˈɛs', 'às=aːs', '21h30=vˈĩntʃɪ iʲ ˌumɐ ˈɔɾɐz i tɾˈĩntɐ.',
    ]);
  });
});
