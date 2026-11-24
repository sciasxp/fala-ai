# Fase 10 — Arquitetura: modelo de voz natural e narração

Refatoração guiada por `/improve-codebase-architecture`. Dois candidatos escolhidos; comportamento do usuário inalterado.

## Status

| Candidato | Branch | Status |
|---|---|---|
| 1. Modelo de voz natural | `refactor/modelo-voz-natural` | Concluído; e2e 27 passou, 1 pulado (screenshot) |
| 2. Narração | `refactor/narracao` | Concluído; e2e 27 passou, 1 pulado (screenshot) |

Ambos entraram em `main` com merge `--no-ff` (`d8303b7`, `d3c4786`). Testes: 990 unitários (21 pulados quando o modelo ONNX não está em `bench/models/`).

## 1. Modelo de voz natural

- `lib/neural/catalog.ts` (antes `assets.ts`): modelos, arquivos, tamanhos, vozes, padrão por idioma, prefixos `neural:` e `kt_`. Dependência: `voices → catalog`.
- `entrypoints/engine/models/`: `model.ts` (contrato: `synth` e `prepare` por idioma, `SynthChunk` com taxa de amostragem própria), `kokoro.ts`, `kitten.ts`.
- `core.ts` só roteia; `playback.ts` não depende mais do Kokoro.
- Desvios do desenho: uma porta extra de espeak (o carregador usa `?url` no navegador e caminho local no Node) e `onnxruntime-web` no lugar de `/wasm` nos testes.

## 2. Narração

- `lib/narration.ts`: frases, pausa, retomada, pulo, velocidade, voz, vigia de travamento, fallback da voz natural e tempo restante. Sem DOM.
- Saída em três sinais: frase atual, palavra e estado. O erro de fala é o código `'speech'`; o texto é traduzido pelo leitor.
- `lib/reader.ts` (628 → 431 linhas): página, destaque, vozes, downloads, avisos.
- `lib/speech-engine.ts`: o adaptador do sistema registra o próprio listener de `speech-event`.
- Testes: `tests/unit/narration.test.ts` (28, com timers falsos). O e2e "pausa: eventos atrasados…" saiu e virou unitário.

## Pendências

- Nenhuma no código. Mudança de comportamento possível: erros da página (como falha no download da voz natural) são limpos quando a fala volta, agora pelo `onChange` do leitor.

## 3. Perfil de idioma (escopo reduzido)

- Só um teste de concordância: `tests/unit/abbreviations-agree.test.ts`. Toda abreviação de título que o normalizador pt/en expande segura a frase no divisor (`TITLE_END` em `lib/text.ts`). Abreviações que vêm antes de número ficam de fora.
- Para isso, `ABBREVIATIONS` (pt) e `TITLES` (en) foram exportadas. Comportamento inalterado.
- Verificado: tirar "Lt" e "Srta" do divisor faz o teste falhar.
- Não feito: módulo por idioma. Não há idioma novo no plano (Fase 7 suspensa).

## 4. Ligação com o motor natural

- `lib/neural-engine.ts`: fala, controles, download e descarte do motor natural, sobre uma `EngineLink` (`open(receive)`, `close()`). Um download por vez passa a ser garantido aqui (o segundo rejeita).
- `lib/engine-link.ts`: `iframeLink()` (Zigzag, prazo de 15 s), `offscreenLink()` (Chrome, pelo background) e `browserLink()`, que pergunta ao background qual usar.
- `lib/speech-engine.ts` ficou com o tipo `SpeechEngine` e o adaptador do sistema.
- Testes: `tests/unit/neural-engine.test.ts` (13, com ligação em memória). E2e: 27 passou, 1 pulado (screenshot).
- Desvio do relatório: a ligação de teste é falsa, sem `createEngineHost` real; o host já tem testes próprios.

## 5. Biblioteca de vozes

- `lib/voice-library.ts`: lista de vozes e voz inicial (nunca de modelo ainda não baixado), o que lembrar (idioma ou site), migração `neuralModel` → `neuralModels`, download (fase, progresso, um por vez), padrões depois do download, voz de reserva do sistema e ofertas. Storage, vozes do sistema e download entram injetados.
- `lib/reader.ts` (431 → 372 linhas): monta a biblioteca, decide erro ou aviso no cartão e redesenha.
- Testes: `tests/unit/voice-library.test.ts` (18, com storage e download falsos). E2e: 27 passou, 1 pulado (screenshot).
- Os dois e2e dos Ajustes ficaram; o relatório sugeria trocá-los por unit, mas isso não foi combinado.

## 6. Cache de modelos

- `entrypoints/engine/model-cache.ts`: `store`, `asset` e `prune` fora do `core.ts`, com Cache Storage e `fetch` injetados.
- Correção: quem pede um arquivo que já está baixando (a segunda aba no offscreen) recebe os bytes já recebidos e os seguintes; antes a barra dela ficava parada até o fim do arquivo.
- `prune` apaga pela URL em vez do `Request` (mesmo efeito).
- Testes: `tests/unit/model-cache.test.ts` (5, com cache e fetch em memória). Sem a correção, o teste das duas abas falha. E2e: 27 passou, 1 pulado (screenshot).
