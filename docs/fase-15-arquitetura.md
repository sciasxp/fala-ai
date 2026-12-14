# Fase 15: núcleo sem DOM nem WXT (2026-12-14)

Primeira decisão vinda do mapa de arquitetura (`/architecture-review map`, base `47bcdc6`), item R3.

## Contexto

Três regras escritas valiam só por convenção: a Narração sem DOM (fase 10, `fase-10-arquitetura.md:23`), o Cartão sem
DOM (`fase-11-arquitetura.md:31`) e o relay sem `wxt/browser` (`fase-11-arquitetura.md:93`). O código as cumpria, mas
nada falhava se um módulo do núcleo passasse a importar `wxt/browser` ou a ler `document`. É essa separação que deixa
Narração, Cartão, Biblioteca de vozes, motor natural e relay rodarem em Node com dependências falsas.

O R1 do mapa (tirar de `reader.ts` a regra de seguir a frase na rolagem) ficou de fora: a regra mudou em três commits
desde que entrou, teria um único chamador e o caminho principal já tem e2e (`tests/e2e/reader.spec.ts:296`).

## Decisão

- **Núcleo:** todo arquivo `.ts` de `lib/` e `lib/neural/`, menos o shell.
- **Shell:** `reader.ts`, `player.ts`, `extract.ts`, `engine-link.ts`, `speech-engine.ts`, `browser-bus.ts` e
  `i18n.ts`. São eles que tocam a página, o `browser` e o `chrome`. Um arquivo novo em `lib/` nasce no núcleo; para ir
  ao shell, entra na lista do teste.
- **Proibido no núcleo:** importar `wxt` ou `wxt/...`, inclusive `import type`; acessar `document.`, `window.`,
  `chrome.`, `browser.`, `navigator.`, `location.` ou `CSS.`; chamar `getComputedStyle(` ou `matchMedia(`; ler
  `innerHeight` ou `innerWidth`. `performance` continua permitido (existe no Node e a Narração o usa).
- `entrypoints/` fica de fora: o motor usa `AudioContext`, `Worker` e `caches` de propósito.

## Teste

`tests/unit/architecture.test.ts`, no `npx vitest run`. Lê os arquivos com `fs` (não os importa), tira comentários,
strings, templates e regex, e falha listando `arquivo:linha` e a linha de cada violação. Também falha se um arquivo da
lista de shell sumir ou se o varrimento não achar o núcleo. Um segundo bloco testa o próprio varrimento: a chave
`browser:` do dicionário de `lib/neural/normalize.ts` e a variável `window` de `lib/neural/stretch.ts` não contam.

Verificado: com um `import { browser } from 'wxt/browser'` e um `document.title` temporários em `lib/card.ts`, as duas
regras falharam apontando `lib/card.ts:120` e `lib/card.ts:121`; sem eles, verde.

## Consequências

- Mover lógica da página para um módulo do núcleo agora exige passar o DOM como dependência ou pôr o arquivo no shell,
  e a escolha fica visível no diff da lista.
- A detecção é por texto, não por tipos: um global acessado de forma indireta (`globalThis['document']`) passa. Se isso
  aparecer, o passo seguinte é um `tsconfig` do núcleo sem a lib DOM.
