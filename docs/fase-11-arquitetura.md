# Fase 11 — Arquitetura: segunda rodada

Segunda revisão com `/improve-codebase-architecture`, depois da fase 10 (v0.2.20). Este documento registra as decisões
das rodadas de perguntas, todas aceitas, para a implementação começar numa sessão nova.

## Processo

- **Ordem:** #1 → #2 → #3 → #4 → #5 → limpeza.
- **Por candidato:** um branch e testes primeiro. `npx tsc --noEmit`, `npx vitest run` e `npm run build` passando. A pessoa roda `npm run test:e2e` no próprio terminal, porque o Chromium do Playwright aborta na sessão do Claude Code. Depois, merge `--no-ff` em `main`.
- **Push e remoção do branch:** só quando a pessoa pedir.
- **Documentação:** ao fim de cada candidato, este arquivo ganha o status e o `PRODUCT.md` a contagem de testes. `CLAUDE.md` e `bench/` ficam fora dos commits.
- **Hipóteses** (marcadas abaixo): só viram mudança de comportamento se um teste reproduzir o problema antes. Se não reproduzir, fica só a refatoração, e isso é registrado aqui.

## Status

| # | Candidato | Branch | Status |
|---|---|---|---|
| 1 | Cartão | `refactor/cartao` | feito (27 e2e passando) |
| 2 | Escolha de voz na Biblioteca | `refactor/escolha-voz` | feito (27 e2e passando) |
| 3 | Relay do offscreen | `refactor/relay-offscreen` | feito (27 e2e passando) |
| 4 | Voz do sistema | `refactor/voz-sistema` | feito (27 e2e passando) |
| 5 | Motor: montagem × lógica | `refactor/motor` | feito (27 e2e passando) |
| 6 | Limpeza (itens pequenos) | `refactor/limpeza` | feito (27 e2e passando) |

Ponto de partida: 990 testes unitários (21 pulados quando falta o modelo ONNX local) e 27 e2e (1 pulado: screenshot).

## 1. Cartão

O Cartão é a mensagem sob a Pílula. Hoje ela é decidida em três lugares: `st.error` e `st.notice` no Leitor, o `render()` e o `player.update()`. O player ainda deduz o tipo da mensagem por combinação de flags.

- **Módulo:** `lib/card.ts` com `createCard`, sem DOM.
- **O que decide:** só a mensagem do cartão (qual é, o tipo erro/aviso/info e a ação). O player continua fazendo a pílula, o anel e os anúncios para leitor de tela a partir dela.
- **Dica do ⌥-clique:** fica no player. Ela só aparece quando o Cartão devolve mensagem nula.
- **Saída:** um tipo com dados, como `{ kind: 'fallback', voice }`. O player traduz com `t()`. O nome da voz de reserva chega já formatado pelo Leitor.
- **Entradas:** o Cartão tem estado próprio e recebe eventos nomeados pelo que aconteceu: `noVoices`, `voicesFound`, `nothingSelected`, `textLoaded`, `played`, `downloadFailed(first)`, `fellBack(voz)`, `voiceChosen`, `dismissed`, `closed`. O erro de fala e o resumo do fim ele lê da Narração, sem copiá-los.
- **Regras de limpeza:** as de hoje, escritas num lugar só.

  | Mensagem | Aparece quando | Some quando |
  |---|---|---|
  | sem vozes (erro, "tentar de novo") | lista de vozes vazia | as vozes aparecem |
  | nada selecionado (erro, "ler a página") | "Ler seleção" sem texto | texto novo, play |
  | 1º download falhou (erro) | falha sem modelo baixado | texto novo, play, a fala volta |
  | download falhou (aviso) | falha com outro modelo já baixado | dispensar, voz escolhida, texto novo, fechar |
  | troca para voz do sistema (aviso) | a voz natural falhou | dispensar, voz escolhida, texto novo, fechar |
  | erro de fala | vem da Narração | regra da Narração |

- **Correção:** a ação passa a sair do tipo da mensagem, e "ler a página" só aparece em "nada selecionado". Isso corrige o provável bug do `canReadPage` (`reader.ts:344`): "Ler seleção" sem texto e, depois, falha no 1º download mostravam "Ler a página" sob o erro de download. Um teste o reproduz primeiro.
- **Glossário:** entram **Cartão** e **Pílula** no `GLOSSARY.md`.
- **Testes:** unitários em Node para a tabela, a precedência (erro › aviso › resumo › vazio) e o bug. Os e2e do cartão e da dica ficam.
- **Resultado:** `lib/card.ts` e 14 testes em `tests/unit/card.test.ts` (1004 unitários). O bug do `canReadPage` foi
  reproduzido no teste antes do módulo existir e está corrigido. O `PlayerState` troca `error`, `notice`, `summary`,
  `canRetry` e `canReadPage` por `card`. No estado do e2e, `error` e `notice` passam a trazer o tipo da mensagem em vez
  do texto. Pela tabela, duas bordas mudam: "nada selecionado" durante uma leitura não some mais na frase seguinte
  (só com texto novo ou play), e "sem vozes" continua no cartão enquanto o "tentar de novo" recarrega.

## 2. Escolha de voz na Biblioteca de vozes

Os dois caminhos de download (pelo seletor e pela oferta) e a troca para a voz do sistema hoje são encadeados no Leitor.

- **Novos métodos da Biblioteca:** `choose(voz, restart)` e `adoptOffer(model)` fazem a sequência inteira. Baixam se faltar o modelo, trocam a voz pela Narração (port `setVoice`) e lembram a escolha.
- **Retorno:** `'switched' | 'unchanged' | 'busy' | 'failed' | 'failed-first'`. O Leitor converte esse resultado em evento do Cartão (`voiceChosen`, `downloadFailed(first)`) e redesenha. A Biblioteca não conhece o Cartão.
- **Criação:** a Biblioteca nasce junto com a Narração e lê o idioma por um getter, `lang: () => lang`. As chaves de preferência passam a ser calculadas no `loadPrefs`. Com isso somem o `let useSystemVoice` e os `library!`.
- **Voz de reserva:** `library.fallback(vozAtual)` devolve a voz, a Narração a aplica e o Leitor manda o nome dela ao Cartão.
- **"Um download por vez":** continua nos dois lugares. O motor natural protege o único slot pendente que tem; a Biblioteca decide o que a interface mostra.
- **Testes:** unitários para `choose` (já baixado, precisa baixar, ocupado, falha com e sem modelo anterior) e para `adoptOffer`, com uma Narração falsa. O e2e "escolher uma voz do outro modelo…" continua como smoke.
- **Resultado:** 10 testes novos (1014 unitários). `systemFallback` virou `fallback`; a Narração já aplicava a voz
  devolvida, e o Leitor deixou de chamar `setVoice` de novo. Sem download, `choose` troca a voz antes da primeira
  espera, e o seletor mostra a voz nova na hora, como antes. `remember`, `download`, `adopt` e `needsDownload`
  continuam públicos (têm testes), mas o Leitor não os usa mais. Fica para a limpeza decidir se saem da interface.

## 3. Relay do offscreen

No Chrome, o caminho até o Motor está espalhado em três contextos: `engine-link.ts`, `background.ts` e `offscreen/main.ts`.

- **Módulo:** `lib/offscreen-relay.ts`, com as três pontas.

  | Função | Onde roda | O que leva |
  |---|---|---|
  | `offscreenLink(bus)` | Leitor | sai de `engine-link.ts` |
  | `relayInBackground(bus, ensureOffscreen)` | background | casos `engine`, `engine-reset`, `offscreen-out` |
  | `serveInOffscreen(bus, createEngineHost)` | offscreen | hosts por aba, `drop`, `trace` do e2e |

- **Ports:** o bus (`send`, `onMessage`, `toTab`) e `ensureOffscreen` (`chrome.offscreen` + `getContexts`). Os entrypoints ficam com uma linha cada.
- **Comportamento:** nenhum muda. A pendência da fase 3 (download esperando para sempre se o offscreen fechar) fica registrada. Talvez nem aconteça mais com o motivo `WORKERS`, o que não foi verificado. Um prazo de inatividade é uma decisão separada.
- **Testes:** unitários com bus em memória: rota por aba, `drop` quando a aba fecha ou navega, `{ error }` quando o offscreen não abre, e duas abas sem cruzar eventos. Os e2e do offscreen ficam.
- **Resultado:** `lib/offscreen-relay.ts` e 18 testes novos em `tests/unit/offscreen-relay.test.ts` (1032 unitários), com
  um navegador em memória que entrega como o `runtime`: cópia da mensagem, primeira resposta vence, rejeita sem receptor.
  Nada mudou de comportamento. Três diferenças em relação ao plano:
  - `relayInBackground` devolve `{ drop, trace }`: o background chama `relay.drop(tabId)` quando a aba fecha ou navega e
    `relay.trace()` no e2e, e deixou de montar mensagens do offscreen.
  - `serveInOffscreen` ganhou um 3º parâmetro, `trace`, que o entrypoint só passa no modo e2e. O módulo não lê
    `import.meta.env`.
  - O `Bus` real fica em `lib/browser-bus.ts` (`browserBus`), para o módulo do relay não importar o `wxt/browser`.
    `ensureOffscreen` continua no `background.ts`, que é onde está o `chrome.offscreen`.
  A pendência da fase 3 (download esperando para sempre se o offscreen fechar) segue como estava, sem teste.

## 4. Voz do sistema

`createTtsEngine` só repassa as chamadas. O conhecimento real está no `background.ts`, sem testes.

- **Módulo:** `entrypoints/background/system-voice.ts`, com `createSystemVoice({ tts, toTab })`.
  - **Métodos:** `voices()` (espera até 3 s pela lista no macOS), `speak(tabId, req)`, `pause(tabId)`, `resume(tabId)`, `stop(tabId)` e `tabGone(tabId)`.
  - **Dentro:** o contorno da fila depois da pausa (`ttsPaused`) e qual aba é a dona da fala.
  - **Ports:** `chrome.tts` é um adapter e um tts falso é o outro.
- **Background:** fica só com a composição (injeção do leitor, menus, relay e Voz do sistema).
- **Hipótese, testar antes:** duas abas com a voz do sistema se interrompem em ciclo, porque o `interrupted` não é tratado e o vigia da Narração recomeça a frase. Se o teste com o tts falso confirmar:
  - pausar, retomar e parar só agem se o pedido vier da aba dona da fala;
  - a aba que perde a voz recebe `interrupted` com o id da frase atual, e a Narração trata isso como pausa (o play recomeça a frase). Vale também se outra extensão usar o tts.
  - A mudança na Narração vem com testes próprios.
- **Resultado:** `entrypoints/background/system-voice.ts`, com 17 testes em `tests/unit/system-voice.test.ts` e 4 na
  Narração (1053 unitários). O `background.ts` virou `entrypoints/background/index.ts`. O adapter `chromeTts` fica
  junto do módulo e converte eventos e vozes, e o `tts` falso imita o Chromium: a fala nova interrompe a atual, mas
  durante a pausa só entra na fila.
  - **Hipótese confirmada.** O teste com a Narração real em duas abas reproduziu o ciclo antes da correção: em 60 s, 10
    falas alternando A, B, A, B, e 4 travamentos contados em cada aba. Os 5 testes da hipótese e 3 dos 4 da Narração
    ficaram vermelhos sem a correção.
  - **Correção:** pausar, retomar e parar só valem para a aba dona da fala. Na Narração, `interrupted` da frase atual
    vira pausa sem chamar o motor, e o play recomeça a frase (reusa o `pendingNext`). O `interrupted` já chegava à aba
    com o id certo, porque o Chromium o manda para a fala interrompida; a Voz do sistema não precisou criá-lo.
  - **Pequena diferença sem efeito:** quando um evento do tts não chega à aba, a Voz do sistema para a fala dela, mas
    não manda mais o `drop` ao offscreen. O `drop` já vem do `tabs.onRemoved` e do `tabs.onUpdated` da mesma aba.
  - **Fica de fora:** se outra extensão toma o tts e a pessoa fecha o leitor da aba que era a dona, o `stop` ainda
    para a fala da outra extensão, porque a dona só muda quando uma aba fala. Não há teste com o `chrome.tts` real nem
    com duas abas no e2e.

## 5. Motor: montagem × lógica

`core.ts` mistura singletons criados na importação com o pool de workers, o progresso do download e a rota. Nada disso pode ser testado em Node.

- **`worker-pool.ts`:** `createWorkerPool({ spawn, size, threads })`, com fila, primeiro worker livre e falha. `spawn` devolve um `WorkerLike` (o real ou um falso).
- **`core.ts`:** vira `createMotor({ models, cache, step })`, com `synth`, `download` (progresso total de 1% em 1%) e `createEngineHost`. É testável com modelos e cache falsos.
- **`motor.ts`:** monta o motor real (assets `?url`, `Worker`, `caches`) e exporta o que os entrypoints usam hoje (`createEngineHost`, `synth`, `trace`, `step`). Os entrypoints não mudam.
- **Hipótese, testar antes:** depois do init, o `onerror` do worker ainda é o `reject` do init, que já foi resolvido (`core.ts:54`). Um worker que cai deixaria as frases dele esperando o prazo de 60 s. Se o teste com worker falso confirmar:
  - o worker que cai rejeita na hora as frases dele;
  - o pool é descartado;
  - a Narração cai para a voz do sistema em segundos, e a próxima voz natural abre um pool novo.
- **Resultado:** 17 testes novos, 10 em `tests/unit/worker-pool.test.ts` e 7 em `tests/unit/motor.test.ts` (1070
  unitários). Os entrypoints só trocaram o import de `core` por `motor`. O worker continua saindo com o mesmo hash no
  build. Duas diferenças em relação ao plano:
  - `createWorkerPool` recebe também `model`, o ONNX que vai no `init`.
  - O `WorkerLike` ganhou `terminate`.
  - **Hipótese confirmada.** Com um worker falso, o trecho do worker que cai depois do init ficava pendente para
    sempre. Os 2 testes que reproduzem o problema ficaram vermelhos antes da correção.
  - **Correção:** depois do init, o `onerror` descarta o pool inteiro. Os workers são encerrados, e os trechos em
    andamento, na fila e os seguintes rejeitam na hora. `reopening` (em `worker-pool.ts`, no lugar do `retrying` em
    `motor.ts`) abre um pool novo na próxima frase depois de uma quebra ou de uma abertura que falhou. O resto da
    cadeia já tinha teste: a rejeição vira evento `error` no playback, e a Narração cai para a voz do sistema.
  - **Sem teste no navegador:** nenhum e2e derruba um worker de verdade.

## 6. Limpeza

- `modelOfVoice(voiceName)` no Catálogo de modelos, no lugar dos `slice(NEURAL_PREFIX.length)` espalhados (`voice-library`, `reader`, `neural-engine`, `voices`, regex em `core`).
- `finish()` no Kitten juntando `finishChunk` e `wordEvents`. Antes, um teste da borda do trecho curto: o `keep` de `finishChunk` pula o corte, mas `wordEvents` subtrai sempre.
- `DownloadState` sai de `player.ts` e vai para a Biblioteca de vozes; o domínio deixa de importar da interface.
- `messages.ts` usa `ModelId`, e `SpeakArgs` (`playback.ts`) passa a derivar de `EngineRequest`.
- **Fica como está:** as métricas de e2e na Narração (`wordEvents`, `latencyMs`, `stalls`), porque o e2e precisa delas.
- **Resultado:** 1 teste novo (1071 unitários).
  - **Kitten.** O teste da borda ficou vermelho antes da mudança. Num trecho curto demais para o corte, as palavras
    saíam adiantadas (`[0, 4]` quadros em vez de `[7, 13]`). Agora `cutOf` decide o corte num lugar só, e `finish()`
    devolve o áudio e as palavras com o mesmo corte. `wordEvents` saiu, e os testes dele passaram para `finish()`.
    `finishChunk` continua exportado, só com o áudio, porque quatro benches em `bench/browser` o usam e `bench/` fica
    fora dos commits.
  - **`modelOfVoice`.** Entrou no lugar dos dois `slice` da `voice-library` e dentro do próprio catálogo
    (`modelForLang`, `voicesOf` e a lista de arquivos do Kokoro). O `reader` e o `voices` já não tinham `slice` depois
    do #2. Dois ficaram como estavam, porque não procuram o modelo:
    - o `slice` do `neural-engine`, que monta o id da voz que vai ao motor;
    - a regex do `core`, que valida esse id.
  - **`DownloadState`.** Foi para a `voice-library`. Agora o `player` importa o tipo da Biblioteca, e não o contrário.
  - **Tipos.** `messages.ts` usa `ModelId`, e `SpeakArgs` virou
    `Omit<Extract<EngineRequest, { type: 'speak' }>, 'to' | 'type'>`.
  - **Pendência do #2:** `remember`, `download`, `adopt` e `needsDownload` continuam públicos. Os testes da Biblioteca
    os usam em 15 lugares, e tirá-los da interface é uma mudança só de forma. Fica para quando alguém precisar mexer
    nesses testes.

## Não mexer

Já são deep: `narration`, `playback`, `neural-engine`, `voice-library` (fora o #2), `model-cache`, `lib/neural/kokoro` e `kitten`, os normalizadores, `text`, `voices`, `catalog`, `models/*` e o interior do player (DOM e acessibilidade atrás de `update()`).

A "Página lida" (#6 do relatório, Speculative) ficou fora: testá-la exigiria happy-dom ou jsdom, e há pouca evidência de bug.
