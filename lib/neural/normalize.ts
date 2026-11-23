// Correções do texto em pt-BR antes do espeak-ng, só para erros que ele comete. Cada regra troca a palavra sem olhar
// o resto da frase, porque o motor fonemiza a frase inteira e também cada palavra sozinha (para o alinhamento), e as
// duas precisam receber a mesma correção. Uso: `prepare(text, lang, (t) => getPhonemes(normalizePtBR(t)))`.

/**
 * Siglas que o espeak lê errado. As outras ele já resolve: soletra INSS, CPF e IBGE, lê ONU, PIB, USP e SELIC como
 * palavra, e não soletra frases inteiras em caixa alta.
 */
const ACRONYMS: Record<string, string> = {
  SUS: 'sus', // antes de minúscula, soletrava ("o SUS atende" → esse-u-esse)
  UPA: 'upa', // idem
  ENEM: 'Ênem', // tônica na última sílaba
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

export function normalizePtBR(text: string): string {
  return text
    .replace(MONEY, (_, int: string, cents?: string, scale?: string) => money(int, cents, scale))
    // "R$" sem número logo depois. No fim do texto, é o "R$ " que o motor fonemiza sozinho para alinhar "R$ 10":
    // o valor é lido junto com o número, então aqui fica mudo. No meio da frase ("em R$."), é "reais".
    .replace(/R\$\s*$/u, '')
    .replace(/R\$/gu, 'reais')
    .replace(ACRONYM, (s) => ACRONYMS[s]!)
    .replace(HOURS, (_, h: string, m?: string) => hours(Number(h)) + (m ? ` e ${Number(m)}` : ''));
}
