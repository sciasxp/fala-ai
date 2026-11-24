import { existsSync, readFileSync } from 'node:fs';
import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import { beforeAll, describe, expect, it } from 'vitest';
import { createEspeakTie } from '../../lib/neural/espeak';
import { phonemize, type EspeakTie } from '../../lib/neural/kitten';
import { prepare } from '../../lib/neural/kokoro';
import { normalizePtBR } from '../../lib/neural/normalize';
import { VOCAB } from '../../lib/neural/vocab';

describe('normalizePtBR', () => {
  it.each([
    ['o SUS atende', 'o sus atende'],
    ['a UPA fechou', 'a upa fechou'],
    ['o ENEM começa', 'o Enêm começa'],
    ['a CEF abriu', 'a C.E.F. abriu'],
    ['(SUS)', '(sus)'],
  ])('sigla: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each(['SUSPENSO', 'Sus', 'a SELIC', 'CEFET', 'ÊSUS'])('não mexe em "%s"', (text) => {
    expect(normalizePtBR(text)).toBe(text);
  });

  it.each([
    ['do INSS.', 'do i ene ésse ésse.'],
    ['o IBGE', 'o i bê gê é'],
    ['o TSE', 'o tê ésse é'],
    ['a OAB', 'a ó á bê'],
    ['o CEO', 'o cê é ó'],
    ['o IPTU e o IPVA', 'o i pê tê u e o i pê vê á'],
    ['o BNDES', 'o bê ene dê é ésse'],
    ['a ONG', 'a ó ene gê'],
    ['de TI', 'de tê i'],
    ['a URL', 'a u érre éle'],
    ['a AIDS', 'a áidis'],
  ])('sigla soletrada: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each([
    'o PIB', 'o MEC', 'a USP', 'o SESC', 'os BRICS', 'o PSOL', 'a UNICAMP', 'a ANVISA', 'o SEBRAE', 'a FAPESP',
    'século XXI', 'Pedro IV', 'PNEU', 'TCHAU', 'SHOW', 'EU', 'BRASIL', 'o HTML5', 'iOS',
  ])('sigla lida como palavra: "%s"', (text) => expect(normalizePtBR(text)).toBe(text));

  it.each([
    ['no iPhone.', 'no aifone.'],
    ['o login no app', 'o lóguin no ép'],
    ['o Backend e o frontend', 'o bequende e o frontende'],
    ['Wi-Fi e e-mail', 'uaifai e imêiu'],
    ['baixe o app', 'baixe o ép'],
    // Plural de palavra da tabela sem entrada própria: o "s" vai junto.
    ['o uso do NFC em iPhones', 'o uso do ene éfe cê em aifones'],
    ['iPads e smartphones', 'aipéds e ismartifones'],
    ['dois logins', 'dois lóguins'],
  ])('estrangeirismo: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each(['loginho', 'sitema', 'pós-site', 'chatice'])('não mexe em "%s"', (text) => {
    expect(normalizePtBR(text)).toBe(text);
  });

  it.each([
    ['x ✕ y', 'x  y'],
    ['ok ✓', 'ok '],
    ['★★★★☆ (4,0)', ' (4,0)'],
    ['© 2025', ' 2025'],
  ])('símbolo lido pelo código: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each([
    ['o Sr. Silva', 'o senhor Silva'],
    ['a Sra. Ana', 'a senhora Ana'],
    ['na pág. 10', 'na página 10'],
    ['o Art. 5º', 'o artigo 5º'],
    ['a Av. Paulista', 'a avenida Paulista'],
    ['obs. final', 'observação final'],
  ])('abreviação: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each(['o artista', 'Avenida', 'a arte.', 'Sr'])('não mexe em "%s"', (text) => {
    expect(normalizePtBR(text)).toBe(text);
  });

  it.each([
    ['pelo Gov.br ainda', 'pelo Gov ponto br ainda'],
    ['exemplo.com.br.', 'exemplo ponto com ponto br.'],
  ])('domínio: "%s" → "%s"', (from, to) => expect(normalizePtBR(from)).toBe(to));

  it.each(['fim.Br', 'o br', '3.14', 'ex.: com'])('não mexe em "%s"', (text) => {
    expect(normalizePtBR(text)).toBe(text);
  });

  it.each(['👍 legal', '❤️ amor', '😀', '→ próximo', '° C'])('emoji e símbolo com nome ficam: "%s"', (text) => {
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

// O espeak do Kitten, da revisão do treino, fica fora do git (bench/kitten_g2p_ref.py); sem ele, o bloco é pulado.
const KITTEN = 'bench/models/kitten-mini/espeak';
describe.skipIf(!existsSync(`${KITTEN}/data.data`))('normalizePtBR no espeak do Kitten', () => {
  let espeak: EspeakTie;
  beforeAll(async () => {
    const { files } = JSON.parse(readFileSync(`${KITTEN}/manifest.json`, 'utf8'));
    const data = new Uint8Array(readFileSync(`${KITTEN}/data.data`));
    espeak = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data }, 'pt-br');
  });

  it('o texto da banca com erros (pt2): siglas soletradas, estrangeirismos e o "ponto" do Gov.br', () => {
    const text = 'O app foi atualizado pela equipe de TI do INSS, mas o login pelo Gov.br ainda falha no iPhone.';
    expect(phonemize(normalizePtBR(text), espeak)).toEqual([
      'u ˈɛp foɪ ˌatuˌalizˈadʊ pˈelæ ˌekˈipy ʤy tˈe ˈi dʊ ˈi ˈenj ˈɛsj ˈɛsy, maz ʊ lˈɔɡin pˈelʊ ɡˈov pˈoŋtʊ bˌeˈɛxe ' +
        'ˌaˈiŋdæ fˈaljæ nʊ ˌIfˈony.',
    ]);
    expect(phonemize(normalizePtBR('O problema está no backend.'), espeak)).toEqual(['ʊ prˌoblˈemæ estˌa nʊ bˌekˈAŋʤy.']);
  });

  it('abreviações por extenso', () => {
    expect(phonemize(normalizePtBR('O Sr. Silva mora na Av. Paulista.'), espeak)).toEqual([
      'ʊ seɲˈor sˈiʊvæ mˈɔɾæ na ˌavenˈidæ pˌWlˈistæ.',
    ]);
  });
});
