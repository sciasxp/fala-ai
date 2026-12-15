---
name: Fala Aí
description: Extensão que lê a página em voz alta e acompanha o texto com um marca-texto.
colors:
  tinta-caneta: "#1F2A44"
  tinta-caneta-elevada: "#2C3858"
  tinta-caneta-acesa: "#3A4769"
  papel: "#EEF1F7"
  grafite: "#A9B3C7"
  grafite-escuro: "#6E7A94"
  marca-texto: "#FFD84D"
  ambar-palavra: "#FF9F1C"
  ambar-palavra-claro: "#FFB04A"
  ambar-palavra-fundo: "#F08A00"
  ambar-tostado: "#C05A00"
  rosa-erro: "#FFB4A8"
  destaque-frase: "rgba(255, 216, 77, 0.35)"
  destaque-frase-escuro: "rgba(255, 216, 77, 0.2)"
  destaque-palavra: "rgba(255, 159, 28, 0.9)"
typography:
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.35
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, \"Segoe UI\", system-ui, sans-serif"
    fontSize: "11.5px"
    fontWeight: 400
    lineHeight: 1.35
rounded:
  trilho: "2px"
  controle: "8px"
  painel: "16px"
  icone-app: "28px"
  pilula: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
components:
  card:
    backgroundColor: "{colors.tinta-caneta}"
    textColor: "{colors.papel}"
    rounded: "{rounded.painel}"
    padding: "16px 16px 12px"
    width: "min(calc(218px + 7.54em), calc(100vw - 32px))"
  button-play:
    backgroundColor: "{colors.ambar-palavra}"
    textColor: "{colors.tinta-caneta}"
    rounded: "{rounded.pilula}"
    size: "44px"
  button-play-hover:
    backgroundColor: "{colors.ambar-palavra-claro}"
  button-play-active:
    backgroundColor: "{colors.ambar-palavra-fundo}"
  button-icon:
    textColor: "{colors.papel}"
    rounded: "{rounded.controle}"
    size: "32px"
  button-icon-hover:
    backgroundColor: "{colors.tinta-caneta-elevada}"
  button-icon-active:
    backgroundColor: "{colors.tinta-caneta-acesa}"
  select:
    backgroundColor: "{colors.tinta-caneta-elevada}"
    textColor: "{colors.papel}"
    rounded: "{rounded.controle}"
    padding: "6px 8px"
  select-hover:
    backgroundColor: "{colors.tinta-caneta-acesa}"
  capsule:
    backgroundColor: "{colors.tinta-caneta}"
    textColor: "{colors.papel}"
    rounded: "{rounded.pilula}"
    height: "64px"
  speed-option-selected:
    backgroundColor: "{colors.papel}"
    textColor: "{colors.tinta-caneta}"
    rounded: "{rounded.pilula}"
    height: "28px"
  progress-track:
    backgroundColor: "{colors.grafite-escuro}"
    size: "56px"
  progress-fill:
    backgroundColor: "{colors.marca-texto}"
  highlight-word:
    backgroundColor: "{colors.destaque-palavra}"
    textColor: "{colors.tinta-caneta}"
---

# Design System: Fala Aí

## Overview

**Creative North Star: "O Dedo na Linha"**

O Fala Aí funciona como alguém que acompanha o texto com o dedo enquanto lê em voz alta. A cor existe para guiar: o marca-texto amarelo cobre a frase, o âmbar marca a palavra que está sendo dita, e todo o resto recua. A página do usuário é sempre o centro. A extensão é uma companhia ao lado, nunca por cima.

O player é calmo e acolhedor, pensado para sessões longas de escuta: uma cápsula pequena num canto, com o play dentro de um anel de progresso, frase anterior e próxima e o tempo que falta. Tudo o que muda raramente (voz, velocidade, lado) fica num painel de Ajustes que sobe da cápsula só quando chamado. A base em tinta azul-escura dá contraste sobre sites claros sem pesar, e um contorno sutil a mantém visível sobre sites escuros. Só dois elementos levam cor de marca: o botão de play e o anel de progresso.

A interface acompanha o sistema. A fonte é a do próprio sistema operacional, os menus nativos usam o tema escuro, e nada tenta parecer um app à parte dentro da página.

**Key Characteristics:**
- A cor indica onde está a leitura e não serve de enfeite.
- O mesmo marca-texto e o mesmo âmbar aparecem no texto, no player e no ícone.
- O player é uma cápsula de uma linha num canto inferior (o direito por padrão, trocável e lembrado por site); os ajustes ficam num painel que sobe dela.
- O player usa a fonte do sistema e o tema escuro nativo nos menus.
- O texto da página nunca muda de layout: o destaque usa a CSS Custom Highlight API.

## Colors

É uma paleta de material de estudo: tinta de caneta, papel, grafite, marca-texto e um âmbar para a palavra viva.

### Primary
- **Âmbar da Palavra** (`ambar-palavra`): marca a palavra sendo falada e preenche o botão de play. É a cor da voz no momento presente. O tom mais claro é o hover do play e o mais escuro é o estado pressionado.

- **Âmbar Tostado** (`ambar-tostado`): o sublinhado de 3px sob a frase em leitura nos sites claros, com 3,3:1 ou mais contra a página e contra a faixa (branco, creme, cinza). Nos sites escuros ele cai para 1,4:1 contra a faixa, e o sublinhado passa a ser o Marca-texto.

### Secondary
- **Marca-texto Amarelo** (`marca-texto`): destaca a frase em leitura, translúcido sobre a página (`destaque-frase`), e preenche o anel de progresso. Mostra onde a leitura está, não o que está sendo dito.

### Neutral
- **Tinta de Caneta** (`tinta-caneta`): fundo do player e do ícone. É também a cor do texto sobre o âmbar, tanto no play quanto na palavra destacada.
- **Tinta Elevada** (`tinta-caneta-elevada`): fundo dos seletores e hover dos botões de ícone.
- **Tinta Acesa** (`tinta-caneta-acesa`): trilho do progresso, hover dos seletores e estado pressionado dos botões.
- **Papel** (`papel`): texto principal e ícones do player.
- **Grafite Escuro** (`grafite-escuro`): contorno de 1px dos seletores, com 3,3:1 contra o painel. Garante que voz e velocidade se reconheçam como controles.
- **Grafite** (`grafite`): textos de apoio (dica, "Preparando a leitura…") e as linhas secundárias do ícone.
- **Rosa de Erro** (`rosa-erro`): mensagens de erro no player, legíveis sobre a tinta sem soar como alarme.

### Named Rules
**A Regra do Dedo na Linha.** O âmbar marca só a palavra atual e o play. Se o âmbar aparecer em mais de dois lugares ao mesmo tempo, algo está errado.

**A Regra do Tom Medido.** O que indica posição na página de terceiros precisa ter 3:1 contra a página e contra a faixa. Nenhuma cor única consegue isso em sites claros e escuros, então o leitor mede o tom pela cor do texto da frase (texto claro indica fundo escuro, `lib/tone.ts`) e usa o par de estilos daquele tom. Cada tom é composto à parte, não invertido do outro, e usa só tokens existentes.

**A Regra do Mesmo Marca-texto.** O destaque na página, o anel de progresso e o ícone usam exatamente os mesmos tokens de amarelo e âmbar. Uma nova superfície não ganha um tom próprio.

## Typography

**Body Font:** fonte do sistema (-apple-system, com BlinkMacSystemFont, Segoe UI e system-ui como alternativas).

**Character:** neutra e nativa. A personalidade vem da cor e da forma, não das letras, e o player soa como parte do sistema operacional.

### Hierarchy
Os tamanhos abaixo valem no tamanho padrão do texto do navegador (16px). O código os escreve em `em` a partir do "médio" do navegador, então crescem com a configuração de tamanho da fonte, e a largura do player cresce com o espaço do texto (218px de botões e anel mais 7,54em de status: 316px no padrão).

- **Title** (600, 15px, 1.35): título do painel Ajustes, o único título do sistema.
- **Body** (400, 13px, 1.35): status ("Frase 3 de 988"), seletores de voz e velocidade. Os números usam algarismos tabulares, para não pularem enquanto contam.
- **Label** (400, 11.5px, 1.35): dica de ⌥-clique e textos de apoio, em Grafite.

### Named Rules
**A Regra da Contagem Estável.** Todo número que muda durante a leitura usa `font-variant-numeric: tabular-nums` e separador de milhar do idioma (`toLocaleString`).

## Layout

Tudo mora num bloco fixo a 16px de um canto inferior (o direito por padrão), com largura de até 316px no texto padrão (cresce com o tamanho do texto; a viewport menos 32px em telas estreitas). De baixo para cima:
1. **A cápsula** (64px de altura): o play de 44px dentro do anel de 56px na ponta do canto, frase anterior e próxima ao lado dele, o tempo restante no meio, e ⚙ Ajustes e ✕ na ponta de dentro. No canto direito a cápsula é espelhada (✕ ⚙ tempo ⏮ ⏭ play); no esquerdo, play ⏮ ⏭ tempo ⚙ ✕. "Anterior" fica sempre à esquerda de "próxima". Assim o play fica no mesmo lugar recolhida ou aberta.
2. **Um cartão por vez**, 12px acima da cápsula, com uma setinha apontando para o controle de origem: o painel Ajustes (para o ⚙) ou o cartão de avisos (para o play), com o fim da leitura e os erros.

A ordem no DOM é play, as duas frases, Ajustes e fechar, e o Tab segue do canto para dentro (no lado direito, da direita para a esquerda; por isso ali "próxima" vem antes de "anterior"). Textos longos (erros) quebram linha dentro do cartão; a cápsula não cresce, salvo com o texto do navegador muito grande numa janela estreita, quando o status quebra em duas linhas e ela passa de 64px para uns 78px.

**A Regra do Canto Cedido.** O player ocupa o mínimo do canto da página: só a cápsula fica à vista, e os cartões aparecem quando há algo a dizer ou a ajustar. Enquanto a fala anda, a cápsula recolhe ao play no anel (64px), esmaecido (ver Cápsula). Se o canto atrapalha o site, "Mover para a esquerda" troca de lado, e a escolha fica lembrada por site.

O ritmo segue a escala de 4, 8, 12 e 16px: 4px entre ícones irmãos, 12px entre a cápsula e o cartão, 16px de distância das bordas da janela.

## Elevation & Depth

O player é a única superfície elevada: flutua sobre páginas que a extensão não controla, por isso usa sombra. Dentro dele, a profundidade vem de camadas de tinta (Tinta de Caneta, depois Elevada, depois Acesa), não de sombras.

### Shadow Vocabulary
- **Flutuação do player** (`box-shadow: 0 10px 30px rgba(15, 22, 40, .35), 0 0 0 1px rgba(255, 255, 255, .12)`): sombra difusa deslocada para baixo, mais um contorno claro de 1px que garante a borda sobre sites escuros.

### Named Rules
**A Regra da Superfície Única.** Só o player projeta sombra. Controles internos mudam de tom, nunca de elevação.

## Shapes

As formas são arredondadas e macias: o painel tem cantos de 16px, os controles de 8px e o play é um círculo. O ícone da extensão segue a mesma lógica: um quadrado de cantos de 28px (numa grade de 128px) com barras de pontas totalmente arredondadas, que lembram linhas de texto.

## Components

### Cápsula
Calma e acolhedora. Uma pílula em Tinta de Caneta com o play de 44px dentro de um anel de progresso de 56px: o trilho em Grafite Escuro e o preenchimento em Marca-texto Amarelo, que anima só o `stroke-dashoffset`, em 0,2s com saída suave (`cubic-bezier(.16, 1, .3, 1)`), desligado para quem pede menos movimento. No meio vai o tempo restante ("≈ 14 min", "< 1 min"), estimado pela fala real das frases já ouvidas, em até duas linhas. Com uma voz online paga, o gasto da leitura vem depois dele ("Faltam ≈ 14 min · US$ 0,0123"). "Anterior" e "próxima" são botões de ícone; na última frase, "próxima" fica apagada (`aria-disabled`, para o foco não se perder). Abaixo de 360px de janela, os botões encostam e passam a 28px.

**Preparando a voz.** Se a frase foi pedida e o som não começa em 0,4s, a cápsula diz "Preparando a voz…" em Grafite, é anunciada e não recolhe.

**Voz natural pronta.** Quando o download da voz natural termina, a pílula troca o tempo por "Voz natural pronta" durante 1,5s, aberta, e o leitor de tela ouve o mesmo. É o fecho da maior espera do produto; o som da voz nova é a recompensa, e a pílula só confirma.

**Velocidade pelo teclado.** `−` e `+` trocam o tempo por "Velocidade 1,25×" durante 1,5s, com a cápsula aberta, e o valor é anunciado. Estados curtos ("Preparando a leitura…", "Sem texto") ficam em Grafite.

**Recolhida durante a fala.** 2,5s depois de a fala começar, a cápsula se reduz ao play dentro do anel, um círculo de 64px no canto, com opacidade .7, o mínimo em que o ícone do play mantém 3:1 contra o âmbar sobre qualquer fundo (3,25:1 no branco). O anel continua andando. Ela se abre de novo ao pausar, no fim, num erro, com o painel Ajustes ou um cartão aberto, e quando o foco de teclado entra no player (Tab, ⌥⇧P ou leitor de tela) ou o ponteiro passa sobre ela. As setas de frase, o tempo restante, o ⚙ e o ✕ ficam sem largura, mas continuam focáveis. O clique do mouse no play ou nas setas não segura a cápsula aberta; o foco de teclado sim. O ponteiro parado sobre a cápsula (0,12s; o cursor que só cruza o canto não conta) também a abre, e o play fica no mesmo lugar, então não sai de baixo do cursor. Ela recolhe de novo 1,5s depois de o foco ou o ponteiro sair. Recolher e abrir animam a largura em 0,4s com saída suave (`cubic-bezier(.16, 1, .3, 1)`): o tempo e os ícones encolhem e somem enquanto a pílula se fecha sobre o play. A opacidade muda em 0,3s. O tempo restante fica numa linha só até a pílula terminar de abrir, para não quebrar enquanto ainda é estreito. Para quem pede menos movimento, as duas trocas são instantâneas. A área vazia do bloco deixa o clique passar para a página.

**Teclado.** A cápsula vem primeiro no DOM e os cartões depois (na tela eles ficam acima, por `column-reverse`): o Tab vai do play às ações do cartão. Com o play desativado, o atalho ⌥⇧P foca a ação do cartão (ou o ⚙), e uma ação que some devolve o foco ao play. Esc fecha os Ajustes ou o cartão, com o foco no player ou na página (aí sem mover o foco). O cartão que é o único caminho de volta (sem texto ou sem vozes) não fecha.

### Painel Ajustes
Sobe da cápsula pelo ⚙ (`aria-expanded`), como um diálogo não modal: cresce de 96% a partir da ponta da setinha e sobe 6px em 0,3s (`cubic-bezier(.16, 1, .3, 1)`), com a opacidade em 0,2s. Para quem pede menos movimento, só a opacidade muda. Fechar é instantâneo. Em janela baixa ou com zoom, o conteúdo rola dentro do painel, que nunca passa do topo da tela; enquanto há conteúdo abaixo, a borda de baixo esmaece nos últimos 32px. Tem o título "Ajustes", a voz (com o link "Vozes online…" em Grafite logo abaixo, que abre a página de opções), a velocidade em cinco botões de opção (0,75× a 2×, com o escolhido em Papel, texto em Tinta), a seção "Leitura" (separada por um fio em Tinta Acesa, título em Grafite: pausa extra entre frases e entre parágrafos em botões de opção como os da velocidade, volume num controle deslizante e duas caixas de marcar, rolar a página e realçar a palavra, com o acento em Papel), "Mover para a esquerda/direita" em Grafite e, no rodapé separado por um fio em Tinta Acesa, a lista de atalhos. Fecha com Esc ou com um clique fora, e o foco volta para o ⚙. Pelo teclado, o foco entra na voz. O painel nunca cobre a frase lida: ao abrir, e a cada frase nova com ele aberto, se alguma linha cair sob ele, a página rola a frase até a margem do topo (se puder; com "Rolar a página" desligado, não rola), e o painel para 8px abaixo do fim dela, rolando por dentro, com no mínimo 240px (título, voz e velocidade à vista). Ao fechar, volta à altura inteira.

### Cartão de avisos
Na mesma posição do painel Ajustes, nunca os dois ao mesmo tempo. Mostra o fim da leitura, a página sem texto, os erros (em Rosa de Erro) e, na primeira leitura, a dica do ⌥-clique. Os botões são pílulas Tinta Elevada com contorno em Grafite Escuro: "Tentar de novo" no erro de "sem vozes" e no do primeiro download (repete a mesma escolha; este vem com "Entendi" ao lado e fica na tela mesmo com a leitura andando, até a pessoa agir), "Ler a página toda" no de "nada selecionado" (sem texto carregado o play fica desativado, e este é o caminho de volta) e "Entendi" na dica, nos avisos e no erro de frase, que fica ao menos 6 s à vista.

A pílula repete o estado em poucas palavras ("Sem texto", "Sem vozes", "Fim da leitura"), no máximo 24 caracteres em qualquer idioma, e o cartão traz o motivo por extenso. Cada ideia aparece uma vez.

A dica ("Perdeu uma frase? ⌥-clique nela para ler dali.") só aparece enquanto a leitura anda e o cartão está livre. Sai de cena para sempre quando a pessoa a dispensa, usa o ⌥-clique ou outro aviso (fim, erro) ou o ✕ toma o lugar dela; o "visto" fica em `storage.local` (`hintAltClick`). É a forma de voltar uma frase sem teclado e vale em qualquer foco da página.

### Página de opções
A chave do OpenRouter e o modelo das vozes online. Fica numa página da extensão, e não no painel, para a chave nunca entrar no DOM do site lido. Usa as mesmas superfícies do player: fundo em Tinta de Caneta, campos como o seletor de voz (Tinta Elevada, contorno em Grafite Escuro, cantos de 8px), botões em pílula como os do cartão, textos de apoio em Grafite e foco em Papel. Sem âmbar. O campo da chave nunca mostra a chave salva: só "Chave salva, terminada em 1234". Embaixo, "Gastos com vozes online": o total em destaque, uma nota em Grafite sobre a estimativa, e o histórico numa tabela (data, página com o site em Grafite, modelo com os caracteres em Grafite, custo alinhado à direita em algarismos tabulares, com "≈" enquanto falta o valor exato e "grátis" nos modelos sem custo), separada por fios em Tinta Acesa, e "Apagar histórico" em pílula, que pede confirmação.

### Fim da leitura
A leitura termina com um fecho, não com um sumiço:
- a pílula diz "Fim da leitura" e o cartão de avisos traz só o resumo, "N frases ouvidas em X min", com o tempo real de fala sem contar as pausas (sem cartão quando nenhuma frase foi ouvida); o leitor de tela ouve as duas frases juntas;
- o play vira "Ouvir de novo";
- o anel, já cheio, recebe uma única passada de Papel para Marca-texto (0,9s, `cubic-bezier(.16, 1, .3, 1)`), como o marca-texto chegando ao fim da linha. Ela não acontece para quem pede menos movimento.

Este e o recolhimento da cápsula durante a fala são os únicos movimentos não pedidos pela pessoa em todo o sistema.

### Buttons
- **Play (primário):** círculo de 44px em Âmbar da Palavra, com o ícone em Tinta de Caneta. Fica mais claro no hover, mais escuro quando pressionado e desativado enquanto as vozes carregam.
- **Ícone (Ajustes, fechar):** área de 32px, sem fundo em repouso, com o ícone em Papel. Ganha Tinta Elevada no hover e enquanto o painel está aberto, e Tinta Acesa quando pressionado.
- **Velocidade:** cinco botões de opção numa pílula com contorno em Grafite Escuro; o escolhido fica em Papel com texto em Tinta de Caneta: o âmbar é só do play e da palavra lida. Os dois grupos de pausa usam o mesmo componente. As quatro setas trocam a opção dentro do grupo, e Home e End vão ao 0,75× e ao 2×.
- **Foco:** contorno de 2px em Papel, afastado 2px do controle, em todos os controles. Não usa âmbar, que fica reservado ao play e à palavra lida. No play o contorno fica afastado 6px, para fora do anel de progresso: a 2px ele cairia sobre o Marca-texto do anel (Papel sobre amarelo dá 1,22:1).
- **Ícones:** SVG próprios, preenchidos, numa grade de 24px. Nunca glifos Unicode nem emoji.

### Inputs / Fields
- **Voz:** `select` nativo em Tinta Elevada, com contorno de 1px em Grafite Escuro, cantos de 8px e texto em Papel. O `color-scheme: dark` faz o menu aberto também ficar escuro. Só o idioma da página aparece de início; "Mostrar vozes de outros idiomas…" revela o resto. Os números usam o separador do idioma da interface ("1,5×").

### Progress
- **Anel** em volta do play (raio 26 numa caixa de 56, traço de 3px): trilho em Grafite Escuro (3,3:1 contra a tinta), preenchimento em Marca-texto Amarelo. Para leitores de tela é uma barra de progresso com o texto "Frase N de M", irmã do play (nunca mãe dele: dentro de um progressbar o botão não seria anunciado).

### Destaque no texto
Dois tons, escolhidos frase a frase pela Regra do Tom Medido (`lib/highlight-style.ts`, que o build grava como `highlight.css`). Os números foram medidos sobre branco, creme e cinzas claros, e sobre preto, #1E1E1E, #0D1117, #2B2B2B e #333A45.

| | Site claro | Site escuro |
|---|---|---|
| **Frase** | faixa `destaque-frase` (35%) + sublinhado de 3px em Âmbar Tostado: 3,3:1 ou mais contra a página e a faixa | faixa `destaque-frase-escuro` (20%) + sublinhado de 3px em Marca-texto: 5:1 ou mais contra a faixa, 8:1 contra a página; o texto claro do site fica com 4,6:1 ou mais sobre a faixa |
| **Palavra** | `destaque-palavra` com texto em Tinta de Caneta + sublinhado em Tinta de Caneta, o dedo sob a palavra: 3,2:1 contra o tostado ao lado | `destaque-palavra` com texto em Tinta de Caneta: o bloco âmbar fica com 3:1 ou mais contra a faixa, sem sublinhado próprio |

O sublinhado fica deslocado 0,32em para baixo da faixa, encostado no fundo da página. A faixa é a marca do produto; quem garante o contraste de indicador é o sublinhado (e, no escuro, o bloco da palavra). O texto da palavra em Tinta sobre âmbar fica com 6:1 ou mais nos dois tons.

**A página segue a frase.** Quando a frase lida sai da área livre da janela, a página rola até ela (instantânea para quem pede menos movimento). Se a pessoa rola a página por conta própria (roda, toque, teclado, link), a leitura solta a página e não a puxa de volta. Volta a seguir quando a frase reaparece na área livre, ou quando a pessoa pede a leitura de novo: play depois da pausa, frase anterior ou próxima, ⌥-clique, nova leitura.

## Do's and Don'ts

### Do:
- **Do** usar Âmbar da Palavra só na palavra falada e no botão de play. O foco usa Papel.
- **Do** tirar a dica de um recurso depois que a pessoa já o usou (como a dica do ⌥-clique).
- **Do** reaproveitar os tokens `marca-texto` e `ambar-palavra` em qualquer nova superfície (popup, opções, ícones de loja).
- **Do** manter estados visíveis em todo controle: hover, pressionado, foco em Papel e desativado.
- **Do** mostrar "Preparando a leitura…" assim que o usuário pede a leitura, mesmo antes das vozes chegarem.
- **Do** testar cada mudança visual sobre um site claro e um escuro.

### Don't:
- **Don't** usar glifos Unicode ou emoji como ícones (⏮ ▶ ⏭ viram emoji em alguns sistemas).
- **Don't** alterar o DOM ou o layout da página para destacar texto: só a CSS Custom Highlight API.
- **Don't** animar `width`, `height` ou margens. O anel anima `stroke-dashoffset`. A única exceção é a largura da cápsula ao recolher: um bloco fixo e pequeno, num Shadow DOM, cujo layout não mexe na página.
- **Don't** dar sombra a controles dentro do player. A profundidade interna é feita por tons de tinta.
- **Don't** criar um amarelo ou um laranja novos para outra tela.

## Identity

**O Dedo na Linha**, consolidado (craft-ui `identity`, aprovado em 2026-12-15). A identidade abaixo é a que o código já usa; esta seção a fixa e fecha a deriva. Canvas: [design/canvas.html](design/canvas.html).

**Feels:** alguém acompanhando o texto com o dedo enquanto lê em voz alta; calmo, ao lado da página, nunca por cima

1. Base Tinta #1F2A44, camadas #2C3858 e #3A4769; texto Papel #EEF1F7, apoio Grafite #A9B3C7; profundidade por tom, nunca sombra
2. Âmbar #FF9F1C só no play e na palavra lida; Marca-texto #FFD84D só na frase, no anel e no ícone
3. Fonte do sistema: título 600 15px, rótulo 600 13px, corpo 400 13px, apoio 400 11,5px; números em tabular-nums
4. Raios 16px no cartão, 8px no controle, pílula no resto; espaço entre elementos em 4, 8, 12 e 16px
5. Movimento de .2s a .4s em cubic-bezier(.16, 1, .3, 1), fades em ease-out; nada se move sem pedido, salvo recolher e o fim

**Refuses:** um amarelo ou laranja novo, glifo Unicode ou emoji como ícone, âmbar no foco, sombra em controle interno, mexer no layout da página

### Tokens

O player é Tinta em sites claros e escuros (Waivers, R20); o que muda com o tom é a página e o par de destaque da Regra do Tom Medido.

| Papel | Valor | Token em `lib/tokens.ts` |
|---|---|---|
| tinta | #1F2A44 | `--ink` |
| tinta elevada | #2C3858 | `--ink-2` |
| tinta acesa | #3A4769 | `--ink-3` |
| papel | #EEF1F7 | `--paper` |
| grafite | #A9B3C7 | `--muted` |
| grafite escuro | #6E7A94 | `--borda` |
| marca-texto | #FFD84D | `--marca` |
| âmbar da palavra | #FF9F1C (hover #FFB04A, pressionado #F08A00) | `--ambar`, `--ambar-claro`, `--ambar-fundo` |
| âmbar tostado | #C05A00 | `--ambar-tostado` |
| rosa de erro | #FFB4A8 | `--erro` |
| destaque da palavra | rgba(255, 159, 28, 0.9) | `--palavra` |
| contorno | rgba(255, 255, 255, 0.12) | `--contorno` |
| frase, site claro | rgba(255, 216, 77, 0.35) + sublinhado #C05A00 + palavra sublinhada em #1F2A44 | `--destaque` |
| frase, site escuro | rgba(255, 216, 77, 0.2) + sublinhado #FFD84D + palavra sem sublinhado (transparent) | `--destaque-escuro` |
| página de amostra (canvas) | clara #FFFFFF com texto #222222; escura #0D1117 com texto #C9D1D9 | só no canvas, para medir o destaque |

Tipo: 15px/600 título, 13px/600 rótulo de campo, 13px/400 corpo, 11,5px/400 apoio, em `em` a partir do médio do navegador. Raios: 16px, 8px, pílula (e o círculo do play). Espaço entre elementos: 4, 8, 12, 16px; os 2, 3 e 6px dentro de um controle são geometria dele. Movimento: .2s, .3s, .4s em `cubic-bezier(.16, 1, .3, 1)`, fades em `ease-out`; a passada final de .9s anima a cor (Papel → Marca-texto) e o traço (5px → 3px).

### Migração

Feita em 2026-12-15 (passos 1 a 6): as cores moram em `lib/tokens.ts`; o player as usa como custom properties e `lib/highlight-style.ts` gera o `highlight.css` no build (`wxt.config.ts`, hook `build:publicAssets`). `tokens.sh` depois: 0 literais de cor (eram 9); espaço com 51 de 55 usos em 4·8·12·16, e os 2, 3 e 6px que sobram são geometria interna dos controles.

Passo 7, feito em 2026-12-15: o painel Ajustes cede altura para não cobrir a frase lida (`clearSentence` em `lib/viewport.ts`) e esmaece a borda de baixo enquanto ainda rola.

## Waivers

Gates de estilo (Reflex) que o Craft UI dispensou nesta superfície, com o motivo.

| Gate | Screen | Reason | Date |
|---|---|---|---|
| R13 | Player › fim da leitura | a passada única de 0,9s do anel (Papel para Marca-texto) é o fecho de uma leitura de minutos, roda uma vez e some com menos movimento | 2026-12-14 |
| R17 | Player (STYLE) | a geometria é fixa em px pelos componentes (cápsula 64, anel 56, play 44, ícone 32) e o ritmo de 4, 8, 12 e 16 está escrito em 27 pontos de uma folha só; não há tokens de espaçamento no CSS a que ligar | 2026-12-14 |
| R20 | Player › `color-scheme: dark` | a cápsula é Tinta de Caneta em sites claros e escuros; o `color-scheme` só escurece o menu da voz, a barra de rolagem e o controle de volume dentro dela | 2026-12-14 |
