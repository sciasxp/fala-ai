// O CSS que o background injeta na página lida (highlight.css, gerado no build pelo wxt.config.ts a partir daqui).
// Mesmas cores do player e do ícone (lib/tokens.ts): marca-texto na frase, âmbar na palavra.
// O CSS não sabe a cor de fundo do site; o leitor mede o tom pela cor do texto da frase (lib/tone.ts) e registra os
// destaques com ou sem o sufixo -dark. Cada tom garante 3:1 (WCAG 1.4.11) para a frase e para a palavra, contra a
// página e contra a faixa, medido sobre fundos branco, creme, cinza, preto e cinza-azulado escuro.

import { COLOR } from './tokens';

export const HIGHLIGHT_CSS = `/* Gerado de lib/highlight-style.ts e lib/tokens.ts: edite lá. */

/* Fundo claro. Frase: o sublinhado em Âmbar Tostado carrega o contraste (3,3:1 ou mais contra página e faixa); a faixa
   é a marca. Palavra: o âmbar fica a só 1,6:1 da faixa, então o sublinhado vira Tinta de Caneta sob a palavra, o dedo
   na linha (3,2:1 contra o tostado ao lado, 10:1 ou mais contra a página). */
::highlight(fala-sentence) {
  background-color: ${COLOR.destaque};
  text-decoration: underline 3px ${COLOR['ambar-tostado']};
  text-underline-offset: 0.32em;
}
::highlight(fala-word) {
  background-color: ${COLOR.palavra};
  color: ${COLOR.ink};
  text-decoration: underline 3px ${COLOR.ink};
  text-underline-offset: 0.32em;
}

/* Fundo escuro. O tostado some contra a faixa (1,4:1), então o sublinhado da frase é o próprio Marca-texto (5:1 ou
   mais contra a faixa, 8:1 ou mais contra a página). A faixa cai para 20%: o texto claro do site ganha contraste e a
   palavra em âmbar se destaca dela com 3:1 ou mais, sem precisar de um sublinhado próprio. */
::highlight(fala-sentence-dark) {
  background-color: ${COLOR['destaque-escuro']};
  text-decoration: underline 3px ${COLOR.marca};
  text-underline-offset: 0.32em;
}
::highlight(fala-word-dark) { background-color: ${COLOR.palavra}; color: ${COLOR.ink}; }

/* ⌥ pressionado com o player aberto: o cursor vira um dedo, porque o ⌥-clique pula a leitura para o trecho. Sobre o
   próprio player, onde o ⌥-clique não faz nada, cada controle mantém o seu cursor. */
html.fala-ai-alt, html.fala-ai-alt * { cursor: pointer !important; }
html.fala-ai-alt #fala-ai-host { cursor: auto !important; }
`;
