# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Leitores de conteúdo web em português do Brasil, espanhol e inglês: qualquer pessoa que prefere ouvir a ler na tela, seja para estudar, fazer outra coisa ao mesmo tempo ou descansar a vista. Usam a extensão em artigos, documentação e textos longos abertos no navegador.

## Product Purpose

O Fala Aí é uma extensão de navegador que lê em voz alta o texto da página aberta e destaca, enquanto lê, a frase e a palavra atuais. Ela é inspirada no Speechify. Funciona quando a pessoa chega ao fim do que queria ouvir sem precisar ler na tela, e consegue acompanhar o texto pelo destaque quando quiser.

## Positioning

- Gratuita e sem conta: usa as vozes que já existem no sistema e no navegador, sem assinatura nem login.
- Feita para pt-BR: a extração do texto, a divisão em frases e a escolha de voz são pensadas primeiro para o português do Brasil.
- Funciona em navegadores baseados em WebKit, como o Zigzag, onde as extensões comuns do Chrome falham.

## Operating Context

- Navegador principal do autor: Zigzag 0.9.2 (WebKit/WKWebExtension) no macOS. Também deve funcionar no Chrome e nos navegadores baseados em Chromium.
- A leitura começa pelo ícone da extensão ou pelo atalho ⌥⇧R. Também pode começar pelo menu do botão direito ("Ler esta página", "Ler seleção", "Ler a partir daqui") ou por ⌥-clique num trecho da página com o player aberto. ⌥⇧P leva o foco ao player.
- O player é uma cápsula num canto da página, em qualquer site, claro ou escuro: play, frase anterior e próxima, tempo restante, Ajustes (voz, velocidade, leitura, lado) e fechar. Durante a fala ela recolhe ao play no anel de progresso, esmaecido, e se abre de novo com o ponteiro sobre ela.

## Capabilities and Constraints

- O manifest V3 pede `activeTab`, `scripting`, `tts`, `storage` e `contextMenus`. A extensão não tem acesso permanente a nenhum site: o leitor é injetado sob demanda.
- A fala usa `chrome.tts` com as vozes do sistema. No macOS, as vozes Enhanced e Premium emitem eventos de palavra, o que permite o destaque palavra a palavra. Desde a v0.2.13, o seletor de voz só lista as vozes naturais, Premium, Enhanced e neurais de cada idioma. Num idioma sem nenhuma delas, fica a melhor voz disponível e, no macOS, a dica de como baixar vozes melhores.
- Voz natural local, baixada uma vez nos Ajustes e sintetizada no navegador (ONNX em WASM): desde a v0.2.14, em pt-BR são 4 vozes do Kitten 2 mini (Beatriz é a padrão) ao lado das do Kokoro, que segue em pt, es e en (em en, Michael e Heart, com um normalizador de dinheiro, títulos e anos; veja `docs/fase-6-kokoro-en.md`). Em en, o Kitten também tem Grace e Vincent, e desde a v0.2.28 a Grace é a padrão do inglês no lugar da Michael (veja `docs/fase-5-kitten-en.md`). Desde a v0.2.15, a oferta nos Ajustes deixa escolher qual modelo baixar, com o padrão do idioma primeiro; o outro também vem, com progresso, quando a pessoa escolhe uma voz dele. As duas destacam palavra a palavra (veja `docs/fase-4-kitten-mini.md`).
- Vozes online (opcionais): com uma chave do OpenRouter salva na página de opções (nunca no player, que vive no DOM do site), o seletor ganha o grupo "Online" com as vozes de um catálogo curado (`lib/online/catalog.ts`: MAI-Voice 2.1, Gemini 3.8 Flash TTS, Fish Audio S3 Pro e HeyGen Voice 1 Turbo, grátis). Rodam no mesmo Motor das naturais, uma frase por pedido a `openrouter.ai/api/v1/audio/speech`, sem permissão de host (a API aceita CORS). Destacam só a frase, nunca são a voz escolhida sozinha e, se falharem (chave, créditos, rede), a leitura segue na voz do sistema com o motivo no cartão. Só aqui o texto sai do navegador. O custo de cada frase entra na hora pelo preço de tabela e é confirmado pelo valor exato do OpenRouter (`/api/v1/generation`); a cápsula mostra o gasto da leitura ao lado do tempo restante (só com voz paga) e a página de opções, o total e o histórico por leitura (`lib/online/spend.ts`), guardado só no navegador.
- Idioma da leitura: desde a v0.2.15, vale o do texto quando ele discorda do `lang` da página (página sem `lang` ou marcada errado). O detector é próprio, por palavras funcionais de pt, es e en (`lib/detect-lang.ts`), para funcionar igual no Chrome e no Zigzag; sem confiança, fica o `lang` da página.
- A extração percorre o DOM vivo e ignora navegação, tabelas, figuras, notas de rodapé e links de edição.
- Diferenças do Zigzag que o produto precisa respeitar: o Zigzag guarda uma cópia da extensão por versão, então um build novo só entra removendo e instalando de novo. Uma mensagem enviada a uma aba sem receptor nunca é respondida, e o `executeScript` não aceita um script que devolva uma Promise. O Zigzag tem `chrome.offscreen` (o motor neural roda lá, não no iframe), mas ignora o COOP/COEP do manifesto: sem `SharedArrayBuffer`, o WASM fica sem threads (fase 12).
- Idiomas: a interface existe em pt-BR, es e en (`public/_locales`) e segue o idioma do navegador. Testes de ponta a ponta no macOS só cobrem pt-BR, porque o Chromium ali ignora o idioma pedido.
- Pendentes: suporte a PDF, Google Docs, outros provedores de voz online além do OpenRouter e app nativo via Native Messaging.

## Brand Commitments

- Nome: Fala Aí.
- O ícone em `assets/icon.svg` e as cores do destaque (marca-texto amarelo na frase, âmbar na palavra) já existem. A direção visual está em DESIGN.md (North Star "O Dedo na Linha").
- A extensão é inspirada no Speechify, mas não pode copiar nome, marca, interface nem código dele.

## Evidence on Hand

- Não existem usuários, depoimentos, métricas de uso nem avaliações em lojas. Não invente nada disso.
- Testes automatizados: 1171 unitários (21 pulados sem os modelos ONNX locais) e 27 de ponta a ponta no Chromium (o E2E roda num terminal fora do Claude Code).
- Screenshot do produto real em `docs/screenshot.png`, usado no README e gerado por `npm run screenshot` (Playwright numa página de demonstração). As imagens em `.impeccable/mocks/` são referências de design, não o produto.
- Críticas de design do Impeccable em `.impeccable/critique/` (23/40, depois 27/40 duas vezes) e as imagens de referência em `.impeccable/mocks/decision/`.
- Validação manual no Zigzag: leitura longa de cerca de 4 min na Wikipédia, menu de contexto, ⌥-clique e play/pause; em 2026-11-19, a cápsula recolhida durante a fala (v0.2.8) e o destaque com tom medido em sites claros e escuros (v0.2.9); em 2026-11-23, a cápsula recolhida que se abre no hover (v0.2.12) e o seletor só com vozes de qualidade (v0.2.13).

## Distribution

Chrome Web Store e Extensões do Safari. A publicação nas lojas exige política de privacidade e passa pela revisão de cada uma. A versão para Safari precisa de um app contêiner no Xcode. O app contêiner existe (`safari/FalaAi/`); nenhuma das duas foi publicada.

Hoje a distribuição é manual: o zip de cada versão sai como release no repositório privado `sciasxp/fala-ai` no GitHub (a partir da v0.2.13), e o README explica como carregar a extensão sem compactação no Chrome e avisa que, no Zigzag, a versão anterior precisa ser removida antes.

## Product Principles

1. Funcionar em qualquer página que a pessoa abrir, sem configuração prévia: o primeiro clique já lê.
2. A leitura nunca atrapalha a página: nada de alterar o layout do site nem pedir permissões amplas.
3. Ouvir e acompanhar juntos: o destaque da frase e da palavra é parte central do produto, não um enfeite.
4. Português do Brasil primeiro, sem deixar o espanhol e o inglês de lado.
5. Compatível com WebKit desde o início, não como adaptação posterior.

## Accessibility & Inclusion

O produto atende quem tem cansaço visual ou prefere ouvir, então o próprio player precisa ser acessível: navegação por teclado, foco visível, rótulos para leitores de tela e respeito a quem pede menos movimento.
