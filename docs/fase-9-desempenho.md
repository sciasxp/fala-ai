# Fase 9 — Desempenho da voz natural

Plano para a primeira fala sair mais rápido e a leitura não engasgar entre frases, sem trocar de modelo nem aumentar o
download.

## O que já se sabe (2026-11-24)

- **Como o motor sintetiza hoje** (`entrypoints/engine/core.ts`, `playback.ts`): um pool de `min(3, núcleos − 1)`
  workers, cada um com uma sessão do ORT WASM de **1 thread**. A página do motor não é cross-origin isolated, então o
  WASM fica sem threads. Uma frase é cortada em trechos (Kitten: até 350 fonemas; Kokoro: o `prepare` dele), que
  saem em paralelo no pool. A frase só começa a tocar quando **todos** os trechos ficam prontos. O leitor pede as 3
  frases seguintes de antemão (`LOOKAHEAD` em `lib/reader.ts`).
- **RTF por worker** ~1,16 a 1,20 (Kitten int8 e int4, Kokoro q8; Node, M4 Pro). Cada worker sintetiza mais devagar
  que o tempo real, então a primeira frase espera mais do que ela própria dura.

## Passos (um por vez, cada um verificado)

1. **Ponto de partida.** Tempo até a primeira fala (TTFA) e engasgos entre frases, pelos tempos reais de cada trecho
   (`bench/browser/ttfa.bench.ts`, Node, 1 thread) com o pool e a antecipação do motor simulados. Kitten int4 nos
   textos pt e Kokoro Michael nos textos en.
   *Medido (2026-11-24, `bench/out/ttfa-base.json`):* **a primeira fala espera 1,15 a 1,2 vez a duração da
   primeira frase**: de 2,5 s (en3, frase de 2,2 s) a 15,8 s (pt6, frase de 13,5 s); mediana ~7,7 s. Toda frase dos
   textos virou **um trecho só** (cabe nos 350 fonemas), então um worker faz a frase inteira e os outros dois ficam
   parados nela. Engasgo entre frases, só 1 em 11 textos (en4, 1,6 s): a segunda frase, mais longa que a primeira,
   não fica pronta a tempo.

   | Texto | 1ª frase (s de fala) | Espera (s) |
   |---|---|---|
   | pt1 | 8,2 | 9,7 |
   | pt2 | 7,3 | 8,7 |
   | pt3 | 4,9 | 6,0 |
   | pt4 | 6,0 | 7,1 |
   | pt5 | 9,4 | 11,0 |
   | pt6 | 13,5 | 15,8 |
   | en1 | 10,8 | 12,2 |
   | en2 | 4,9 | 5,6 |
   | en3 | 2,2 | 2,5 |
   | en4 | 4,5 | 5,1 |
   | en5 | 6,8 | 7,7 |
2. **Candidatos**, cada um medido contra o ponto de partida:
   - (a) **Primeiro trecho menor e tocado assim que fica pronto**: cortar a primeira frase em pedaços curtos
     (vírgulas) e não esperar a frase inteira. Pode mudar a entonação na emenda, então pede banca.
   - (b) **WASM com threads no offscreen do Chrome**: COOP/COEP no manifesto deixam a página isolada e o ORT pode usar
     mais de 1 thread por sessão. No Zigzag (iframe na página) não vale.
   - (c) **WebGPU** com os modelos atuais (int8/int4), sem download maior.

   *(a) e (b) medidos (2026-11-24, Node):*
   - **(a) Pedaços nas vírgulas** (`bench/browser/ttfa.bench.ts`, `bench/out/ttfa.json`): a espera cai para menos
     da metade onde a frase tem vírgula. pt1 9,8 → 3,8 s; pt6 15,8 → 6,8 s; en1 12,2 → 2,5 s; mediana 7,7 → 3,8 s.
     Fica longa quando o primeiro pedaço é longo (pt5: 7,6 s). E piora os engasgos no Kokoro: en1 ganha um de 1,9 s, e
     o de en4 vai de 1,6 para 2,9 s, porque os pedaços de 1 thread continuam mais lentos que a fala. Muda a fala nas
     emendas, então ainda pediria banca.
   - **(b) 4 threads** (`bench/browser/threads.bench.ts`, Kitten int4, as mesmas frases): **RTF 1,192 → 0,416, 2,9×
     mais rápido**, sem mudar o som. A espera da primeira frase passaria a ~0,42× a duração dela (pt1 ~3,4 s; pt6
     ~5,7 s), e cada worker fica mais rápido que a fala, o que também acaba com os engasgos. Falta ver no Chrome:
     o offscreen precisa ficar cross-origin isolated (COOP/COEP no manifesto), o download do Hugging Face tem de
     continuar passando com o COEP, e é preciso escolher workers × threads (3 × 4 = 12 threads disputam os núcleos).
     No Zigzag (iframe na página) não vale.

   *No Chrome (2026-11-24, `bench/browser/perf.html`, Chrome 158, 12 núcleos, página isolada):* o motor de verdade
   (pool, antecipação de 3 frases, relógio real), Kitten int4, espera até a primeira fala em pt1 / pt3 / pt6:

   | Configuração | pt1 | pt3 | pt6 | RTF |
   |---|---|---|---|---|
   | 3 workers × 1 thread (hoje) | 9,7 s | 6,0 s | 15,8 s | 1,18 |
   | **1 worker × 4 threads** | **3,1 s** | **2,0 s** | **5,0 s** | 0,38 |
   | 2 workers × 2 threads | 5,4 s | 3,3 s | 8,6 s | 0,65 |
   | 2 workers × 4 threads | 3,5 s | 2,2 s | 5,0 s | 0,41 |
   | 3 workers × 2 threads | 5,6 s | 3,6 s | 8,6 s | 0,68 |
   | 3 workers × 4 threads | 3,7 s | 2,8 s | 5,1 s | 0,48 |
   | 1 worker × 10 threads | 2,7 s | 1,8 s | 4,0 s | 0,34 |

   Nenhum engasgo em nenhuma. O que manda é a thread por sessão, não o número de workers: com mais de um worker, a
   primeira frase continua num worker só. **1 worker × 4 threads corta a espera em ~68%**; ir a 10 threads ganha mais
   ~15% ocupando quase a máquina toda.
   - **(c) WebGPU: não serve.** O int4 nem abre a sessão no WebGPU do ORT ("Provider type for Cast node … is not
     set"). Descartado.
3. **O que ganhar**, no motor, com e2e e, se mexer no som, banca.
   *Feito (2026-11-24):* (b), sem mudar o som, então sem banca. `wxt.config.ts` põe COOP `same-origin` e
   COEP `require-corp` nas páginas da extensão; o download do Hugging Face já era CORS, que o `require-corp` aceita.
   `createPool` (`entrypoints/engine/core.ts`): na página isolada, 1 worker com `min(4, núcleos − 1)` threads; fora
   dela (o iframe no Zigzag), o pool de antes. `worker.ts` recebe as threads; as threads do ORT carregam o mesmo arquivo
   com o nome `em-pthread`, e nelas o worker não instala o próprio `onmessage`. O e2e confere no rastro do offscreen
   que o pool do Kitten é 1 worker com 2 a 4 threads.
   *E2E (2026-11-24):* 28 passaram e 1 pulado (o screenshot do README, como antes). O pool do offscreen subiu com
   threads, o download segue com o COEP, e o iframe (sem isolamento) segue funcionando. De quebra, os testes do leitor
   com voz neural ficaram mais curtos: "lê com a voz neural" 14,4 → 10,9 s, "sem clique, o offscreen toca" 2,9 → 1,9 s.
   **Falta no Zigzag** (validação manual, como a da fase 4): o motor lá é o iframe, que fica no pool de antes, mas o
   manifesto agora tem COOP/COEP, e não se sabe como o WebKit trata essas chaves.
   *Versão (2026-11-24):* **v0.2.18** publicada (tag no commit `020ced7`, release no GitHub com o zip; o manifesto
   do zip tem o COOP/COEP). O commit da versão só muda o `package.json` e o `package-lock.json`, então o e2e acima vale
   para ela.
4. **Validação manual no Zigzag** (com as pendências da fase 4), na v0.2.18, removendo a versão anterior antes:
   - a extensão instala e o leitor abre com o manifesto novo (COOP/COEP);
   - ler um artigo em pt com o Kitten: começa a falar, destaca palavra a palavra, pausa e retoma;
   - escolher uma voz do Kokoro: baixa o segundo modelo com progresso e troca para ela;
   - a primeira fala com o modelo já no cache sai em menos de 5 s numa frase curta (no Zigzag o motor segue com 3
     workers de 1 thread, então a espera é a de antes da fase: ~1,2× a duração da primeira frase).
   *Feito (2026-11-24):* **funciona no Zigzag** com a v0.2.18. Uma observação, fora do desempenho: "iPhones" saiu
   lido cru, porque a tabela de estrangeirismos do normalizador pt (`lib/neural/normalize.ts`) só tinha o singular.
   Corrigido para todas as palavras da tabela: o "s" do plural vai junto ("iPhones" → "aifones", "logins" →
   "lóguins"), com 3 casos novos em `tests/unit/neural-normalize.test.ts`.

**Fase concluída (2026-11-24).** No Chrome, a primeira fala sai ~3× mais rápido (threads no WASM do offscreen); no
Zigzag, nada mudou e nada quebrou.

*Correção (2026-11-25, fase 12):* no Zigzag o motor não roda no iframe, e sim no offscreen, porque o Zigzag tem
`chrome.offscreen`. Mas ele ignora o COOP/COEP (`crossOriginIsolated=false`, sem `SharedArrayBuffer`), então segue com
3 workers de 1 thread, como dito acima. Ver `docs/fase-12-desempenho-zigzag.md`.
