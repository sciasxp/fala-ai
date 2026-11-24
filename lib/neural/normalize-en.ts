// Correções do texto em inglês antes do espeak-ng en-us do Kokoro, só para erros que ele comete (sonda de 2026-11-24).
// Como no pt (normalize.ts), cada regra troca a palavra sem depender do resto da frase: o motor fonemiza a frase inteira
// e também cada palavra sozinha, para o alinhamento.

const SCALES: Record<string, string> = {
  thousand: 'thousand', million: 'million', billion: 'billion', trillion: 'trillion',
  k: 'thousand', m: 'million', mn: 'million', b: 'billion', bn: 'billion', t: 'trillion', tn: 'trillion',
};
const CURRENCIES: Record<string, [string, string, string, string]> = {
  $: ['dollar', 'dollars', 'cent', 'cents'],
  '€': ['euro', 'euros', 'cent', 'cents'],
  '£': ['pound', 'pounds', 'penny', 'pence'],
};

/** "$2.5 million", "$1.99", "€30", "£4.50", "$3bn": o espeak lia "dollar two point five million", "pound four point five zero". */
const MONEY =
  /(?:US)?([$€£])\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?:(?:\s(thousand|million|billion|trillion)|(bn|mn|tn|[kmbt]))(?![\p{L}\p{N}]))?/giu;

function money(sign: string, int: string, dec: string | undefined, scale: string | undefined): string {
  const [one, many, sub, subs] = CURRENCIES[sign]!;
  if (scale) return `${int}${dec ? `.${dec}` : ''} ${SCALES[scale.toLowerCase()]} ${many}`;
  const n = Number(int.replace(/,/g, ''));
  const c = dec && dec.length <= 2 ? Number(dec.padEnd(2, '0')) : 0;
  if (dec && dec.length > 2) return `${int}.${dec} ${many}`; // "$0.005": sem centavos
  const units = `${int} ${n === 1 ? one : many}`;
  const cents = `${c} ${c === 1 ? sub : subs}`;
  if (!c) return units;
  return n ? `${units} and ${cents}` : cents;
}

/**
 * Abreviações com ponto antes de um nome: o espeak lia o ponto como fim de frase ("Dr. Patel" → "doctor. Patel", com
 * pausa) e algumas letra a letra ("Lt." → "L T", "Mt." → "M T", "Ms" → "M S"). Sai a palavra inteira, sem o ponto.
 */
export const TITLES: Record<string, string> = {
  dr: 'Doctor', mr: 'Mister', mrs: 'Missus', ms: 'Miz', prof: 'Professor', gen: 'General', sen: 'Senator',
  rep: 'Representative', gov: 'Governor', capt: 'Captain', lt: 'Lieutenant', sgt: 'Sergeant', col: 'Colonel',
  mt: 'Mount', ft: 'Fort', jan: 'January', feb: 'February', mar: 'March', apr: 'April', aug: 'August',
  sep: 'September', sept: 'September', oct: 'October', nov: 'November', dec: 'December',
};
// Sem a flag i, que faria o \p{Lu} aceitar minúscula: "Dr.", "DR.", não "the dr. said".
const TITLE_WORDS = Object.keys(TITLES).flatMap((t) => [t[0]!.toUpperCase() + t.slice(1), t.toUpperCase()]);
const TITLE = new RegExp(`(?<![\\p{L}\\p{N}.])(${TITLE_WORDS.join('|')})\\.(?=\\s+[\\p{Lu}\\p{N}])`, 'gu');
/** "St. Louis" é Saint; "Main St." é Street. */
const SAINT = /(?<![\p{L}\p{N}.])St\.(?=\s+\p{Lu})/gu;
const STREET = /(?<=\p{L}\s)St(?=\.|(?![\p{L}\p{N}]))/gu;

/** Locuções latinas e "vs.", que o espeak soletrava ("e.g." → "E G", "vs." → "V S"). */
const LATIN: [RegExp, string][] = [
  [/(?<![\p{L}\p{N}])e\.\s?g\.?(?![\p{L}\p{N}])/giu, 'for example'],
  [/(?<![\p{L}\p{N}])i\.\s?e\.?(?![\p{L}\p{N}])/giu, 'that is'],
  [/(?<![\p{L}\p{N}])vs\.?(?![\p{L}\p{N}])/giu, 'versus'],
  [/(?<![\p{L}\p{N}])etc(?=\.|(?![\p{L}\p{N}]))/giu, 'et cetera'],
];

/** "No. 7" e "#1": o espeak lia "no." com pausa e "hash one". */
const NUMBER_SIGN = /(?<![\p{L}\p{N}])(?:No\.\s?|#)(?=\d)/gu;

const TENS = ['', 'tens', 'twenties', 'thirties', 'forties', 'fifties', 'sixties', 'seventies', 'eighties', 'nineties'];
/** "1990s" → "19 nineties", "'80s" → "eighties", "1800s" → "18 hundreds": o espeak lia "nineteen hundred ninety z". */
const DECADE = /(?<![\p{L}\p{N}])(?:(\d\d)|['’])(\d)0['’]?s(?![\p{L}\p{N}])/gu;

function decade(century: string | undefined, d: string): string {
  if (!century) return TENS[Number(d)]!;
  if (d === '0') return Number(century) % 10 === 0 ? `${Number(century) / 10} thousands` : `${century} hundreds`;
  return `${century} ${TENS[Number(d)]}`;
}

/**
 * Ano de 1100 a 1999 depois de preposição ou mês ("in 1999", "since 1850", "March 3, 1969"): o espeak lia "nineteen
 * hundred ninety nine". Sai em pares, como se fala: "19 99", "19 oh 5", "19 hundred". Número solto ("1500 people") fica.
 */
const YEAR = new RegExp(
  '(?<=(?:\\b(?:in|since|by|from|until|till|of|to|and|or|during|after|before|around|circa|c\\.|year|' +
    'January|February|March|April|May|June|July|August|September|October|November|December)|\\d,)\\s)' +
    '(1[1-9])(\\d\\d)(?![\\p{L}\\p{N}]|[.,]\\d)',
  'giu',
);

function year(hi: string, lo: string): string {
  if (lo === '00') return `${hi} hundred`;
  if (lo[0] === '0') return `${hi} oh ${lo[1]}`;
  return `${hi} ${lo}`;
}

export function normalizeEnUS(text: string): string {
  let out = text
    .replace(MONEY, (_, sign: string, int: string, dec?: string, word?: string, short?: string) =>
      money(sign, int, dec, word ?? short))
    // Sinal de moeda sem número logo depois. No fim do texto, é o "$ " que o motor fonemiza sozinho para alinhar
    // "$10": o valor é lido junto com o número, então aqui fica mudo.
    .replace(/(?:US)?[$€£]\s*$/u, '')
    .replace(SAINT, 'Saint')
    .replace(STREET, 'Street')
    .replace(TITLE, (_, t: string) => TITLES[t.toLowerCase()]!)
    .replace(NUMBER_SIGN, 'number ')
    .replace(DECADE, (_, c: string | undefined, d: string) => decade(c, d))
    .replace(YEAR, (_, hi: string, lo: string) => year(hi, lo));
  for (const [re, to] of LATIN) out = out.replace(re, to);
  return out;
}
