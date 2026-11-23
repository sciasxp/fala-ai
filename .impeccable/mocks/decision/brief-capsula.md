# Brief confirmado: player em Cápsula de canto

Confirmado pelo usuário em 2026-11-18 (`/impeccable shape`). A referência que o build tem de seguir é `5-capsula-de-canto.png`, e o build parte dessa imagem (comp-first).

## Para quem e para quê
Quem ouve acompanhando o texto com os olhos (modo Operate). O player é uma ferramenta de apoio e não pode tirar a atenção da página.

## O que precisa entregar
Começar ou pausar com um clique e saber, com uma olhada, quanto falta. Voz e velocidade mudam raramente.

## Estrutura
- **A cápsula passa a ser o player padrão:** uma pílula de uma linha com cerca de 300px, contendo:
  - o play âmbar dentro do anel de progresso em marca-texto;
  - "≈ N min restantes";
  - ⚙ Ajustes;
  - ✕.
- **Sem estado "recolhido"** e sem o botão de recolher, porque o padrão já é compacto. _(Revisto em 2026-11-19: a cápsula passou a recolher sozinha durante a fala, ao play no anel esmaecido. Continua sem botão de recolher. Ver DESIGN.md › Cápsula.)_
- **Sem botões de frase anterior e próxima na pílula** (decisão do usuário). Pular frase continua pelo ←/→ e pelo ⌥-clique.
- **⚙ abre o painel Ajustes para cima.** Ele traz:
  - a voz, com os grupos e o "Mais vozes" de `lib/voices.ts`;
  - a velocidade em botões de opção com **5 valores: 0,75× · 1× · 1,25× · 1,5× · 2×** (decisão do usuário; 2,5× e 3× saem);
  - "Mover para a esquerda/direita";
  - no rodapé, a lista de atalhos (⌥⇧P · Espaço · ← → · − +).

  Esc ou um clique fora fecham o painel, e o foco volta para o ⚙.
- **Tempo restante:** os caracteres que faltam divididos pela velocidade real de fala. Começa estimado e se ajusta com o que já foi lido na sessão. Formatos: "≈ N min restantes" ou "menos de 1 min".

## Estados
Todos aparecem dentro da pílula ou num cartão que sobe acima dela, na mesma posição do painel Ajustes.

| Estado | Como aparece |
|---|---|
| Carregando | "Preparando…", com o play desativado |
| Lendo / pausado | Tempo restante e o anel avançando |
| Fim | Cartão "Fim da leitura: N frases em X min"; o play vira "Ouvir de novo"; a passada de marca-texto vai para o anel |
| Erro | Cartão com a mensagem. O erro de "sem vozes" ganha o botão "Tentar de novo" |
| Página vazia | "Nada para ler", com o play desativado |

## O que continua igual
- A paleta, os tokens e a "Regra do Dedo na Linha".
- O destaque na página e o ⌥-clique.
- O lado lembrado por site.
- O atalho ⌥⇧P, que agora foca a pílula.
- Para leitores de tela: região "Fala Aí", anúncios só das mudanças de estado e os atalhos declarados (`aria-keyshortcuts`).
- Os testes de ponta a ponta, que precisam ser adaptados aos controles novos.

## Ficam resolvidos no novo formato (da crítica de 2026-11-18, nota 27/40)
- Os botões pequenos demais somem junto com a linha de controles.
- A borda dos seletores e o foco passam para o painel Ajustes.
- Os atalhos ficam visíveis no rodapé do painel Ajustes.
- O fechar devolve o foco para onde ele estava antes.

## Fora deste trabalho
- **colorize:** destaque da frase com pelo menos 3:1.
- **polish:** as frases antigas do DESIGN.md e do PRODUCT.md, que ainda diz que a interface só existe em pt-BR.
- Ao terminar o build, o DESIGN.md precisa ser atualizado (`/impeccable document`): sai o painel de duas linhas, entra a cápsula.
