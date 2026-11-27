# Fase 5 — Kitten 2 mini em inglês

Plano para dar ao inglês as vozes do Kitten 2 mini, ao lado das do Kokoro (hoje só a Heart).

## O que já se sabe (2026-11-23)

- **Mesmo modelo.** O `kitten_tts_2_mini.onnx` que o pt já baixa é multilíngue (16 idiomas, 118 vozes; o inglês é o
  padrão). Para o inglês só falta o `voices_en.npz` (5,7 MB), na mesma revisão `8e89ae2`: 11 vozes, 7 femininas
  (Eleanor, Martha, Serena, Iris, Grace, Edith, Diana) e 4 masculinas (Otis, Vincent, Max, Danny). As descrições são
  de personagem ("Weathered radio journalist", "Cheerful podcast host").
- **O fonemizador é o problema.** O inglês do Kitten não usa espeak (`kittentts2_tiny/frontend/english.py`):
  `tts_norm` (números, dinheiro, datas) → léxico do misaki 0.9.4 (`us_gold.json` 2,9 MB + `us_silver.json` 3,0 MB,
  com o spaCy `en_core_web_sm` escolhendo a pronúncia pela classe gramatical: "read" ɹˈɛd/ɹˈid) → CMUdict no alfabeto
  do misaki (`g2p/cmu_misaki_us.json`, 3,4 MB, 125 mil palavras) → um BART de G2P (`g2p/g2p_bart_en_us`, 3 MB) para o
  resto. Depois, o FOLD do `phonemize_v1` e o `fold_extra` do v2. No treino, o espeak era o último recurso, no lugar
  do CMUdict e do BART.
- **A referência erra também.** O `tts_norm` lê "$2.5 million" como "two dollars and fifty cents million".
- O Kokoro em inglês, no motor, usa o espeak en-us cru (`getPhonemes`), não o misaki com que foi treinado.

## Passos (um por vez, cada um verificado)

1. **Banca de escuta, rodada 5** (feita em 2026-11-24; notas em `bench/out/r5/notas.json`). **Empate: não vale
   portar.** Médias de 1 a 5, por voz nos 4 textos: Kokoro Michael 4,00; Kitten Grace 3,50; Kitten Danny, Vincent e
   Martha 3,25; Kokoro Heart e Bella 3,00. Por motor: Kitten 3,31 e Kokoro 3,33. O Kitten no melhor caso (o
   fonemizador de referência) não passa do Kokoro, e o porte custaria 1,4 MB de léxico e a lógica do misaki em JS.
   A melhor voz é a Michael, do Kokoro, que já baixamos. Todas as 7 erraram "$2.5 million" no en4 (Kitten pelo
   `tts_norm`, Kokoro pelo espeak): um normalizador en serve ao Kokoro do mesmo jeito. O Kitten no melhor caso (o fonemizador de referência em Python) com
   Martha, Grace, Vincent e Danny, contra o Kokoro pelo caminho do motor com Heart, Bella e Michael, nos textos en de
   `bench/texts.json` (en1 a en4). Decide se vale portar o fonemizador. Arquivos: `bench/gen5.py`,
   `bench/browser/r5.bench.ts`, `build_page.py r5`.
2. **Fonemizador em JS: medir antes de portar.** Referência: o `EnglishG2P` do kittenml num corpus en. Candidatos:
   (a) espeak en-us pelo caminho com tie do Kitten mais o mapa do `EspeakFallback` en do misaki (sem download novo;
   falta a voz en-US no pacote de dados do espeak do Kitten); (b) léxico do misaki (gold e silver, pronúncia padrão
   sem o spaCy) com o espeak para o resto; (c) o CMUdict do repositório com o espeak para o resto. Medida: tokens
   idênticos por palavra. Se o melhor ficar longe, uma banca com ele.
   **Feito (2026-11-23).** Corpus: `bench/g2p_en_corpus.py` (10 verbetes da Wikipédia, o primeiro conto do Sherlock
   Holmes pelo espelho do Gutenberg, en1 a en4: 624 frases, 12.975 palavras; 295 caem no fallback do ref). Medida:
   `bench/g2p_en_medida.py` (em Python, 3 s), todos com o mesmo texto já passado pelo `tts_norm` e a mesma saída
   (FOLD, vocab v1, `fold_extra`). O treino fonemizou com misaki + spaCy + `EspeakFallback`
   (`phonemize_v1.get_g2p('en')`); o runtime troca só o fallback (CMUdict e BART). Entra como controle (t).

   | candidato | frases iguais | palavras iguais | erro de fonemas |
   |---|---|---|---|
   | t: o do treino (misaki + spaCy + espeak) | 80,8% | 98,43% | 1,33% |
   | (b) misaki sem o tagger do spaCy + espeak | 62,7% | 98,00% | 1,47% |
   | (c) CMUdict + espeak | 0,0% | 55,14% | 11,81% |
   | (a) espeak na frase + mapa E2M | 0,5% | 62,27% | 11,49% |

   - **(b) ganha, e fica perto do treino.** O (b) usa o tokenizador do spaCy só com regras (`spacy.blank('en')`) e
     um etiquetador de regras: pontuação, "a"/"an"/"the" artigo, "I" pronome, "in" preposição, hífen dentro da
     palavra, siglas e números. Sem tag nenhuma, o misaki perde a pontuação e lê "a" como a letra; sem as tags de
     "in" e do hífen, acentua todo "in" e separa "twenty-three", e fica em 93,9%.
     Sem a classe gramatical, o (b) perde só 0,4 ponto para o t, nos homógrafos ("that", "use", "content", "live",
     "Red"). O resto da diferença para o ref é o fallback: nomes ("Naismith", "Armstrong", "Skłodowska") que o
     espeak lê de um jeito e o CMUdict ou o BART de outro, e esses são do mesmo jeito do treino.
   - **(a) e (c) ficam longe**, nas palavras funcionais: o léxico do misaki reduz e tira o acento de "of", "and",
     "a", "to", "is" e "was", e escolhe "ði"/"ðə" pela vogal seguinte; o CMUdict e o espeak não. O Kitten aprendeu
     com o léxico do misaki.
   - **Custo do (b):** os léxicos `us_gold.json` e `us_silver.json` (6,1 MB; 1,4 MB com gzip) no download, a lógica
     do `misaki/en.py` em JS (sufixos -s/-ed/-ing, acento, siglas, contexto de "the" e "to"), as regras do
     tokenizador do spaCy em inglês (contrações) e a voz `lang/gmw/en-US` (257 bytes) no pacote do espeak do Kitten,
     que já tem o `en_dict`. Para comparar: CMUdict 0,83 MB e BART 2,8 MB com gzip.
   - **Ressalvas:** a medida é em Python. O porte em JS precisa de um teste próprio contra este Python (como o
     `g2p.json` da fase 4), e o espeak do navegador é o WASM com os dados do 0.2.4. O `tts_norm` foi aplicado igual
     para todos: o normalizador é o passo 3.
   - **Sem banca para este passo:** o melhor ficou perto do treino. A decisão de portar ainda depende das notas da
     rodada 5 (passo 1).
3. **Normalizador en** (números, dinheiro, datas, siglas), no lugar do `tts_norm`.
4. **Motor e catálogo:** vozes `kt_` en, `voices_en.npz` no download do Kitten, padrão por idioma.
5. **E2E e banca final** pelo caminho do motor.

**Passos 3 a 5 suspensos** pelo resultado do passo 1: o Kitten não fica à frente do Kokoro em inglês. A medida do
passo 2 continua válida se o assunto voltar (por exemplo, com outra versão do Kitten).

## Retomada (2026-11-27): Grace e Vincent na extensão

Banca 15, um ouvinte, em pares, com o Kitten pelo caminho do produto: o espeak en-us do pacote com o mapa do
`EspeakFallback` do misaki (o candidato (a), com o mapa certo) e o normalizador en.

| Comparação (12 pares cada) | Resultado |
|---|---|
| espeak × fonemas de referência | 7 × 0, 5 iguais (p = 0,016); sem en4 e en5, em que o normalizador também difere, 3 × 0 |
| Kitten pelo espeak × Michael (Kokoro) | 11 × 1 (p = 0,006) |

O espeak basta: o porte do léxico do misaki não é preciso. Entraram `kt_grace` e `kt_vincent` (en-US), com o
`voices_en.npz` no download do Kitten (60 MB) e a voz `lang/gmw/en-US` no pacote do espeak. Em seguida, a Grace passou a
ser a voz padrão do inglês (era a Michael), e o Kitten, o primeiro modelo oferecido em páginas em inglês. A regra da
biblioteca de vozes não mudou: baixar um modelo faz da primeira voz dele em cada idioma a preferida, então quem baixa o
Kokoro depois passa a ouvir inglês com a Michael. Gerador: `bench/gen15.py` e `bench/browser/r15.bench.ts`.
