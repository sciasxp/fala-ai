# Fase 12 — Desempenho da voz natural no Zigzag

A fase 9 deixou a primeira fala ~3× mais rápida no Chrome (threads no WASM do offscreen) e supôs que o Zigzag tinha
ficado como antes, com o motor no iframe. Esta fase mede o Zigzag de verdade e ataca o que dá para ganhar lá.

## O que se mediu no Zigzag (2026-11-25)

Diagnóstico no motor (linhas `Fala Aí:` no `console.info`): ao abrir o pool, o isolamento, o `SharedArrayBuffer`, os
núcleos e workers × threads; em cada frase, a espera desde o pedido até o áudio e a duração da fala. O console do
offscreen não abre fácil no Zigzag, então o offscreen repassa essas linhas ao leitor da aba (mensagem `diag`), que as
escreve no console da página. O iframe faz o mesmo pela página.

- **O motor no Zigzag roda no offscreen, não no iframe.** Com a leitura falando, não havia iframe na página: o
  Zigzag passou a ter `chrome.offscreen`, e o background escolhe o offscreen quando a API existe.
- **Sem threads:** `crossOriginIsolated=false`, `SharedArrayBuffer=undefined`, 8 núcleos. O Zigzag ignora o
  COOP/COEP do manifesto, então o pool é o de 3 workers × 1 thread. O caminho da fase 9 não existe lá enquanto o
  WebKit não isolar a página da extensão.
- **Leitura com o Kitten (v0.2.22.3):**

  | Frase | Espera (s) | Fala (s) |
  |---|---|---|
  | 3 (a primeira) | 1,34 | 1,05 |
  | 4 | **2,82** | 4,28 |
  | 5 a 13 | 0,00 | 1,05 a 5,03 |

  A primeira espera ~1,3× a duração dela, como no bench. A segunda, mais longa que a primeira, engasga 2,8 s: ela
  é um trecho só, num worker só, e leva ~5 s para 4,3 s de fala. Depois, a antecipação de 3 frases dá conta.
- O pool do Kokoro também abriu (mais 3 workers) com a leitura no Kitten. Não atrasou nada nessa leitura; fica
  anotado.

## Passos

1. **Corte nas vírgulas no Kitten, sem tocar antes** (feito, 2026-11-25). Com mais de um worker no pool (sem
   threads), o `prepare` do Kitten corta cada frase nas pausas internas (`, ; :` e antes de `—`; vírgula entre
   algarismos não corta) e cada pedaço vira um trecho. Os trechos de uma frase já saíam em paralelo no pool, então os
   3 workers passam a dividir a frase. A frase continua tocando só com todos os trechos prontos, com o silêncio de
   0,15 s entre eles. No Chrome (1 worker com threads), nada muda. O Kokoro ficou de fora neste passo (no bench, o corte
   piorou um engasgo dele) e entrou no passo 2.
   *Simulado com os tempos medidos na fase 9 (`bench/out/ttfa.json`, 3 workers de 1 thread), Kitten int4:*

   | Texto | Hoje | Corte | Corte e tocar cada pedaço pronto |
   |---|---|---|---|
   | pt1 | 9,7 s | 6,7 s | 3,8 s |
   | pt2 | 8,7 s | 5,1 s | 5,1 s |
   | pt3 | 5,9 s | 3,2 s | 2,9 s |
   | pt4 | 7,2 s | 5,2 s | 3,1 s |
   | pt5 | 11,0 s | 7,6 s | 7,6 s |
   | pt6 | 15,8 s | 8,3 s | 6,8 s |

   Nenhum engasgo em nenhuma das três. *Testes:* `tests/unit/kitten-words.test.ts` (os pedaços, os tokens e as
   palavras de cada trecho) e `tests/unit/natural-model.test.ts` (uma sessão por pedaço com o corte, uma só sem ele).
   **Falta:** medir no Zigzag com as linhas `Fala Aí:` e ouvir as emendas: a entonação muda no fim de cada pedaço,
   então pede banca antes de virar versão.
   *No Zigzag (v0.2.22.4 e .5, 2026-11-25):* as leituras foram no Kokoro (`af_heart` numa página em inglês, `pf_dora`
   numa em português), então o corte do Kitten não entrou. Elas mostraram o mesmo problema no Kokoro: frases de 8,4 s
   e 9,4 s engasgaram 4,35 s e 2,0 s, e a primeira (3,8 s de fala) esperou 4,6 s.
2. **Corte nas vírgulas também no Kokoro** (feito, 2026-11-25). Quem usa o Zigzag lê com as vozes do Kokoro, em pt e
   em en. Mesma regra: só com mais de um worker. O `prepare` do Kokoro já agrupava palavras até 400 tokens preferindo
   cortar depois de pontuação; com o corte, fecha o trecho em toda `, ; : . ! ? …` entre palavras (sem o silêncio
   extra do Kitten, como nos trechos longos de antes). No bench en (fase 9, sem tocar antes), a espera da primeira
   fala caiu em 4 de 5 textos (en1 12,2 → 9,2 s; en5 7,7 → 4,8 s), mas o engasgo do en4 foi de 1,6 para 2,9 s.
   *Testes:* `tests/unit/neural.test.ts` (pedaços em pt e en, palavras de cada um, frase sem pausa igual a antes) e
   `tests/unit/natural-model.test.ts`. **Falta:** medir no Zigzag e ouvir as emendas.
   *No Zigzag (v0.2.22.6, 2026-11-25), Kitten (`kt_beatriz`):* a primeira frase (7,67 s de fala, 3 trechos) esperou
   6,57 s, 0,86× a duração dela (antes, 1,2 a 1,3×: uns 9,5 s). Nenhum engasgo nas seguintes, nem na de 7,3 s logo
   depois dela. **As emendas ficaram boas** (ouvidas pelo usuário), então o corte fica.
3. **Tocar cada pedaço assim que fica pronto** (feito, 2026-11-25). O modelo passa a devolver uma promessa por trecho
   (`NaturalModel.parts`; `synth`, a frase inteira, sai dela por `withWhole` e segue no e2e e nos testes). A
   reprodução toca o primeiro trecho pronto e agenda cada um dos outros quando fica pronto: logo depois do anterior,
   ou na hora, se ele chegar depois de o anterior acabar. O `end` vem só do último. Um trecho que falha no meio para o
   áudio, vira `error` e não fica no cache; o de uma antecipada não aparece. Vale para os dois modelos e também para o
   Chrome, onde a frase é um trecho só e nada muda. Os logs de diagnóstico `Fala Aí: pool` e `Fala Aí: frase` (com as pausas entre trechos: trecho que
   chegou atrasado) foram tirados depois da medição, junto com o repasse `diag` ao leitor.
   *Testes:* `tests/unit/playback.test.ts` (4 novos: o primeiro toca sem esperar, o atrasado toca na hora com as
   palavras certas, falha no meio, falha numa antecipada).
   *No Zigzag (v0.2.22.7, 2026-11-25):* **nenhuma pausa entre trechos** em nenhuma das 9 frases (todas com
   `pausas entre trechos 0,00 s`) e nenhum engasgo.

   | Voz | Frase | Espera | Fala | Trechos |
   |---|---|---|---|---|
   | `pf_dora` (Kokoro) | 4 (a primeira longa) | 1,68 s | 9,98 s | 3 |
   | `kt_beatriz` (Kitten) | 7 (a primeira) | 2,57 s | 3,53 s | 2 |

   As demais frases esperaram 0,00 s (já estavam prontas quando a anterior acabou). Comparação: no Kitten, a primeira
   fala de 7,67 s esperava 6,57 s com o corte (v0.2.22.6) e a Dora engasgava 2,0 a 4,35 s em frases de 8 a 9 s
   (v0.2.22.4 e .5). A primeira fala do Kokoro (frase 2, 0,85 s) esperou 1,13 s, com o pool recém-aberto.
   **Falta:** o corte do Kokoro em inglês (`af_heart`), onde o bench mostrou piora no en4, e a banca de escuta do
   Kokoro antes de virar versão.
