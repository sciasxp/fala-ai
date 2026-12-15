// Cores do Fala Aí, num lugar só (DESIGN.md › Identity, A Fita). O player e a página de opções as usam como custom
// properties: FITA_TOKENS no claro e FITA_TOKENS_DARK dentro de `@media (prefers-color-scheme: dark)`. O destaque na
// página (highlight-style.ts) recebe os valores já resolvidos de FITA_DESTAQUE, porque o ::highlight não lê as
// variáveis do player e o tom dele é o do site, não o do sistema. A fonte fica escrita como declarações de CSS para o
// inventário de tokens lê-las como definições.

export const FITA_TOKENS = `
  --fita: #F7F3E8; --fita-2: #EBE5D3; --fita-3: #DDD5BF; --tinta: #1C1A16; --apoio: #5C584C; --linha: #8A8470;
  --verde: #0B7A55; --verde-claro: #096B4A; --verde-fundo: #075A3E; --sobre-verde: #FFFFFF; --erro: #A8321C;
  --contorno: rgba(28, 26, 22, .22); --sombra: 0 6px 18px rgba(28, 26, 22, .18);
`;

export const FITA_TOKENS_DARK = `
  --fita: #1E1C17; --fita-2: #2A2721; --fita-3: #38342C; --tinta: #F2EEE2; --apoio: #B3AE9F; --linha: #7F7A6B;
  --verde: #4FD1A0; --verde-claro: #6FE0B5; --verde-fundo: #38B88A; --sobre-verde: #0E1B15; --erro: #FF9E86;
  --contorno: rgba(255, 255, 255, .14); --sombra: 0 6px 18px rgba(0, 0, 0, .5);
`;

/** O destaque na página, por tom do site (não do sistema): faixa, sublinhado de 3px, bloco da palavra e o texto nele. */
export const FITA_DESTAQUE = {
  light: { faixa: 'rgba(11, 122, 85, .16)', linha: '#0B7A55', palavra: '#0B7A55', sobre: '#FFFFFF' },
  dark: { faixa: 'rgba(79, 209, 160, .2)', linha: '#4FD1A0', palavra: '#4FD1A0', sobre: '#0E1B15' },
} as const;
