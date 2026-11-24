import type { DetectedLang } from './voices';

/**
 * Detector dos idiomas do produto pelas palavras funcionais (artigos, preposições, conjunções). Próprio, e não o
 * `i18n.detectLanguage`, para valer igual no Chrome e no Zigzag (WebKit). Só entram palavras de um idioma: as comuns a
 * português e espanhol (`que`, `por`, `como`, `no`, `se`, `está`) não contam, nem o `a` (artigo em
 * português, preposição em espanhol).
 */
const MARKERS: Record<string, Set<string>> = {
  pt: new Set(['não', 'uma', 'um', 'com', 'os', 'do', 'da', 'dos', 'das', 'ao', 'na', 'em', 'e', 'é', 'são', 'você',
    'também', 'isso', 'mais', 'pelo', 'pela', 'foi', 'muito', 'quando', 'seu', 'sua', 'ele', 'ela', 'mas', 'nas', 'nos',
    'o', 'ou', 'à', 'às', 'aos', 'já', 'até', 'há', 'lhe', 'seus', 'suas', 'nesta', 'neste', 'desta', 'deste', 'essa', 'esse']),
  es: new Set(['el', 'la', 'los', 'las', 'y', 'del', 'una', 'un', 'es', 'en', 'con', 'muy', 'pero', 'su', 'sus', 'más',
    'también', 'cuando', 'al', 'lo', 'le', 'hay', 'fue', 'ella', 'esto', 'eso', 'ya', 'hasta', 'les', 'pues', 'aunque',
    'donde', 'ese', 'esa', 'según']),
  en: new Set(['the', 'and', 'of', 'to', 'is', 'in', 'that', 'it', 'for', 'with', 'was', 'on', 'are', 'this', 'be',
    'you', 'have', 'not', 'but', 'by', 'from', 'at', 'which', 'were', 'they']),
};

/** Abaixo disto o texto é curto demais para decidir. */
const MIN_HITS = 6;

export function detectLang(text: string): DetectedLang {
  const hits: Record<string, number> = { pt: 0, es: 0, en: 0 };
  for (const w of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    for (const lang in MARKERS) if (MARKERS[lang]!.has(w)) hits[lang]!++;
  }
  const total = hits.pt! + hits.es! + hits.en!;
  const languages = Object.entries(hits)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([language, n]) => ({ language, percentage: Math.round((n / total) * 100) }));
  return { isReliable: total >= MIN_HITS, languages };
}
