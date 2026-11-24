# Fase 4 — Kitten 2 mini ao lado do Kokoro

Plano para pôr as vozes do Kitten 2 mini no motor neural sem tirar o Kokoro.

## Status final (2026-11-23)

- **Passos 1 a 5 feitos.** Falta só a validação no Zigzag (manual, na conta do usuário).
- **Na `main`** (merge `d935948`, enviado ao GitHub; a branch `feat/kitten-mini` foi apagada no local e no remoto).
- **Testes:** vitest 560 passando e 3 pulados (os textos com "✕" do fonemizador); e2e do motor neural 9 de 9 depois da última correção; os 17 do leitor passaram na rodada completa anterior a ela (o screenshot do README é pulado). Não houve rodada completa depois da correção, que só mexe em `reader.ts`.
- **No produto:** 4 vozes do Kitten em pt-BR (Beatriz é a padrão), com destaque de palavra, ao lado das 4 do Kokoro. Nos Ajustes, a pessoa escolhe qual modelo baixar (Kitten, 90 MB; Kokoro, 94 MB); o outro continua oferecido, e escolher no seletor uma voz de modelo não baixado também o baixa, com progresso.
- **Em aberto:** "login" saiu errado uma vez no Rafael na banca (o fonema está certo; ver passo 5). Kitten só em pt: es e en continuam só no Kokoro (ver "Decidido para o passo 3").

## Decisão (2026-11-23)

- Na banca da rodada 2, o usuário achou as vozes do Kitten melhores e com áudio de mais qualidade. Os erros marcados nelas vieram do texto, porque o kittenml não normaliza nada em pt.
- Fica o **mini** (int8, 79 MB), não o pico. O **Kokoro continua** como opção.
- Licença: Apache-2.0 (modelo, vozes e arquivos de G2P).

## O que já está medido

- **Runtime.** O ONNX roda no ORT WASM com 1 thread, com o mesmo RTF do Kokoro q8 (1,16 no Node, M4 Pro) e carga em 1 s. Sobre a saída WASM, o Whisper deu WER de 5,2% na Beatriz e de 3,7% no Rafael. O teste está em `bench/browser/` (`run.ts`, `npx vitest run --config bench/browser/vitest.config.ts`).
- **Paridade com o Python.** Alimentado com os mesmos tokens, o WASM produz o mesmo número de amostras e as mesmas durações em 6 dos 12 trechos. Nos outros, uma duração muda por arredondamento do int8. A forma de onda não serve para comparar: o vocoder usa ruído aleatório, e duas execuções no Python já diferem (diferença máxima de 0,38).
- **Interface.** É igual à do Kokoro: `input_ids` int64 [1,T], `style` float32 [1,256], `speed` float32 [1] → `waveform`, `durations` (int64).
- **Vocabulário.** É o do Kokoro (`lib/neural/vocab.ts`, 114 símbolos, mesmos ids) mais 6 símbolos: ʕ 7, ħ 8, ˤ 26, ʑ 27, ʏ 28, ʉ 29.

## Diferenças em relação ao Kokoro (fonte: `kittenml/kittentts2_tiny/`)

| | Kokoro | Kitten mini |
|---|---|---|
| Tokens | `[0] + ids + [0]` | `[0] + ids + [10] + [0]` (10 = "…"); "(" e ")" são tokens (12 e 13) |
| Linha de estilo | `voice[n_tokens - 1]`, sem os pads | `pack[min(len(tok) - 1, 509)]`, com pads e token final |
| Fonemas | espeak `pt-br` sem tie, NFD, dados do `espeak-phonemizer` | espeak `pt-br` com `tie='^'`, `with_stress`, `preserve_punctuation` e o mapa do misaki `EspeakG2P` (versão None): a^ɪ→I, a^ʊ→W, d^z→ʣ, d^ʒ→ʤ, e^ɪ→A, o^ʊ→O, ə^ʊ→Q, s^s→S, t^s→ʦ, t^ʃ→ʧ, ɔ^ɪ→Y; depois tira "^" e "-" e aplica o FOLD do `phonemize_v1`/`v2`; dados do espeak-ng do `espeakng_loader` 0.2.4 |
| Trechos | até 510 tokens | até 350 fonemas (`MAX_PHON`), cortados em fim de frase |
| Pós-processamento | — | corta a pausa inicial (exceto no 1º trecho) e a final pelas durações; fade de 5 ms |
| Vozes pt-BR | pf_dora, pm_alex | Beatriz, Camila, Rafael, Thiago (`voices_pt.npz`; cada uma é float32 [510,256]) |

## Passos (um por vez, cada um verificado)

1. ~~**Fonemizador do Kitten em JS**~~ (feito em 2026-11-23). `lib/neural/kitten.ts` porta o frontend do kittenml (o `phonemizer` com preserve_punctuation e tie, o `EspeakG2P` do misaki, o FOLD e os trechos de 350). `lib/neural/espeak.ts` abre o espeak WASM do `espeak-phonemizer` sem o wrapper do pacote: o modo com tie (`0x02 | 0x80 | 0x361 << 8`) e mais de uma instância. Achados:
   - **Dados do espeak.** O Kitten foi treinado com o espeak-ng do `espeakng_loader` 0.2.4, cujos dados são de outra revisão que os do `espeak-phonemizer` ("muito": mwˈiŋtʊ × mˈũɪ̃tʊ). Com os dados do Python, o WASM dá a mesma saída. `bench/kitten_g2p_ref.py` grava esse pacote (pt_dict, en_dict, tabelas e a voz pt-BR; 900 KB) em `models/kitten-mini/espeak/`.
   - **Binário.** O espeak do WASM é mais novo que o 1.52: põe "ʲ" depois de um i antes de vogal (tirado em `kitten.ts`; o 1.52 nunca o emite em pt) e trata de outro jeito símbolos, emoji e outros alfabetos: lê "✕" como "símbolo dois sete um cinco", descreve o tom de pele e o U+FE0F dos emoji ("coração vermelho"), não troca de língua em α, π, ß.
   - **Aceite.** Tokens idênticos aos do Python em 345 de 348 textos (`tests/unit/kitten.test.ts` contra `models/kitten-mini/g2p.json`): os 6 da banca, `bench/kitten_frases.json` e as linhas dos `.md` do repositório. Os 3 pulados têm "✕".
2. ~~**Normalizador pt-BR ampliado**~~ (feito em 2026-11-23; `lib/neural/normalize.ts`, vale para os dois motores, cada regra conferida nos dois espeaks). Achados e regras:
   - **Números** (10,75%, 0,25, 6.400, 1.578, 2026): os dois espeaks já leem certo. Os erros marcados na banca vieram do Qwen, do Chatterbox e do nano, que não usam espeak. Sem regra.
   - **Siglas.** O espeak novo (Kokoro) soletra quase todas as que precisam; o do Kitten lê como palavra INSS ("ins"), IBGE, TSE, OAB, CEO, IPTU, IPVA, ONG, BNDES, URL e outras. Regra: palavra de 2 a 6 letras ASCII em maiúsculas que não forma sílabas do português vira o nome das letras ("i ene ésse ésse"); até 4 letras, consoante oclusiva não fecha sílaba no meio (IBGE, IPTU). Listas curtas para as que formam sílabas mas se soletram (CEO, OAB, IOF, AGU, UTI, TI, IA, UE) e para AIDS ("áidis"). Numerais romanos ficam com o espeak. ENEM passou de "Ênem" (tônica na primeira, nos dois) a "Enêm".
   - **Estrangeirismos.** ~50 palavras comuns em páginas (iPhone, backend, login, download, site, e-mail, Wi-Fi, WhatsApp...) reescritas em grafia que os dois leem como se fala no Brasil.
   - **Abreviações.** Sr., Sra., Prof., pág., art., tel. (erradas no Kitten), Av., obs., aprox. (erradas nos dois) por extenso, sem o ponto.
   - **Domínios.** O "." de Gov.br e .com.br vira " ponto ": o fonemizador do Kitten o toma por pontuação.
   - **Símbolos.** Os 1.636 caracteres que algum dos dois lê pelo código ("✕" → "símbolo dois sete um cinco") são tirados; a lista (`lib/neural/symbols.ts`) é gerada por `bench/simbolos.ts`, que varre os blocos de símbolos e emoji nos dois espeaks. Emoji com nome continuam lidos pelo nome.
   - `bench/siglas_sonda.ts` mostra como os dois espeaks leem uma lista de palavras.
3. ~~**Motor com dois modelos**~~ (feito em 2026-11-23). O que entrou:
   - `lib/neural/assets.ts` tem `MODELS` (cache, base do HF numa revisão fixa, arquivos e tamanhos) por modelo; `modelOf` decide o modelo pelo prefixo da voz (`kt_` = Kitten). Kitten: `KittenML/kitten-tts-2-mini` na revisão `8e89ae2`, `kitten_tts_2_mini.onnx` (82,7 MB) e `voices_pt.npz` (6,8 MB), cache `kitten-mini-v1`. O Kokoro segue em `kokoro-v1`.
   - Vozes `neural:kt_beatriz|camila|rafael|thiago` (`lib/voices.ts`), padrão em pt. Saíram sem `word` neste passo; o passo 4 o acrescentou.
   - `lib/neural/npz.ts` lê o `.npz` no navegador (zip sem compressão, `.npy` float32): não há `.bin` para hospedar. O `.npz` traz 13 vozes; só as 4 do catálogo são usadas.
   - O pacote de dados do espeak do Kitten (900 KB) foi copiado para `lib/neural/kitten-espeak/` e vai na extensão (`?url`, como o do Kokoro); `bench/kitten_g2p_ref.py` continua sendo o que o gera.
   - `core.ts`: um pool de workers por modelo, `synthKitten` (espeak com tie → `normalizePtBR` → `phonemize` → tokens → estilo → ORT → `finishChunk` e `withGaps` de `kitten.ts`). O worker lê as durações em int64 (Kitten) ou float (Kokoro).
   - O download de "ativar a voz natural" baixa só o modelo da voz padrão do idioma (pt: Kitten, 90 MB; es e en: Kokoro, 94 MB). O tamanho oferecido sai de `downloadBytes(modelForLang(lang))`.
   - **Escolha do modelo (depois da v0.2.14).** No Zigzag, numa página tratada como inglês, só o Kokoro foi baixado e só a Heart apareceu: as outras vozes ficavam em "Mais vozes…". A oferta nos Ajustes passou a ter um botão por modelo ainda não baixado, com o tamanho ("Kitten (português) · 90 MB", "Kokoro (português, espanhol, inglês) · 94 MB"), o padrão do idioma da página primeiro; o outro continua oferecido depois do primeiro download. Baixar um modelo faz da primeira voz dele em cada idioma que cobre a preferida, e a leitura troca para ela se ele tem voz no idioma da página. A lista de vozes continua por idioma da página.
   - **Segundo modelo.** Escolher no seletor uma voz de um modelo não baixado baixa o modelo com o progresso de sempre (`downloadModel` em `reader.ts`) e só então troca; até lá a voz atual segue. Os modelos baixados ficam em `neuralModels` (quem tinha só `neuralModel: 'ready'` conta como Kokoro); a voz inicial só vem de um modelo baixado. Falha do segundo modelo vira aviso no cartão; a do primeiro mantém a oferta com "tentar de novo". O pedido `download` do motor leva o `model`.
   - Testes: `tests/unit/kitten-audio.test.ts` (estilo, corte e fade, silêncio, `.npz` contra os `.bin` do numpy), `tests/unit/kitten-synth.test.ts` (frase de 2 trechos pelo ORT no Node; ~30 s, pulado sem os modelos) e o e2e em `tests/e2e/engine.spec.ts` (download só do Kitten em pt-BR, leitura com Kitten, Kokoro baixado sob demanda). O e2e passou em 2026-11-23, depois de corrigir a troca de voz no fim do download do segundo modelo, que não redesenhava o player.
4. ~~**Destaque de palavra**~~ (feito em 2026-11-23). `prepare` e `wordEvents` em `kitten.ts`:
   - Os trechos e tokens continuam os do kittenml (texto normalizado inteiro); cada palavra do texto original é fonemizada sozinha e alinhada à frase pela distância de edição (`align` do Kokoro), e o índice global é levado ao trecho onde cai. Palavra sem token próprio (o "R" de "R$ 49,90") começa com a seguinte.
   - 600 amostras por quadro, como no Kokoro. O instante desconta a pausa inicial que `finishChunk` corta nos trechos depois do primeiro.
   - **Deslocamento: 3 quadros, como no Kokoro.** A energia não serviu (as pausas internas não chegam a silêncio). Com o Whisper (`bench/browser/lead.bench.ts` grava áudio e instantes previstos de 30 frases; `bench/.venv-mlx/bin/python bench/lead_whisper.py` compara), a mediana de Whisper − previsto deu −4,2 (Beatriz) e −4,0 (Rafael) quadros contra −3,6 no Kokoro, cujo valor é 3: o Kitten fica ~0,5 quadro (12 ms) além, abaixo da resolução.
   - As vozes do Kitten anunciam `word` e voltam ao grupo "destaca cada palavra", no topo; sem preferência salva, a Beatriz é a escolhida em pt.
5. ~~**Banca curta**~~ (feita em 2026-11-23). Kitten com o normalizador contra Kitten sem ele, nos mesmos textos. Depois, validação no Zigzag.
   - Rodada 4 montada em 2026-11-23: `bench/browser/r4.bench.ts` gera, pelo caminho do motor (`prepare`, `finishChunk`, `withGaps`), `kittennorm` (com `normalizePtBR`) e `kittencru` (texto cru), Beatriz e Rafael, nos 6 textos pt de `bench/texts.json`; `build_page.py r4` monta `bench/escuta-r4/index.html` às cegas (24 amostras, chave em `bench/out/r4/key.json`). Notas em `bench/out/r4/notas.json`.
   - **Resultado (2026-11-23).** As notas seguem a voz, não o normalizador: Rafael 4 e Beatriz 3 nos 6 textos, com e sem. Os erros marcados caem de 4 amostras (sem: INSS, iPhone e backend no pt2; R$ 49,90 e 21h30 no pt5, nas duas vozes) para 1 (com: "login" no pt2, só no Rafael). O fonema de "lóguin" sai certo (lˈɔɡin, o mesmo nas duas vozes): o erro é da síntese do Rafael nessa frase, não do texto. O normalizador fica.
   - **Falta a validação no Zigzag**: ler um artigo com o Kitten e com o Kokoro no iframe (o caminho do Zigzag, sem offscreen), conferir o destaque de palavra e o download do segundo modelo.

## Decidido para o passo 3 (2026-11-23)

- **Vozes:** as 4 pt-BR do Kitten (Beatriz, Camila, Rafael, Thiago). Só pt: o fonemizador em JS foi validado em pt; es passaria pelo espeak (validação nova) e en usa outro frontend (misaki, léxico, BART), não portado.
- **Padrão em pt-BR:** Kitten Beatriz. O Kokoro continua escolhível.
- **Download:** por modelo, sob demanda. Ao ativar a voz neural, baixa só o modelo da voz padrão (Kitten: ONNX de 82,7 MB e vozes de 6,8 MB; o pacote de dados do espeak, de 900 KB, acabou indo na extensão); o outro modelo é baixado quando o usuário escolhe uma voz dele, com o mesmo aviso de progresso.
