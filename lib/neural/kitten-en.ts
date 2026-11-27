// Inglês no Kitten: o espeak en-us com o mapa do `EspeakFallback` do misaki (versão None), que o treino usou para as
// palavras fora do léxico. Na banca 15, soou melhor que os fonemas de referência, e o léxico não precisou ser portado.

import type { EspeakTie } from './kitten';

/** Chaves maiores primeiro, como no misaki; "^" é o tie. */
const E2M: [string, string][] = [
  ['ʔˌn\u0329', 'ʔn'], ['ʔn\u0329', 'ʔn'], ['a^ɪ', 'I'], ['a^ʊ', 'W'], ['d^ʒ', 'ʤ'], ['e^ɪ', 'A'], ['t^ʃ', 'ʧ'],
  ['ɔ^ɪ', 'Y'], ['ə^l', 'ᵊl'], ['ʲo', 'jo'], ['ʲə', 'jə'], ['e', 'A'], ['ʲ', ''], ['ɚ', 'əɹ'], ['r', 'ɹ'], ['x', 'k'],
  ['ç', 'k'], ['ɐ', 'ə'], ['ɬ', 'l'], ['\u0303', ''],
];
/** O que vem depois das consoantes silábicas, no inglês americano. */
const AMERICAN: [string, string][] = [
  ['o^ʊ', 'O'], ['ɜːɹ', 'ɜɹ'], ['ɜː', 'ɜɹ'], ['ɪə', 'iə'], ['ː', ''], ['o', 'ɔ'], ['ɾ', 'T'], ['ʔ', 't'], ['^', ''],
];
const swap = (s: string, map: [string, string][]) => map.reduce((out, [from, to]) => out.replaceAll(from, to), s);

/** O espeak en-us com tie, já nos símbolos do misaki. */
export function americanEspeak(espeak: EspeakTie): EspeakTie {
  return (text) => {
    const ps = swap(espeak(text).replaceAll('\u0361', '^'), E2M).replace(/(\S)\u0329/g, 'ᵊ$1').replaceAll('\u0329', '');
    return swap(ps, AMERICAN);
  };
}
