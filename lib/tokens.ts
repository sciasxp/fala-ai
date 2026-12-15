// Cores do Fala Aí, num lugar só (DESIGN.md › Identity). O player as usa como custom properties no Shadow DOM; o
// destaque na página (highlight-style.ts) recebe os valores já resolvidos, porque o ::highlight não lê as variáveis
// do player. A fonte fica escrita como declarações de CSS para o inventário de tokens lê-las como definições.

export const COLOR_TOKENS = `
  --ink: #1F2A44; --ink-2: #2C3858; --ink-3: #3A4769;
  --paper: #EEF1F7; --muted: #A9B3C7; --borda: #6E7A94; --marca: #FFD84D; --ambar: #FF9F1C; --erro: #FFB4A8;
  --ambar-claro: #FFB04A; --ambar-fundo: #F08A00;
  --ambar-tostado: #C05A00; /* sublinhado da frase em sites claros */
  --destaque: rgba(255, 216, 77, .35); /* destaque-frase: a faixa de marca-texto em sites claros */
  --destaque-escuro: rgba(255, 216, 77, .2); /* a mesma faixa em sites escuros */
  --palavra: rgba(255, 159, 28, .9); /* destaque-palavra: o âmbar da palavra dita */
  --contorno: rgba(255, 255, 255, .12); /* o fio claro de 1px que garante a borda sobre sites escuros */
`;

/** Os mesmos valores por nome (sem o `--`), para o CSS que não enxerga as variáveis do player. */
export const COLOR: Readonly<Record<string, string>> = Object.fromEntries(
  [...COLOR_TOKENS.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]!.trim()]),
);
