# Fase 16: configurações online com um dono só (2026-12-15)

Segunda decisão vinda do mapa de arquitetura (`docs/mapa-arquitetura.html`, base `427a2f6`), item R2, restrito às
vozes online.

## Contexto

A chave do OpenRouter e o modelo escolhido eram lidos e gravados pelo nome guardado (`openrouterKey`,
`openrouterModel`) em quatro contextos: a página de opções (lia, gravava e removia), o background (lia a chave duas
vezes), a Biblioteca de vozes (lia os dois) e o Leitor (observava a mudança). O modelo padrão também se repetia
(`DEFAULT_ONLINE_MODEL` nas opções, `onlineModel('')` na Biblioteca), assim como a limpeza dos espaços da chave.
Renomear uma chave deixaria as outras para trás sem erro de compilação.

Os ajustes da leitura (pausas, volume, rolagem, realce) ficaram de fora: têm um chamador só (`reader.ts`) e, no
deletion test, um módulo próprio seria quase só repasse ao storage. O A4 do mapa (os padrões desses ajustes na view,
`player.ts`) segue aberto por isso.

## Decisão

- `lib/online/settings.ts` é o único arquivo que conhece os nomes guardados. Expõe `createOnlineSettings(storage)` com
  `read()` (chave sem espaços nas pontas e modelo validado pelo catálogo), `saveKey`, `removeKey` e `setModel`, mais
  `asOnlineSettings` e `onlineSettingsChanged` para quem já tem o que foi lido ou observado.
- O storage chega por porta: `browser.storage.local` nas opções e no background, o storage injetado da Biblioteca.
- O formato do que está guardado não mudou: nenhuma migração de dados.

## Teste

`tests/unit/architecture.test.ts`, no `npx vitest run`: o dono existe e guarda os dois nomes, e nenhum outro `.ts` de
`lib/` ou `entrypoints/` os escreve (falha listando `arquivo:linha`). A regra começou como ratchet com os quatro
arquivos de antes, que saíram um por commit; com a lista vazia, virou regra fixa. Verificado: um `// openrouterKey`
temporário em `lib/card.ts` fez a regra falhar apontando `lib/card.ts:122`. O comportamento do módulo está em
`tests/unit/online-settings.test.ts`.

## Consequências

- Um provedor ou uma configuração online nova entra por `settings.ts`, e os quatro contextos a recebem sem saber o nome
  guardado.
- A Biblioteca faz uma leitura a mais do storage ao carregar as preferências (em paralelo com a outra).
- Os testes podem continuar gravando os nomes direto no storage falso: `tests/` fica fora da regra.
