---
name: Fala Aí
description: Extensão que lê a página em voz alta e acompanha o texto com uma fita de papel e um traço verde.
colors:
  fita: "#F7F3E8"
  fita-2: "#EBE5D3"
  fita-3: "#DDD5BF"
  tinta: "#1C1A16"
  apoio: "#5C584C"
  linha: "#8A8470"
  verde: "#0B7A55"
  verde-claro: "#096B4A"
  verde-fundo: "#075A3E"
  sobre-verde: "#FFFFFF"
  erro: "#A8321C"
  fita-escura: "#1E1C17"
  fita-2-escura: "#2A2721"
  fita-3-escura: "#38342C"
  tinta-escura: "#F2EEE2"
  apoio-escuro: "#B3AE9F"
  linha-escura: "#7F7A6B"
  verde-escuro: "#4FD1A0"
  verde-claro-escuro: "#6FE0B5"
  verde-fundo-escuro: "#38B88A"
  sobre-verde-escuro: "#0E1B15"
  erro-escuro: "#FF9E86"
  destaque-frase: "rgba(11, 122, 85, 0.16)"
  destaque-frase-escuro: "rgba(79, 209, 160, 0.2)"
typography:
  display:
    fontFamily: "ui-serif, \"Iowan Old Style\", Palatino, Georgia, serif"
    fontSize: "22px"
    fontWeight: 600
    lineHeight: 1.2
  title:
    fontFamily: "ui-serif, \"Iowan Old Style\", Palatino, Georgia, serif"
    fontSize: "17px"
    fontWeight: 600
    lineHeight: 1.25
  time:
    fontFamily: "ui-serif, \"Iowan Old Style\", Palatino, Georgia, serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.3
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.35
  support:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.35
rounded:
  traco: "2px"
  controle: "8px"
  fita: "12px"
  icone-app: "28px"
  circulo: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  card:
    backgroundColor: "{colors.fita}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.fita}"
    padding: "16px 16px 12px"
    width: "min(calc(218px + 7.54em), calc(100vw - 32px))"
  button-play:
    backgroundColor: "{colors.verde}"
    textColor: "{colors.sobre-verde}"
    rounded: "{rounded.circulo}"
    size: "44px"
  button-play-hover:
    backgroundColor: "{colors.verde-claro}"
  button-play-active:
    backgroundColor: "{colors.verde-fundo}"
  button-icon:
    textColor: "{colors.tinta}"
    rounded: "{rounded.controle}"
    size: "32px"
  button-icon-hover:
    backgroundColor: "{colors.fita-2}"
  button-icon-active:
    backgroundColor: "{colors.fita-3}"
  select:
    backgroundColor: "{colors.fita-2}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.controle}"
    padding: "6px 8px"
  select-hover:
    backgroundColor: "{colors.fita-3}"
  capsule:
    backgroundColor: "{colors.fita}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.fita}"
    height: "64px"
  speed-option-selected:
    textColor: "{colors.tinta}"
    rounded: "{rounded.controle}"
    height: "32px"
  speed-option-underline:
    backgroundColor: "{colors.verde}"
    rounded: "{rounded.traco}"
    size: "18px"
  progress-track:
    backgroundColor: "{colors.linha}"
    size: "56px"
  progress-fill:
    backgroundColor: "{colors.verde}"
  highlight-word:
    backgroundColor: "{colors.verde}"
    textColor: "{colors.sobre-verde}"
---

# Design System: Fala Aí

## Overview

**Creative North Star: "A Fita"**

O Fala Aí é a fita de papel que se desliza sob a linha para não perdê-la. A cor existe só para dizer onde a leitura está: um traço verde de caneta sob a frase, um bloco verde na palavra que está sendo dita, e todo o resto recua em papel e tinta. A página do usuário é sempre o centro. A extensão é uma companhia ao lado, nunca por cima.

O player é calmo e de livro, pensado para sessões longas de escuta: uma fita pequena num canto, com o play dentro de um anel de progresso, frase anterior e próxima e o tempo que falta, escrito em serifa como num livro. Tudo o que muda raramente (voz, velocidade, lado) fica num painel de Ajustes que sobe da fita só quando chamado. O papel e a tinta seguem o sistema, claros de dia e escuros de noite, e um contorno sutil de 1px mantém a borda visível sobre qualquer site. Só dois elementos levam o verde fora do texto: o botão de play e o anel de progresso.

A fonte dos controles é a do próprio sistema operacional, a serifa do tempo e dos títulos também (nada é baixado), os menus nativos seguem o tema do sistema, e nada tenta parecer um app à parte dentro da página.

**Key Characteristics:**
- A cor indica onde está a leitura e não serve de enfeite.
- O mesmo verde aparece no texto, no player e no ícone, num traço de 3px com pontas redondas.
- O player é uma fita de uma linha num canto inferior (o direito por padrão, trocável e lembrado por site); os ajustes ficam num painel que sobe dela.
- O player segue o `prefers-color-scheme` do sistema, e a página de opções com ele.
- O texto da página nunca muda de layout: o destaque usa a CSS Custom Highlight API.

## Colors

É uma paleta de papel e caneta: fita (papel), tinta, apoio e linha em tons quentes, e um só verde de caneta. Cada papel tem um par claro e um escuro, compostos à parte, não invertidos.

### Primary
- **Verde de Caneta** (`verde`, #0B7A55 no claro, #4FD1A0 no escuro): marca a palavra sendo falada, preenche o botão de play e o anel de progresso, e desenha o sublinhado da frase e o da opção escolhida. É a cor da voz no momento presente. O tom mais claro (`verde-claro`) é o hover do play e o mais fundo (`verde-fundo`) é o estado pressionado; no escuro o hover clareia e o pressionado escurece.
- **Sobre o Verde** (`sobre-verde`, #FFFFFF no claro, #0E1B15 no escuro): o ícone do play e o texto da palavra dita, com 5,34:1 no claro e 9,23:1 no escuro.

### Neutral
- **Fita** (`fita`, #F7F3E8 / #1E1C17): fundo da fita, do painel, dos cartões, da página de opções e do ícone.
- **Fita 2** (`fita-2`, #EBE5D3 / #2A2721): fundo dos seletores e dos botões de texto, e hover dos botões de ícone.
- **Fita 3** (`fita-3`, #DDD5BF / #38342C): hover dos seletores, estado pressionado dos botões, fios que separam seções e o play desativado.
- **Tinta** (`tinta`, #1C1A16 / #F2EEE2): texto principal, ícones, foco e caixas de marcar. 15,66:1 e 14,67:1 contra a fita.
- **Apoio** (`apoio`, #5C584C / #B3AE9F): textos de apoio (dica, "Preparando a leitura…") e títulos de seção. 6,40:1 e 7,67:1.
- **Linha** (`linha`, #8A8470 / #7F7A6B): contorno de 1px dos seletores e opções, trilho do anel, controles desativados e as linhas secundárias do ícone, com 3,37:1 e 3,97:1 contra a fita. Garante que voz e velocidade se reconheçam como controles.
- **Erro** (`erro`, #A8321C / #FF9E86): mensagens de erro e o selo "!" do ícone, num hue de argila que não se confunde com o verde. 6,03:1 e 8,50:1.

### Named Rules
**A Regra do Traço Verde.** O verde marca só onde a leitura está: play, anel, sublinhado da frase, bloco da palavra e opção escolhida. É um só traço de 3px com pontas redondas, no anel, sob a frase e sob a opção escolhida. Verde fora desses lugares, ou um segundo acento, é erro.

**A Regra do Tom Medido.** O que indica posição na página de terceiros precisa ter 3:1 contra a página e contra a faixa. Nenhuma cor única consegue isso em sites claros e escuros, então o leitor mede o tom pela cor do texto da frase (texto claro indica fundo escuro, `lib/tone.ts`) e usa o par de estilos daquele tom. O tom é o do site, independente do sistema: o player pode estar escuro sobre um site claro. Cada tom é composto à parte, não invertido do outro, e usa só tokens existentes.

**A Regra do Mesmo Verde.** O destaque na página, o anel de progresso, o play e o ícone usam exatamente os mesmos tokens de verde. Uma nova superfície não ganha um tom próprio.

## Typography

**Display e título:** serifa do sistema (`ui-serif`, Iowan Old Style, Palatino, Georgia), 600. Nunca baixada da web.
**Controles e corpo:** fonte do sistema (-apple-system, com BlinkMacSystemFont, Segoe UI e system-ui como alternativas).

**Character:** de livro. O tempo restante e os títulos se escrevem em serifa, o resto fica nativo; a personalidade vem do papel, da tinta e do traço verde.

### Hierarchy
Os tamanhos abaixo valem no tamanho padrão do texto do navegador (16px). O código os escreve em `em` a partir do "médio" do navegador, então crescem com a configuração de tamanho da fonte, e a largura do player cresce com o espaço do texto (218px de botões e anel mais 7,54em de status: 316px no padrão).

- **Display** (serifa 600, 22px, 1.2): título da página de opções.
- **Title** (serifa 600, 17px, 1.25): título do painel Ajustes.
- **Time** (serifa 600, 15px, 1.3): o status da fita, em até duas linhas ("≈ 14 min", "Frase 3 de 988"), com algarismos tabulares.
- **Label** (600, 13px, 1.35): rótulos dos seletores e das seções.
- **Body** (400, 13px, 1.35): seletores, textos dos cartões. Os números usam algarismos tabulares, para não pularem enquanto contam.
- **Support** (400, 12px, 1.35): dica de ⌥-clique, lista de atalhos e textos de apoio, em Apoio. Nada abaixo de 12px.

### Named Rules
**A Regra da Contagem Estável.** Todo número que muda durante a leitura usa `font-variant-numeric: tabular-nums` e separador de milhar do idioma (`toLocaleString`).

## Layout

Tudo mora num bloco fixo a 16px de um canto inferior (o direito por padrão), com largura de até 316px no texto padrão (cresce com o tamanho do texto; a viewport menos 32px em telas estreitas). De baixo para cima:
1. **A fita** (64px de altura): o play de 44px dentro do anel de 56px na ponta do canto, frase anterior e próxima ao lado dele, o tempo restante no meio, e ⚙ Ajustes e ✕ na ponta de dentro. No canto direito a fita é espelhada (✕ ⚙ tempo ⏮ ⏭ play); no esquerdo, play ⏮ ⏭ tempo ⚙ ✕. "Anterior" fica sempre à esquerda de "próxima". Assim o play fica no mesmo lugar recolhida ou aberta.
2. **Um cartão por vez**, 12px acima da fita, com uma setinha apontando para o controle de origem: o painel Ajustes (para o ⚙) ou o cartão de avisos (para o play), com o fim da leitura e os erros.

A ordem no DOM é play, as duas frases, Ajustes e fechar, e o Tab segue do canto para dentro (no lado direito, da direita para a esquerda; por isso ali "próxima" vem antes de "anterior"). Textos longos (erros) quebram linha dentro do cartão; a fita não cresce, salvo com o texto do navegador muito grande numa janela estreita, quando o status quebra em duas linhas e ela passa de 64px para uns 78px.

**A Regra do Canto Cedido.** O player ocupa o mínimo do canto da página: só a fita fica à vista, e os cartões aparecem quando há algo a dizer ou a ajustar. Enquanto a fala anda, a fita recolhe ao play no anel, um quadrado de 64px, esmaecido (ver Fita). Se o canto atrapalha o site, "Mover para a esquerda" troca de lado, e a escolha fica lembrada por site.

O ritmo segue a escala de 4, 8, 12 e 16px: 4px entre ícones irmãos, 12px entre a fita e o cartão, 16px de distância das bordas da janela.

## Elevation & Depth

O player é a única superfície elevada: flutua sobre páginas que a extensão não controla, por isso usa sombra. Dentro dele, a profundidade vem de camadas de papel (Fita, depois Fita 2, depois Fita 3), não de sombras.

### Shadow Vocabulary
- **Sombra da fita** (claro: `0 6px 18px rgba(28, 26, 22, .18), 0 0 0 1px rgba(28, 26, 22, .22)`; escuro: `0 6px 18px rgba(0, 0, 0, .5), 0 0 0 1px rgba(255, 255, 255, .14)`): sombra difusa deslocada para baixo, mais um contorno de 1px que garante a borda sobre qualquer site.

### Named Rules
**A Regra da Superfície Única.** Só a fita (com o painel e os cartões que sobem dela) projeta sombra. Controles internos mudam de tom, nunca de elevação.

## Shapes

As formas são de papel recortado: a fita, o painel e o cartão têm cantos de 12px, os controles de 8px, e o play e o anel são círculos. A fita recolhida é um quadrado de 64px com os mesmos 12px. O ícone da extensão segue a lógica: um papel de cantos de 28px (numa grade de 128px) com barras de pontas totalmente arredondadas, que lembram linhas de texto, a frase em verde.

## Components

### Fita
Calma e de livro. Um retângulo de papel de 12px de canto com o play de 44px dentro de um anel de progresso de 56px: o trilho em Linha e o preenchimento em Verde de Caneta, que anima só o `stroke-dashoffset`, em 0,2s com `cubic-bezier(.2, .8, .2, 1)`, desligado para quem pede menos movimento. No meio vai o tempo restante ("≈ 14 min", "< 1 min"), em serifa, estimado pela fala real das frases já ouvidas, em até duas linhas. Com uma voz online paga, o gasto da leitura vem depois dele ("Faltam ≈ 14 min · US$ 0,0123"). "Anterior" e "próxima" são botões de ícone; na última frase, "próxima" fica apagada (`aria-disabled`, para o foco não se perder). Abaixo de 360px de janela, os botões encostam e passam a 28px.

**Preparando a voz.** Se a frase foi pedida e o som não começa em 0,4s, a fita diz "Preparando a voz…" em Apoio, é anunciada e não recolhe.

**Voz natural pronta.** Quando o download da voz natural termina, a fita troca o tempo por "Voz natural pronta" durante 1,5s, aberta, e o leitor de tela ouve o mesmo. É o fecho da maior espera do produto; o som da voz nova é a recompensa, e a fita só confirma.

**Velocidade pelo teclado.** `−` e `+` trocam o tempo por "Velocidade 1,25×" durante 1,5s, com a fita aberta, e o valor é anunciado. Estados curtos ("Preparando a leitura…", "Sem texto") ficam em Apoio.

**Recolhida durante a fala.** 2,5s depois de a fala começar, a fita se reduz ao play dentro do anel, um quadrado de 64px de cantos de 12px no canto, com opacidade .75, o mínimo em que o ícone branco do play mantém 3:1 contra o verde sobre qualquer fundo (3,34:1 no pior caso claro, 4,79:1 no escuro; a .7 cai a 3,05:1). O anel continua andando. Ela se abre de novo ao pausar, no fim, num erro, com o painel Ajustes ou um cartão aberto, e quando o foco de teclado entra no player (Tab, ⌥⇧P ou leitor de tela) ou o ponteiro passa sobre ela. As setas de frase, o tempo restante, o ⚙ e o ✕ ficam sem largura, mas continuam focáveis. O clique do mouse no play ou nas setas não segura a fita aberta; o foco de teclado sim. O ponteiro parado sobre a fita (0,12s; o cursor que só cruza o canto não conta) também a abre, e o play fica no mesmo lugar, então não sai de baixo do cursor. Ela recolhe de novo 1,5s depois de o foco ou o ponteiro sair. Recolher e abrir animam a largura em 0,35s com `cubic-bezier(.2, .8, .2, 1)`: o tempo e os ícones encolhem e somem enquanto a fita se fecha sobre o play. A opacidade muda em 0,2s. O tempo restante fica numa linha só até a fita terminar de abrir, para não quebrar enquanto ainda é estreito. Para quem pede menos movimento, as duas trocas são instantâneas. A área vazia do bloco deixa o clique passar para a página.

**Teclado.** A fita vem primeiro no DOM e os cartões depois (na tela eles ficam acima, por `column-reverse`): o Tab vai do play às ações do cartão. Com o play desativado, o atalho ⌥⇧P foca a ação do cartão (ou o ⚙), e uma ação que some devolve o foco ao play. Esc fecha os Ajustes ou o cartão, com o foco no player ou na página (aí sem mover o foco). O cartão que é o único caminho de volta (sem texto ou sem vozes) não fecha.

### Painel Ajustes
Sobe da fita pelo ⚙ (`aria-expanded`), como um diálogo não modal: cresce de 96% a partir da ponta da setinha e sobe 6px em 0,35s (`cubic-bezier(.2, .8, .2, 1)`), com a opacidade em 0,2s. Para quem pede menos movimento, só a opacidade muda. Fechar é instantâneo. Em janela baixa ou com zoom, o conteúdo rola dentro do painel, que nunca passa do topo da tela; enquanto há conteúdo abaixo, a borda de baixo esmaece nos últimos 32px, como papel que continua. Tem o título "Ajustes" em serifa, a voz (com o link "Vozes online…" em Apoio logo abaixo, que abre a página de opções), a velocidade em cinco botões de opção (0,75× a 2×, com o escolhido em peso 600 e o traço verde de 18×3px sob ele), a seção "Leitura" (separada por um fio em Fita 3, título em Apoio: pausa extra entre frases e entre parágrafos em botões de opção como os da velocidade, volume num controle deslizante e duas caixas de marcar, rolar a página e realçar a palavra, com o acento em Tinta), "Mover para a esquerda/direita" em Apoio e, no rodapé separado por um fio em Fita 3, a lista de atalhos. Fecha com Esc ou com um clique fora, e o foco volta para o ⚙. Pelo teclado, o foco entra na voz. O painel nunca cobre a frase lida: ao abrir, e a cada frase nova com ele aberto, se alguma linha cair sob ele, a página rola a frase até a margem do topo (se puder; com "Rolar a página" desligado, não rola), e o painel para 8px abaixo do fim dela, rolando por dentro, com no mínimo 240px (título, voz e velocidade à vista). Ao fechar, volta à altura inteira.

### Cartão de avisos
Na mesma posição do painel Ajustes, nunca os dois ao mesmo tempo. Mostra o fim da leitura, a página sem texto, os erros (em Erro) e, na primeira leitura, a dica do ⌥-clique. Os botões são retângulos de 8px em Fita 2 com contorno em Linha: "Tentar de novo" no erro de "sem vozes" e no do primeiro download (repete a mesma escolha; este vem com "Entendi" ao lado e fica na tela mesmo com a leitura andando, até a pessoa agir), "Ler a página toda" no de "nada selecionado" (sem texto carregado o play fica desativado, e este é o caminho de volta) e "Entendi" na dica, nos avisos e no erro de frase, que fica ao menos 6 s à vista.

A fita repete o estado em poucas palavras ("Sem texto", "Sem vozes", "Fim da leitura"), no máximo 24 caracteres em qualquer idioma, e o cartão traz o motivo por extenso. Cada ideia aparece uma vez.

A dica ("Perdeu uma frase? ⌥-clique nela para ler dali.") só aparece enquanto a leitura anda e o cartão está livre. Sai de cena para sempre quando a pessoa a dispensa, usa o ⌥-clique ou outro aviso (fim, erro) ou o ✕ toma o lugar dela; o "visto" fica em `storage.local` (`hintAltClick`). É a forma de voltar uma frase sem teclado e vale em qualquer foco da página.

### Página de opções
A chave do OpenRouter e o modelo das vozes online. Fica numa página da extensão, e não no painel, para a chave nunca entrar no DOM do site lido. Usa as mesmas superfícies do player e segue o sistema (`color-scheme: light dark`): fundo em Fita, título em serifa 22px, campos como o seletor de voz (Fita 2, contorno em Linha, cantos de 8px), botões de 8px como os do cartão, textos de apoio em Apoio e foco em Tinta. Sem verde: ele é só da leitura. O campo da chave nunca mostra a chave salva: só "Chave salva, terminada em 1234". Embaixo, "Gastos com vozes online": o total em destaque, uma nota em Apoio sobre a estimativa, e o histórico numa tabela (data, página com o site em Apoio, modelo com os caracteres em Apoio, custo alinhado à direita em algarismos tabulares, com "≈" enquanto falta o valor exato e "grátis" nos modelos sem custo), separada por fios em Fita 3, e "Apagar histórico" num botão de 8px, que pede confirmação.

O resultado de cada ação aparece logo abaixo do botão ou campo dela, em Tinta, ou em Erro com o que falhou e como seguir; o campo com erro ganha a borda em Erro e mantém o que foi digitado. Uma chave que não começa com `sk-or-` não é salva. Apagar o histórico e remover a chave pedem confirmação num `<dialog>` de papel (cantos de 12px, contorno em Linha, sem sombra), com o foco em "Cancelar" e o verbo da ação no outro botão, em Erro. O botão principal fica em peso 600. O formulário tem 31em e o histórico usa até 48em; abaixo de 30em de janela, cada leitura vira um bloco, com a página e o custo em cima. Enquanto os dados não chegam, a seção de gastos mostra só o título.

### Fim da leitura
A leitura termina com um fecho, não com um sumiço:
- a fita diz "Fim da leitura" e o cartão de avisos traz só o resumo, "N frases ouvidas em X min", com o tempo real de fala sem contar as pausas (sem cartão quando nenhuma frase foi ouvida); o leitor de tela ouve as duas frases juntas;
- o play vira "Ouvir de novo";
- o anel, já cheio, recebe uma única passada de Tinta para Verde (0,9s, `cubic-bezier(.2, .8, .2, 1)`, o traço de 5px assentando em 3px), como a caneta chegando ao fim da linha. Ela não acontece para quem pede menos movimento.

Este e o recolhimento da fita durante a fala são os únicos movimentos não pedidos pela pessoa em todo o sistema.

### Buttons
- **Play (primário):** círculo de 44px em Verde de Caneta, com o ícone em Sobre o Verde. Fica mais claro no hover (`verde-claro`), mais fundo quando pressionado (`verde-fundo`) e em Fita 3 quando desativado enquanto as vozes carregam.
- **Ícone (Ajustes, fechar):** área de 32px, cantos de 8px, sem fundo em repouso, com o ícone em Tinta. Ganha Fita 2 no hover e enquanto o painel está aberto, e Fita 3 quando pressionado.
- **Velocidade:** cinco botões de opção numa fileira de 8px de canto com contorno em Linha; o escolhido fica em peso 600 com o traço verde de 18×3px sob o rótulo: o verde é só de onde a leitura está, e este traço é o mesmo da frase e do anel. Os dois grupos de pausa usam o mesmo componente. As quatro setas trocam a opção dentro do grupo, e Home e End vão ao 0,75× e ao 2×. Em Alto Contraste (`forced-colors`) o escolhido usa `Highlight`.
- **Foco:** contorno de 2px em Tinta, afastado 2px do controle, em todos os controles. No play o contorno fica afastado 6px, para fora do anel de progresso, sobre o papel da fita.
- **Ícones:** SVG próprios, preenchidos, numa grade de 24px. Nunca glifos Unicode nem emoji.

### Inputs / Fields
- **Voz:** `select` nativo em Fita 2, com contorno de 1px em Linha, cantos de 8px e texto em Tinta. O `color-scheme: light dark` faz o menu aberto seguir o sistema. Só o idioma da página aparece de início; "Mostrar vozes de outros idiomas…" revela o resto. Os números usam o separador do idioma da interface ("1,5×").

### Progress
- **Anel** em volta do play (raio 26 numa caixa de 56, traço de 3px, pontas redondas): trilho em Linha (3,37:1 contra a fita), preenchimento em Verde de Caneta (4,82:1). Para leitores de tela é uma barra de progresso com o texto "Frase N de M", irmã do play (nunca mãe dele: dentro de um progressbar o botão não seria anunciado).

### Destaque no texto
Dois tons, escolhidos frase a frase pela Regra do Tom Medido (`lib/highlight-style.ts`, que o build grava como `highlight.css`, a partir de `FITA_DESTAQUE` em `lib/tokens.ts`). Os números foram medidos sobre branco, creme e cinzas claros, e sobre preto, #1E1E1E, #0D1117, #2B2B2B e #333A45.

| | Site claro | Site escuro |
|---|---|---|
| **Frase** | faixa `destaque-frase` (16%) + sublinhado de 3px em `verde`: 3,8:1 a 5,3:1 contra a página, 3,1:1 ou mais contra a faixa | faixa `destaque-frase-escuro` (20%) + sublinhado de 3px em `verde-escuro`: 6:1 a 11:1 contra a página, 4:1 ou mais contra a faixa |
| **Palavra** | bloco `verde` com texto `sobre-verde` + sublinhado de 3px em `verde` sobre a mesma linha: texto com 5,34:1 | bloco `verde-escuro` com texto `sobre-verde-escuro` (9,23:1), sem sublinhado próprio |

O sublinhado fica deslocado 0,32em para baixo da faixa, encostado no fundo da página. A faixa é a marca do produto; quem garante o contraste de indicador é o sublinhado (e, no escuro, o bloco da palavra).

**A página segue a frase.** Quando a frase lida sai da área livre da janela, a página rola até ela (instantânea para quem pede menos movimento). Se a pessoa rola a página por conta própria (roda, toque, teclado, link), a leitura solta a página e não a puxa de volta. Volta a seguir quando a frase reaparece na área livre, ou quando a pessoa pede a leitura de novo: play depois da pausa, frase anterior ou próxima, ⌥-clique, nova leitura.

## Do's and Don'ts

### Do:
- **Do** usar o Verde de Caneta só onde a leitura está: play, anel, sublinhado da frase, bloco da palavra e opção escolhida. O foco usa Tinta.
- **Do** tirar a dica de um recurso depois que a pessoa já o usou (como a dica do ⌥-clique).
- **Do** reaproveitar os tokens `verde` e `destaque-frase` em qualquer nova superfície (popup, ícones de loja).
- **Do** manter estados visíveis em todo controle: hover, pressionado, foco em Tinta e desativado.
- **Do** mostrar "Preparando a leitura…" assim que o usuário pede a leitura, mesmo antes das vozes chegarem.
- **Do** testar cada mudança visual no sistema claro e no escuro, sobre um site claro e um escuro.

### Don't:
- **Don't** usar glifos Unicode ou emoji como ícones (⏮ ▶ ⏭ viram emoji em alguns sistemas).
- **Don't** alterar o DOM ou o layout da página para destacar texto: só a CSS Custom Highlight API.
- **Don't** animar `width`, `height` ou margens. O anel anima `stroke-dashoffset`. A única exceção é a largura da fita ao recolher: um bloco fixo e pequeno, num Shadow DOM, cujo layout não mexe na página.
- **Don't** dar sombra a controles dentro do player. A profundidade interna é feita por tons de papel.
- **Don't** usar gradiente, vidro fosco, roxo, azul-elétrico, amarelo ou laranja de marca-texto, nem serifa baixada da web.
- **Don't** criar um verde novo, ou um segundo acento, para outra tela.

## Identity

**A Fita**, identidade nova (craft-ui `identity new`, escolhida em 2026-12-15 entre A Fita, A Legenda e O Post-it), no lugar de "O Dedo na Linha". O player é a fita de papel que se desliza sob a linha para não perdê-la; a cor existe só para dizer onde a leitura está, e o tempo restante se escreve como num livro. Canvas: [design/canvas.html](design/canvas.html).

**Feels:** um papel deslizado sob a linha; calmo e de livro, a cor só diz onde a leitura está

1. Fita #F7F3E8 e tinta #1C1A16 no claro, #1E1C17 e #F2EEE2 no escuro; o player segue o sistema, sem vidro nem gradiente
2. Verde #0B7A55 no claro e #4FD1A0 no escuro só onde a leitura está: play, anel, sublinhado da frase, opção escolhida
3. Um só traço verde de 3px com pontas redondas: no anel, sob a frase e sob a opção escolhida; nenhum outro verde
4. Tempo e títulos em `ui-serif` 600 (15, 17 e 22px); controles em `system-ui` 13px, 600 no rótulo e 400 no corpo
5. Cantos de 12px na fita, no painel e no cartão, 8px no controle, círculo no play; só a fita tem sombra
6. Movimento de .2s e .35s em `cubic-bezier(.2, .8, .2, 1)`; nada se move sem pedido, salvo recolher e o fim

**Refuses:** gradiente, vidro fosco, roxo ou azul-elétrico, amarelo ou laranja de marca-texto, serifa baixada da web, verde fora de onde a leitura está, glifo ou emoji como ícone

### Tokens

O player segue o `prefers-color-scheme` do sistema, e a página de opções com ele. O destaque na página segue o tom medido do site (Regra do Tom Medido, `lib/tone.ts`), que é independente do sistema.

| Papel | Claro | Escuro | Token em `lib/tokens.ts` |
|---|---|---|---|
| fita | #F7F3E8 | #1E1C17 | `--fita` |
| fita 2 | #EBE5D3 | #2A2721 | `--fita-2` |
| fita 3 | #DDD5BF | #38342C | `--fita-3` |
| tinta | #1C1A16 | #F2EEE2 | `--tinta` |
| apoio | #5C584C | #B3AE9F | `--apoio` |
| linha | #8A8470 | #7F7A6B | `--linha` |
| verde | #0B7A55 | #4FD1A0 | `--verde` |
| verde, hover | #096B4A | #6FE0B5 | `--verde-claro` |
| verde, pressionado | #075A3E | #38B88A | `--verde-fundo` |
| sobre o verde | #FFFFFF | #0E1B15 | `--sobre-verde` |
| erro | #A8321C | #FF9E86 | `--erro` |
| contorno | rgba(28, 26, 22, .22) | rgba(255, 255, 255, .14) | `--contorno` |
| sombra da fita | 0 6px 18px rgba(28, 26, 22, .18) | 0 6px 18px rgba(0, 0, 0, .5) | `--sombra` |
| frase, site claro | faixa rgba(11, 122, 85, .16) e sublinhado de 3px #0B7A55 | | `FITA_DESTAQUE.light` |
| palavra, site claro | bloco #0B7A55, texto #FFFFFF | | `FITA_DESTAQUE.light` |
| frase, site escuro | | faixa rgba(79, 209, 160, .2) e sublinhado de 3px #4FD1A0 | `FITA_DESTAQUE.dark` |
| palavra, site escuro | | bloco #4FD1A0, texto #0E1B15 | `FITA_DESTAQUE.dark` |
| página de amostra (canvas) | #FFFFFF com texto #222222 | #0D1117 com texto #C9D1D9 | só no canvas, para medir o destaque |

Contraste calculado: tinta/fita 15,66:1 (escuro 14,67:1), apoio/fita 6,40:1 (7,67:1), verde/fita 4,82:1 (8,88:1), sobre o verde 5,34:1 (9,23:1), linha/fita 3,37:1 (3,97:1), erro/fita 6,03:1 (8,50:1). O destaque tem 3,82:1 a 5,34:1 (claro) e 5,98:1 a 10,96:1 (escuro) contra a página, e 3,15:1 e 4,04:1 contra a faixa no pior site de cada tom. A cápsula recolhida ao play fica com opacidade .75, o piso em que o ícone mantém 3,34:1 contra o verde sobre páginas de #FFFFFF a #DADADA.

Tipo: serifa do sistema (`ui-serif`, Iowan Old Style, Palatino, Georgia) 600 em 22/1,2 (título das opções), 17/1,25 (título) e 15/1,3 (tempo); `system-ui` 600 13/1,35 (rótulo), 400 13/1,35 (corpo, com algarismos tabulares) e 400 12/1,35 (apoio, subiu de 11,5px); em `em` a partir do médio do navegador. Forma: 12px, 8px e círculo; espaço de 4, 8, 12 e 16px. Movimento: .2s (estado) e .35s (a fita abre e recolhe); a passada do fim da leitura, de .9s, anda o verde do anel sobre a linha; `prefers-reduced-motion` troca tudo por opacidade.

A voz continua a de hoje, em pt-BR: estado curto na pílula ("Sem texto", até 24 caracteres), o motivo por extenso no cartão, ações com um verbo e seu objeto ("Tentar de novo"), avisos com o caminho de volta.

### Migração

Concluída em 2026-12-15, na ordem do relatório (`report.html`): papéis em `lib/tokens.ts` (`FITA_TOKENS`, `FITA_TOKENS_DARK`, `FITA_DESTAQUE`), cor do player e das opções, destaque em `lib/highlight-style.ts`, serifa, raios e movimento, página de opções em `color-scheme: light dark`, selo `#A8321C` em `entrypoints/background/index.ts`, `assets/icon.svg` e o promo da loja, e por fim a remoção dos valores antigos (`COLOR_TOKENS`, `COLOR`) e a reescrita deste arquivo. O app contêiner do Safari (`safari/FalaAi/FalaAi/Resources/Style.css`) entrou em 2026-12-23, com os valores copiados de `lib/tokens.ts`, porque não passa pelo build da extensão.

## Waivers

Gates de estilo (Reflex) que o Craft UI dispensou nesta superfície, com o motivo.

| Gate | Screen | Reason | Date |
|---|---|---|---|
| R13 | Player › fim da leitura | a passada única de 0,9s do anel (Tinta para Verde) é o fecho de uma leitura de minutos, roda uma vez e some com menos movimento | 2026-12-14 |
| R17 | Player (STYLE) | a geometria é fixa em px pelos componentes (fita 64, anel 56, play 44, ícone 32) e o ritmo de 4, 8, 12 e 16 está escrito em 27 pontos de uma folha só; não há tokens de espaçamento no CSS a que ligar | 2026-12-14 |
| R17 | App do Safari › janela única | uma folha só (`Style.css`) com valores de 8, 12, 16, 24, 40 e 64px usados uma ou duas vezes cada; não há tokens de espaçamento no CSS a que ligar | 2026-12-23 |
| R17 | Página de opções | uma folha só (`CSS`) na escala de 4, 8, 12, 16, 24 e 48px, mais 6 e 10px nos campos; não há tokens de espaçamento no CSS a que ligar | 2026-12-23 |
