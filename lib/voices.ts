// Organização das vozes para o seletor: a pessoa escolhe uma voz natural no idioma da página, uma vez.
// Só entram vozes naturais, Premium e Aprimoradas; sem nenhuma no idioma, fica a voz padrão e o player ensina a baixar melhores.
// Por isso o seletor mostra primeiro só esse idioma, pelo efeito no destaque (palavra ou só frase), com as
// melhores vozes no topo; os outros idiomas do produto ficam atrás de "Mais vozes".

import type { VoiceInfo } from './messages';

/** Idiomas do produto. Vozes de outros idiomas ficam fora, para a lista não virar um catálogo de 180 vozes. */
export const PRODUCT_LANGS = ['pt', 'es', 'en'] as const;

export const langBase = (lang: string) => lang.slice(0, 2).toLowerCase();

/** Resultado da detecção (`detectLang`), no formato do `i18n.detectLanguage`. */
export interface DetectedLang {
  isReliable: boolean;
  languages: { language: string; percentage: number }[];
}

/**
 * Idioma da leitura. Vale o do texto quando a detecção é confiável e aponta outro idioma do produto: páginas sem `lang`
 * ou com o `lang` errado (texto em português numa página marcada `en`). Se o idioma bate com o marcado ou com o do
 * navegador, fica a região deles (`pt-BR`).
 */
export function textLang(declared: string, browserLang: string, detected?: DetectedLang): string {
  const top = detected?.isReliable ? detected.languages[0] : undefined;
  if (!top || top.percentage < 60) return declared;
  const base = langBase(top.language);
  if (!(PRODUCT_LANGS as readonly string[]).includes(base) || base === langBase(declared)) return declared;
  return base === langBase(browserLang) ? browserLang : top.language;
}

/** Vozes do motor neural: `neural:pf_dora`. As demais são do sistema. */
export const NEURAL_PREFIX = 'neural:';
export const isNeuralVoice = (voiceName: string) => voiceName.startsWith(NEURAL_PREFIX);

/** Vozes naturais (Kitten em pt-BR, Kokoro). Entram na lista depois do download do modelo; destacam cada palavra. */
export const NEURAL_VOICES: VoiceInfo[] = [
  ['kt_beatriz', 'pt-BR'], ['kt_camila', 'pt-BR'], ['kt_rafael', 'pt-BR'], ['kt_thiago', 'pt-BR'],
  ['pf_dora', 'pt-BR'], ['pm_alex', 'pt-BR'], ['ef_dora', 'es-ES'], ['am_michael', 'en-US'],
  ['af_heart', 'en-US'],
].map(([id, lang]) => ({ voiceName: NEURAL_PREFIX + id, lang: lang!, remote: false, eventTypes: ['start', 'word', 'end', 'error'] }));

/** Voz natural padrão de cada idioma do produto, depois do download. Em inglês, a Michael (banca de 2026-11-24). */
export const NEURAL_DEFAULT: Record<string, string> = { pt: 'neural:kt_beatriz', es: 'neural:ef_dora', en: 'neural:am_michael' };
const hasWordEvents = (v: VoiceInfo) => v.eventTypes.includes('word');

// Vozes "novidade" do macOS: efeitos sonoros, não leitura. Ficam fora da lista.
const NOVELTY = new Set(['albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'good news', 'jester',
  'organ', 'superstar', 'trinoids', 'whisper', 'wobble', 'zarvox']);
// Vozes de personagem (Eloquence) do macOS: servem, mas soam menos naturais. Vão para o fim do grupo.
const CHARACTER = new Set(['eddy', 'flo', 'grandma', 'grandpa', 'reed', 'rocko', 'sandy', 'shelley']);

/** Nome sem o sufixo de idioma que o sistema acrescenta, como "Grandma (inglês (Estados Unidos))". */
function baseName(voiceName: string): string {
  // Voz natural: "neural:pf_dora" → "Dora (Natural)". "Natural" é igual em pt, es e en.
  if (isNeuralVoice(voiceName)) {
    const name = voiceName.slice(voiceName.indexOf('_') + 1);
    return `${name.charAt(0).toUpperCase()}${name.slice(1)} (Natural)`;
  }
  return voiceName.replace(/\s*\([^()]*\([^()]*\)[^()]*\)\s*$/, '').replace(/\s*\([a-z]{2}(-[A-Za-z]{2,4})?\)\s*$/, '').trim();
}
const coreName = (voiceName: string) => baseName(voiceName).replace(/\s*\([^()]*\)\s*$/, '').toLowerCase();

export const isNovelty = (v: VoiceInfo) => NOVELTY.has(coreName(v.voiceName));

// Melhores vozes primeiro: as naturais (Kokoro), Premium, depois Enhanced/Aprimorada/Mejorada, depois as normais, depois as de personagem.
// As remotas (como as "Google …" do Chrome) vêm por último: precisam de internet, e a leitura deve funcionar offline.
const QUALITY = [/premium/i, /enhanced|aprimorad|mejorad|neural/i];
function rank(v: VoiceInfo): number {
  // As naturais na ordem do catálogo (a padrão de cada idioma vem primeiro), todas acima das demais.
  if (isNeuralVoice(v.voiceName)) return NEURAL_VOICES.findIndex((n) => n.voiceName === v.voiceName) - NEURAL_VOICES.length;
  if (v.remote) return QUALITY.length + 2;
  const q = QUALITY.findIndex((re) => re.test(v.voiceName));
  if (q !== -1) return q;
  return CHARACTER.has(coreName(v.voiceName)) ? QUALITY.length + 1 : QUALITY.length;
}

/** Voz natural, Premium ou Aprimorada: a melhor qualidade disponível sem internet. */
export const isQuality = (v: VoiceInfo) => rank(v) < QUALITY.length;

/**
 * Rótulo da opção: nome + qualidade + região, sem o sufixo cru do sistema, e "online" nas vozes remotas.
 * "Luciana (Aprimorada)" em pt-BR → "Luciana (Aprimorada, Brasil)"; "Paulina" em es-MX → "Paulina (México)".
 */
export function voiceLabel(v: VoiceInfo, uiLang = 'pt-BR', onlineLabel = 'online'): string {
  const base = baseName(v.voiceName);
  const quality = /\(([^()]*)\)\s*$/.exec(base)?.[1];
  const name = quality ? base.replace(/\s*\([^()]*\)\s*$/, '') : base;
  const regionCode = /^[a-z]{2,3}[-_]([A-Za-z]{2}|\d{3})\b/.exec(v.lang)?.[1]?.toUpperCase();
  let region: string | undefined;
  try {
    region = regionCode ? new Intl.DisplayNames([uiLang], { type: 'region' }).of(regionCode) : undefined;
  } catch {
    region = undefined;
  }
  const extras = [quality, region, v.remote ? onlineLabel : undefined].filter(Boolean);
  return extras.length ? `${name} (${extras.join(', ')})` : name;
}

export interface VoiceGroup {
  label: string;
  voices: VoiceInfo[];
}

export interface GroupLabels {
  word(language: string): string;
  sentence(language: string): string;
}

const PT_LABELS: GroupLabels = {
  word: (l) => `${l} (destaca cada palavra)`,
  sentence: (l) => `${l} (destaca só a frase)`,
};

export interface GroupedVoices {
  /** Idioma da página: o que aparece de início. */
  primary: VoiceGroup[];
  /** Outros idiomas do produto, atrás de "Mais vozes". */
  more: VoiceGroup[];
}

export function groupVoices(voices: VoiceInfo[], pageLang: string, uiLang = 'pt-BR', labels = PT_LABELS): GroupedVoices {
  const names = new Intl.DisplayNames([uiLang], { type: 'language' });
  const title = (base: string) => {
    const n = names.of(base) ?? base;
    return n.charAt(0).toLocaleUpperCase(uiLang) + n.slice(1);
  };
  const sorted = (list: VoiceInfo[]) =>
    [...list].sort((a, b) => rank(a) - rank(b) || voiceLabel(a, uiLang).localeCompare(voiceLabel(b, uiLang), uiLang));
  const usable = voices.filter((v) => !isNovelty(v));
  // Só vozes de qualidade (natural, Premium, Aprimorada). Idioma sem nenhuma: fica só a melhor voz disponível.
  const curated = (list: VoiceInfo[]) => {
    const good = list.filter(isQuality);
    return good.length ? good : sorted(list).slice(0, 1);
  };

  const page = langBase(pageLang);
  const same = curated(usable.filter((v) => langBase(v.lang) === page));
  const nonEmpty = (groups: VoiceGroup[]) => groups.filter((g) => g.voices.length > 0);
  return {
    primary: nonEmpty([
      { label: labels.word(title(page)), voices: sorted(same.filter(hasWordEvents)) },
      { label: labels.sentence(title(page)), voices: sorted(same.filter((v) => !hasWordEvents(v))) },
    ]),
    // Para páginas com o idioma marcado errado ou com trechos em outra língua.
    more: nonEmpty(PRODUCT_LANGS.filter((b) => b !== page).map((b) => ({
      label: title(b),
      voices: sorted(curated(usable.filter((v) => langBase(v.lang) === b))),
    }))),
  };
}

export interface SavedVoices {
  /** Voz escolhida para este site quando ela é de outro idioma (página com idioma marcado errado). */
  site?: string;
  /** Voz preferida para o idioma da página. */
  lang?: string;
}

/** Voz inicial: a escolha do site, depois a preferida do idioma, depois a melhor do idioma da página. */
export function pickVoice(voices: VoiceInfo[], pageLang: string, saved: SavedVoices): string {
  const find = (name?: string) => (name ? voices.find((v) => v.voiceName === name && !isNovelty(v)) : undefined);
  const site = find(saved.site);
  if (site) return site.voiceName;
  const preferred = find(saved.lang);
  if (preferred && langBase(preferred.lang) === langBase(pageLang)) return preferred.voiceName;
  const { primary, more } = groupVoices(voices, pageLang);
  return (primary[0] ?? more[0])?.voices[0]?.voiceName ?? '';
}
