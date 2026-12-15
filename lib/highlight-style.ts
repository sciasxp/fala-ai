// O CSS que o background injeta na página lida (highlight.css, gerado no build pelo wxt.config.ts a partir daqui).
// A Fita (DESIGN.md › Identity): o mesmo verde do play e do anel, em faixa, sublinhado de 3px e bloco da palavra.
// O CSS não sabe a cor de fundo do site; o leitor mede o tom pela cor do texto da frase (lib/tone.ts) e registra os
// destaques com ou sem o sufixo -dark. Cada tom garante 3:1 (WCAG 1.4.11) para a frase e para a palavra, contra a
// página e contra a faixa, medido sobre fundos branco, creme, cinza, preto e cinza-azulado escuro.

import { FITA_DESTAQUE } from './tokens';

const { light, dark } = FITA_DESTAQUE;

export const HIGHLIGHT_CSS = `/* Gerado de lib/highlight-style.ts e lib/tokens.ts: edite lá. */

/* Fundo claro. Frase: o sublinhado verde de 3px carrega o contraste (3,8:1 a 5,3:1 contra a página, 3,1:1 ou mais contra
   a faixa); a faixa é a marca. Palavra: o bloco verde com texto branco (5,3:1), sobre a mesma linha. */
::highlight(fala-sentence) {
  background-color: ${light.faixa};
  text-decoration: underline 3px ${light.linha};
  text-underline-offset: 0.32em;
}
::highlight(fala-word) {
  background-color: ${light.palavra};
  color: ${light.sobre};
  text-decoration: underline 3px ${light.linha};
  text-underline-offset: 0.32em;
}

/* Fundo escuro. Sublinhado e bloco no verde claro (6:1 ou mais contra a página, 4:1 ou mais contra a faixa); o texto
   no bloco é o verde-tinta escuro (9,2:1). */
::highlight(fala-sentence-dark) {
  background-color: ${dark.faixa};
  text-decoration: underline 3px ${dark.linha};
  text-underline-offset: 0.32em;
}
::highlight(fala-word-dark) { background-color: ${dark.palavra}; color: ${dark.sobre}; }

/* ⌥ pressionado com o player aberto: o cursor vira um dedo, porque o ⌥-clique pula a leitura para o trecho. Sobre o
   próprio player, onde o ⌥-clique não faz nada, cada controle mantém o seu cursor. */
html.fala-ai-alt, html.fala-ai-alt * { cursor: pointer !important; }
html.fala-ai-alt #fala-ai-host { cursor: auto !important; }
`;
