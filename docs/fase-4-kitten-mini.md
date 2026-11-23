# Fase 4 — Kitten 2 mini ao lado do Kokoro

Plano para pôr as vozes do Kitten 2 mini no motor neural sem tirar o Kokoro. Estado em 2026-11-23.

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
| Tokens | `[0] + ids + [0]` | `[0] + ids + [10] + [0]` (10 = "…"); "(" e ")" viram "," |
| Linha de estilo | `voice[n_tokens - 1]`, sem os pads | `pack[min(len(tok) - 1, 509)]`, com pads e token final |
| Fonemas | espeak `pt-br` sem tie, NFD | espeak `pt-br` com `tie='^'`, `with_stress`, `preserve_punctuation` e o mapa do misaki `EspeakG2P` (versão None): a^ɪ→I, a^ʊ→W, d^z→ʣ, d^ʒ→ʤ, e^ɪ→A, o^ʊ→O, ə^ʊ→Q, s^s→S, t^s→ʦ, t^ʃ→ʧ, ɔ^ɪ→Y; depois tira "^" e "-" e aplica o FOLD do `phonemize_v1`/`v2` |
| Trechos | até 510 tokens | até 350 fonemas (`MAX_PHON`), cortados em fim de frase |
| Pós-processamento | — | corta a pausa inicial (exceto no 1º trecho) e a final pelas durações; fade de 5 ms |
| Vozes pt-BR | pf_dora, pm_alex | Beatriz, Camila, Rafael, Thiago (`voices_pt.npz`; cada uma é float32 [510,256]) |

## Passos (um por vez, cada um verificado)

1. **Fonemizador do Kitten em JS** (`lib/neural/kitten.ts`). Primeiro, confira se o `espeak-phonemizer` devolve o tie ("^"). Se não devolver, os ditongos e as africadas do mapa precisam de outra estratégia. Aceite: tokens idênticos aos do Python (`bench/kitten_ref.py` grava `models/kitten-mini/ref.json`) nos 6 textos pt da banca e numa amostra maior de frases.
2. **Normalizador pt-BR ampliado** (`lib/neural/normalize.ts`, vale para os dois motores). Faltam: siglas (INSS, TI, Gov.br), estrangeirismos (iPhone, backend, login) e números (10,75%, 0,25, 6.400, 1.578). Hoje ele só trata R$, horas e 4 siglas. Testes em `tests/unit/neural-normalize.test.ts`.
3. **Motor com dois modelos.** O `core.ts` ganha a escolha do modelo pela voz. O download passa a ser por modelo (Kitten: ONNX de 79 MB, de uma revisão fixa do HF `KittenML/kitten-tts-2-mini`, mais as vozes). As vozes do `.npz` precisam virar `.bin`, ou o `.npz` precisa ser lido no navegador. As vozes entram em `NEURAL_VOICES`; o prefixo e os ids ainda estão por definir.
4. **Destaque de palavra.** `wordEvents` com as durações do Kitten: confira quantas amostras por quadro saem e o deslocamento inicial, que no Kokoro é `LEAD_FRAMES`.
5. **Banca curta.** Kitten com o normalizador contra Kitten sem ele, nos mesmos textos. Depois, validação no Zigzag.

## Em aberto

- Quais vozes do Kitten entram (pt, es, en) e qual vira o padrão em cada idioma.
- Se o download do Kitten é separado do do Kokoro, ou se um dos dois é baixado sob demanda ao escolher a voz.
