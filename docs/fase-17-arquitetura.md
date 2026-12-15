# Fase 17: seguir a frase lida com um dono só (2026-12-15)

Terceira decisão vinda do mapa de arquitetura (`docs/mapa-arquitetura.html`, base `427a2f6`), item R1.

## Contexto

A fase 15 deixou o R1 de fora: a regra tinha mudado em três commits, teria um único chamador e o caminho principal já
tinha e2e (`tests/e2e/reader.spec.ts:296`). A releitura em `1f10060` mostrou onde está a mudança:

- A decisão de seguir ou soltar (`following`, `gesture`, `scrolled`) nasceu em `40961c7` e nunca mais mudou.
- O que mudou está no `scrollToRange`: `96d9866` pôs a condição do ajuste de rolagem, e `dbd0b8b` o ramo dos Ajustes
  abertos (o quarto commit nele, contando `e26f8b8`).
- O e2e cobria rolar a página soltar a leitura, a próxima frase e o play voltarem a seguir, e o painel dos Ajustes
  cedendo com a rolagem ligada (`:557`). Sem teste: a janela de 500 ms, o gesto dentro do player, voltar a seguir
  quando a frase reaparece, a rolagem desligada e a página solta com os Ajustes abertos.

Deletion test. Só o estado (≈14 linhas, 3 transições, um commit de histórico) não passa: o que mudou ficaria no
`reader.ts`. Estado mais a decisão do `scrollToRange` passa: apagar o módulo devolve ao Leitor o estado, a janela de
500 ms, o voltar a seguir e os três ramos (rolar, ceder o painel, nada).

## Decisão

- `lib/follow.ts`: `createFollow(now)` com `resume()`, `gesture()`, `scrolled()` e `move(medidas)`. O `move` devolve
  `{ kind: 'scroll', scroll }`, `{ kind: 'fit', scroll, bottom }` ou `null`, sobre `needsScroll` e `clearSentence` de
  `lib/viewport.ts`. Está no núcleo: sem DOM, com o relógio injetado.
- `lib/reader.ts` mede (linhas, topo, área do player, Ajustes abertos, altura da janela, folga da página), decide de
  quem é o gesto (fora do player) e aplica (`scrollBy`, `fitSettings`, `matchMedia`). De 440 para 422 linhas.
- O comportamento não mudou. Duas diferenças sem efeito: o topo da frase e a folga da página são lidos a cada frase
  (duas leituras de layout a mais), e o `scrollBy` de 0 pixel não é chamado.

## Teste

- `tests/unit/follow.test.ts` (16): seguir, a janela de meio segundo (499 ms solta, 500 ms não), `resume`, voltar a
  seguir, rolagem desligada e os Ajustes abertos (painel cobrindo, rolagem desligada, página solta, folga da página).
  Verificado com cinco mutações em `follow.ts` (`<=` na janela, `resume` sem zerar o gesto, painel rolando sem seguir,
  sem voltar a seguir, rolagem desligada ignorada): cada uma falha pelo menos um teste.
- `tests/unit/architecture.test.ts`: `lib/follow.ts` entra no teste de sanidade do núcleo (as regras de DOM e WXT já o
  varrem), e `needsScroll`, `clearSentence` e `USER_SCROLL_MS` só aparecem em `lib/follow.ts` e `lib/viewport.ts`, em
  `lib/` e `entrypoints/`. A regra começou como ratchet com `lib/reader.ts` na lista, que saiu no commit da migração.
  Verificado: um `// needsScroll` temporário em `lib/card.ts` fez a regra falhar apontando `lib/card.ts:122`.
- Resultado: `tsc --noEmit` sem erro; 1238 unitários passando (eram 1220; 21 pulados sem os modelos ONNX); e2e com 41
  passando e 5 pulados (`screenshot` e `store`, que só rodam com variável de ambiente), igual à linha de base, com
  `reader.spec.ts:296` e `:557` verdes.

## Consequências

- Mudar a regra de seguir passa por `follow.ts` e `follow.test.ts`, sem Chromium. O Leitor só liga os eventos e
  aplica o resultado.
- É um módulo a mais com um chamador só, e as medidas têm sete campos: uma entrada nova da regra é um campo novo.
- Fora do escopo, anotado e sem o mesmo tratamento: o tom do destaque (a decisão já está em `lib/tone.ts`; sobram
  `getComputedStyle` e o registro do Highlight) e o ⌥-clique (`lastAtOrBefore` já tem teste; sobram três condições de
  evento e o `caretAt`). Os dois são só página, sem regra para tirar.
- A fase 15 segue valendo; esta só reverte o "fica de fora" do R1.
