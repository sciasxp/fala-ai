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
  return !!dock && covers(dock, lines);
}

const covers = (dock: Box, lines: Box[]) =>
  lines.some((l) => l.right > dock.left && l.left < dock.right && l.bottom > dock.top && l.top < dock.bottom);

/** Quanto a página pode rolar agora: para cima (até o topo) e para baixo (até o fim). */
export interface Room {
  up: number;
  down: number;
}

/**
 * Ajustes abertos sobre a frase lida: a página rola para a frase subir até a margem do topo (o que `room` deixar), e o
 * painel não passa do fim dela. Devolve a rolagem e onde a frase termina depois dela; `null` se o painel não a cobre.
 */
export function clearSentence(lines: Box[], dock: Box, room: Room): { scroll: number; bottom: number } | null {
  if (!lines.length || !covers(dock, lines)) return null;
  const top = Math.min(...lines.map((l) => l.top));
  const bottom = Math.max(...lines.map((l) => l.bottom));
  const scroll = Math.max(-room.up, Math.min(room.down, top - TOP_MARGIN));
  return { scroll, bottom: bottom - scroll };
}

const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);

/** A tecla rola a página? Num campo de texto ela edita em vez de rolar. */
export function scrollsPage(key: string, target: Element | null): boolean {
  return SCROLL_KEYS.has(key) && !target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
}
