# Fase 6 — Inglês no Kokoro

O Kitten em inglês empatou com o Kokoro na banca de escuta da rodada 5 e foi deixado de lado (`docs/fase-5-kitten-en.md`).
Nesta fase, o inglês continua no Kokoro, com o que a banca apontou.

## Passos (um por vez, cada um verificado)

1. **Michael no catálogo, como padrão do inglês.** Na rodada 5 ele teve nota 4 nos 4 textos, e a Heart teve 3. A
   voz `am_michael` (0,5 MB) entra no download do Kokoro, que passa de 94 para 95 MB. Quem já baixou o Kokoro recebe o
   arquivo quando escolhe a voz (`asset` em `core.ts` baixa o que falta no cache). A Heart continua no catálogo, e quem
   a escolheu continua com ela.
   **Feito (2026-11-24):** `NEURAL_VOICES` e `NEURAL_DEFAULT` em `lib/voices.ts`; testes unitários e o e2e do motor
   (fixture com a voz e "95 MB") atualizados.
2. **Normalizador en** para os erros do espeak en-us no Kokoro. Ele entra antes do espeak, como o `normalizePtBR`.
   O primeiro caso é "$2.5 million", que todas as vozes erraram na rodada 5. Antes de escrever as regras, uma sonda
   mede o que o espeak erra em dinheiro, números, datas, horas e siglas.
   **Feito (2026-11-24):** `lib/neural/normalize-en.ts` (`normalizeEnUS`), ligado em `synth` de `core.ts` para as
   línguas `en`. A sonda (espeak-phonemizer en-us) achou e a regra corrige:
   - dinheiro: "$2.5 million" era "dollar two point five million", "£4.50" era "pound four point five zero"; agora
     "2.5 million dollars", "4 pounds and 50 pence", "1 dollar and 99 cents", "$3bn" e "$40M";
   - títulos com ponto antes de nome ("Dr.", "Mr.", "Ms.", "Mt.", "Lt.", "Gen.", meses abreviados): o ponto virava
     fim de frase, com pausa, e "Ms", "Mt", "Lt" saíam letra a letra; "St." é Saint antes de nome e Street depois;
   - "e.g.", "i.e." e "vs." eram soletrados; "etc." vira "et cetera"; "No. 7" e "#1" viram "number";
   - décadas ("1990s" era "nineteen hundred ninety z") e anos de 1100 a 1999 depois de preposição ou mês ("in 1999"
     era "nineteen hundred ninety nine"; agora "19 99", "19 oh 5"). Número solto ("1500 people") fica como está.
   O espeak já lê bem: horas ("3:30 pm", "9am"), ordinais ("21st"), porcentagem, siglas (NASA, FBI, CEO, GPU, AI),
   "km", "lbs", "COVID-19". Fora do escopo: frações ("1/2" → "one slash two") e datas ISO.
   **Corte de frase:** o `Intl.Segmenter` cortava depois de "Dr.", "Mr.", "Sr.", "Dra." (em pt também): "Dr. " saía
   sozinho, com pausa, e o normalizador não via o nome. `segmentSentences` (`lib/text.ts`) junta a frase que acaba em
   abreviação de título com a seguinte, na mesma linha. "etc." e "Inc." fecham frase e ficam de fora.
   Testes: `tests/unit/normalize-en.test.ts` (regras e o caminho do Kokoro com o alinhamento de palavras) e
   `tests/unit/text.test.ts`.
3. **E2E e banca** pelo caminho do motor.
   **Resultado da rodada 6 (2026-11-24, notas em `bench/out/r6/notas.json`):** os 4 erros marcados foram todos nas
   amostras sem o normalizador ("$2.5", "$3.75", "$2 million", "Dr. Patel", "Dr. Alvarez", "Mrs.", "vs."); com ele,
   nenhum. Michael teve 4 nas 4 amostras e Heart 3 nas 4, como na rodada 5.
   **Banca rodada 6** (página em `bench/escuta-r6/index.html`, 8 amostras às cegas): Michael e
   Heart, com e sem o normalizador, em en4 e no novo en5 (títulos, anos, década, dinheiro, "vs.", "e.g."), cortados em
   frases como o leitor corta. Gerador: `bench/browser/r6.bench.ts`. **E2E (2026-11-24, v0.2.16, no Terminal do
   usuário):** 27 passaram, 1 pulado (o screenshot do README), motor e leitor.

**Fase concluída** na v0.2.16.
