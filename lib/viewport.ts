// Decide se a frase lida precisa rolar para a área livre da janela (fora das barras do site e da cápsula).

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const TOP_MARGIN = 60; // abaixo de barras fixas do site
const BOTTOM_MARGIN = 140; // acima da cápsula

/** `lines`: o retângulo de cada linha da frase; `dock`: a área ocupada pelo player (pílula, Ajustes ou cartão). */
export function needsScroll(lines: Box[], dock: Box | null, viewportH: number): boolean {
  if (!lines.length) return false;
  const top = Math.min(...lines.map((l) => l.top));
  const bottom = Math.max(...lines.map((l) => l.bottom));
  if (top < TOP_MARGIN || bottom > viewportH - BOTTOM_MARGIN) return true;
  // Ajustes e cartões sobem da pílula e podem cobrir a frase: confere linha por linha, não a caixa inteira.
  return !!dock && lines.some((l) => l.right > dock.left && l.left < dock.right && l.bottom > dock.top && l.top < dock.bottom);
}

const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);

/** A tecla rola a página? Num campo de texto ela edita em vez de rolar. */
export function scrollsPage(key: string, target: Element | null): boolean {
  return SCROLL_KEYS.has(key) && !target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}
