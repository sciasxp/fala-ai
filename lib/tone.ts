// Tom do fundo da página onde está a frase. O CSS do destaque não sabe a cor de fundo do site, mas a cor do texto
// diz o tom: texto claro está sobre fundo escuro. O fundo em si pode ser imagem, gradiente ou transparente até o <html>.

export type Tone = 'light' | 'dark';

/** Luminância relativa (WCAG) de uma cor CSS computada, ou null se não for rgb()/rgba(). */
export function luminance(color: string): number | null {
  const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(color);
  if (!m) return null;
  const [r, g, b] = [m[1], m[2], m[3]].map((v) => {
    const c = Number(v) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** Texto acima de ~#A9A9A9 só é legível em fundo escuro. Cor que não dá para ler: assume fundo claro, o caso comum. */
export function toneOfText(color: string): Tone {
  const l = luminance(color);
  return l !== null && l > 0.4 ? 'dark' : 'light';
}
