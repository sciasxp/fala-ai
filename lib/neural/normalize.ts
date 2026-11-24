// Correções do texto em pt-BR antes do espeak-ng, só para erros que ele comete. Cada regra troca a palavra sem olhar
// o resto da frase, porque o motor fonemiza a frase inteira e também cada palavra sozinha (para o alinhamento), e as
// duas precisam receber a mesma correção. Uso: `prepare(text, lang, (t) => getPhonemes(normalizePtBR(t)))`.
// Vale para os dois motores (Kokoro e Kitten), cujos espeaks são de revisões diferentes: cada regra é conferida nos dois.

import { SPOKEN_BY_CODE } from './symbols';

/**
 * Siglas que o espeak lê errado. As outras ele já resolve: soletra INSS, CPF e IBGE, lê ONU, PIB, USP e SELIC como
 * palavra, e não soletra frases inteiras em caixa alta.
 */
const ACRONYMS: Record<string, string> = {
  SUS: 'sus', // antes de minúscula, soletrava ("o SUS atende" → esse-u-esse)
  UPA: 'upa', // idem
  ENEM: 'Enêm', // tônica na última sílaba ("Ênem" a punha na primeira, nos dois espeaks)
  CEF: 'C.E.F.', // lia "séfi"
};
const ACRONYM = new RegExp(`(?<![\\p{L}\\p{N}])(?:${Object.keys(ACRONYMS).join('|')})(?![\\p{L}\\p{N}])`, 'gu');

/** "21h30", "9h", "48h": o espeak lia o h como "agá". */
const HOURS = /(?<![\p{L}\p{N}])(\d{1,2})h(\d{2})?(?![\p{L}\p{N}])/gu;

/** Horas no feminino, que o espeak não faz: "uma hora", "duas horas", "vinte e uma horas". */
function hours(n: number): string {
  if (n === 0) return 'zero hora';
  if (n === 1) return 'uma hora';
  if (n === 2) return 'duas horas';
  if (n > 20 && n % 10 === 1) return `${n - 1} e uma horas`;
  if (n > 20 && n % 10 === 2) return `${n - 2} e duas horas`;
  return `${n} horas`;
}

/** "R$ 49,90", "R$ 1.578", "R$ 2,5 milhões": o espeak lia "real quarenta e nove vírgula noventa". */
const MONEY = /R\$\s?(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?(?:\s(mil|milh(?:ão|ões)|bilh(?:ão|ões)|trilh(?:ão|ões))(?![\p{L}\p{N}]))?/gu;

function money(int: string, cents: string | undefined, scale: string | undefined): string {
  if (scale) return `${int}${cents ? `,${cents}` : ''} ${scale}${scale === 'mil' ? '' : ' de'} reais`;
  const n = Number(int.replace(/\./g, ''));
  const c = cents ? Number(cents.padEnd(2, '0')) : 0;
  const reais = `${int} ${n === 1 ? 'real' : 'reais'}`;
  const centavos = `${c} ${c === 1 ? 'centavo' : 'centavos'}`;
  if (!c) return reais;
  return n ? `${reais} e ${centavos}` : centavos;
}

/**
 * Estrangeirismos comuns em páginas, que os dois espeaks leem à portuguesa ("login" → loguĩ, "site" → saitchi), cada
 * um a seu modo. A grafia nova é a que os dois leem como se fala no Brasil.
 */
const LOANWORDS: Record<string, string> = {
  iphone: 'aifone', ipad: 'aipéd', backend: 'bequende', frontend: 'frontende', login: 'lóguin', logout: 'logáuti',
  download: 'daunlôudi', downloads: 'daunlôudis', upload: 'aplôudi', app: 'ép', apps: 'éps', site: 'sáiti',
  sites: 'sáitis', software: 'sóftuer', hardware: 'rárduer', mouse: 'máusi', 'wi-fi': 'uaifai', wifi: 'uaifai',
  'e-mail': 'imêiu', 'e-mails': 'imêius', email: 'imêiu', emails: 'imêius', online: 'onláini', offline: 'ofiláini',
  feedback: 'fidibéqui', smartphone: 'ismartifone', notebook: 'noutibúqui', youtube: 'iutúbi', whatsapp: 'uatsápi',
  instagram: 'instagrã', twitter: 'tuíter', startup: 'startápi', streaming: 'istrímin', podcast: 'pódquesti',
  playlist: 'pleilísti', delivery: 'delíveri', home: 'rôumi', office: 'ófici', update: 'apdêiti', browser: 'bráuzer',
  chrome: 'crôumi', windows: 'uíndous', android: 'andróidi', spotify: 'ispótifai', uber: 'úber', like: 'láiqui',
  bug: 'bâgui', chat: 'chéti', feed: 'fídi', post: 'pôusti',
};
// O "s" opcional cobre o plural das palavras sem entrada própria ("iPhones" → "aifones").
const LOANWORD = new RegExp(`(?<![\\p{L}\\p{N}-])(?:${Object.keys(LOANWORDS).join('|')})s?(?![\\p{L}\\p{N}-])`, 'giu');
const loanword = (w: string) => LOANWORDS[w.toLowerCase()] ?? `${LOANWORDS[w.slice(0, -1).toLowerCase()]}s`;

/**
 * Abreviações que o espeak do Kitten lê letra a letra ou pela metade ("Sr." → "esse erre", "pág." → "pag"); Av., obs.
 * e aprox. os dois erram. Sem o ponto, que o espeak do Kokoro lia como fim de frase ("senhor. Silva").
 */
export const ABBREVIATIONS: Record<string, string> = {
  sr: 'senhor', sra: 'senhora', srta: 'senhorita', prof: 'professor', profa: 'professora', 'pág': 'página',
  'págs': 'páginas', art: 'artigo', arts: 'artigos', av: 'avenida', tel: 'telefone', obs: 'observação',
  aprox: 'aproximadamente',
};
const ABBREVIATION = new RegExp(`(?<![\\p{L}\\p{N}])(${Object.keys(ABBREVIATIONS).join('|')})\\.`, 'giu');

/** O ponto de "Gov.br" e "site.com.br": o fonemizador do Kitten o toma por pontuação e não diz "ponto". */
const DOMAIN_DOT = /(?<=[\p{L}\p{N}])\.(?=(?:br|com|org|net|gov|edu|io)(?![\p{L}\p{N}]))/gu;

/** Nome das letras, para soletrar uma sigla do mesmo jeito nas duas revisões do espeak. */
const LETTERS: Record<string, string> = {
  A: 'á', B: 'bê', C: 'cê', D: 'dê', E: 'é', F: 'éfe', G: 'gê', H: 'agá', I: 'i', J: 'jota', K: 'cá', L: 'éle',
  M: 'eme', N: 'ene', O: 'ó', P: 'pê', Q: 'quê', R: 'érre', S: 'ésse', T: 'tê', U: 'u', V: 'vê', W: 'dáblio', X: 'xis',
  Y: 'ípsilon', Z: 'zê',
};
/** Siglas que se leem como palavra embora não formem sílabas do português (o espeak do Kitten soletraria). */
const SAID_AS_WORD: Record<string, string> = { AIDS: 'áidis' };
/** Siglas que formam sílabas mas se soletram. */
const SPELLED = new Set(['CEO', 'OAB', 'IOF', 'AGU', 'UTI', 'TI', 'IA', 'UE']);
const CAPS = /(?<![\p{L}\p{N}])[A-Z]{2,6}(?![\p{L}\p{N}])/gu;
const ROMAN = /^M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/;
const ONSET = '(?:tch|ch|lh|nh|sh|qu|gu|[bcdfgptv][lr]|[bcdfgjklmnpqrstvwxz])';
const syllables = (long: boolean) => {
  const mid = long ? '(?:ns|rs|[lmnrsxz]|[bcdfgkpt])' : '(?:ns|rs|[lmnrsxz])';
  const end = `(?:sp|sc|mp|cs|ck${long ? '|ns|rs' : ''}|[lmnrsxz]|[bcdfgkpt])`;
  return new RegExp(`^(?:ps|pn|gn|h)?${ONSET}?[aeiouwy]{1,3}(?:${mid}?${ONSET}?[aeiouwy]{1,3})*${end}?$`);
};
const SHORT = syllables(false);
const LONG = syllables(true);

/**
 * Sigla em maiúsculas que o espeak do Kitten (da revisão do treino) lê como palavra: INSS → "ins", IBGE → "ibje",
 * TSE → "tsi". O espeak do Kokoro, mais novo, soletra as que não formam sílabas do português, e é isso que esta regra
 * imita, para os dois. Até 4 letras, consoante oclusiva não fecha sílaba no meio (IBGE, IPTU, IPCA). Numerais romanos
 * ficam com o espeak, que os lê como número.
 */
function spell(word: string): string {
  if (SAID_AS_WORD[word]) return SAID_AS_WORD[word];
  if (ROMAN.test(word)) return word;
  const lower = word.toLowerCase();
  if (!SPELLED.has(word) && (word.length > 4 ? LONG : SHORT).test(lower)) return word;
  return [...word].map((c) => LETTERS[c]).join(' ');
}

export function normalizePtBR(text: string): string {
  return text
    .replace(SPOKEN_BY_CODE, '')
    .replace(LOANWORD, loanword)
    .replace(ABBREVIATION, (_, a: string) => ABBREVIATIONS[a.toLowerCase()]!)
    .replace(DOMAIN_DOT, ' ponto ')
    .replace(MONEY, (_, int: string, cents?: string, scale?: string) => money(int, cents, scale))
    // "R$" sem número logo depois. No fim do texto, é o "R$ " que o motor fonemiza sozinho para alinhar "R$ 10":
    // o valor é lido junto com o número, então aqui fica mudo. No meio da frase ("em R$."), é "reais".
    .replace(/R\$\s*$/u, '')
    .replace(/R\$/gu, 'reais')
    .replace(ACRONYM, (s) => ACRONYMS[s]!)
    .replace(CAPS, spell)
    .replace(HOURS, (_, h: string, m?: string) => hours(Number(h)) + (m ? ` e ${Number(m)}` : ''));
}
