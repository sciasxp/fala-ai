// A página segue a frase lida até a pessoa rolar por conta própria. Aí a leitura solta a página e volta a segui-la
// quando a frase reaparece na área livre, ou quando a pessoa pede a leitura de novo (play, frase anterior ou
// próxima, ⌥-clique, nova leitura). Decide também quanto rolar a cada frase; o Leitor mede a página e aplica o resultado.

import { clearSentence, needsScroll, type Box, type Room } from './viewport';

// Conta como rolagem da pessoa a da janela que vem logo depois de um gesto dela fora do player (roda, toque, tecla,
// clique num link ou na barra). A rolagem da leitura não vem de gesto; a de uma barra lateral não rola a janela.
const USER_SCROLL_MS = 500;

/** O que o Leitor mediu na página para a frase que acabou de ser destacada. */
export interface Framing {
  /** O ajuste "rolar com a leitura". */
  autoScroll: boolean;
  /** O retângulo de cada linha da frase. */
  lines: Box[];
  /** O topo da frase na janela. */
  top: number;
  /** A área ocupada pelo player (pílula, Ajustes ou cartão). */
  dock: Box | null;
  settingsOpen: boolean;
  viewportH: number;
  /** Quanto a página ainda rola, para cima e para baixo. */
  room: Room;
}

/** O que o Leitor aplica: `scroll` pixels de rolagem (0 não rola) e, com os Ajustes abertos, o painel até `bottom`. */
export type Move = { kind: 'scroll'; scroll: number } | { kind: 'fit'; scroll: number; bottom: number };

export function createFollow(now: () => number = () => performance.now()) {
  let following = true;
  let gestureAt = -Infinity;
  return {
    /** A pessoa pediu a leitura (ou ligou a rolagem): volta a seguir. */
    resume() {
      following = true;
      gestureAt = -Infinity; // o gesto que pediu a leitura (⌥-clique) não solta a rolagem que vem dele
    },
    /** A pessoa agiu na página, fora do player. */
    gesture() {
      gestureAt = now();
    },
    /** A janela rolou. */
    scrolled() {
      if (now() - gestureAt < USER_SCROLL_MS) following = false;
    },
    /** A frase foi destacada: o que rolar, ou `null` para deixar a página como está. */
    move(f: Framing): Move | null {
      if (f.autoScroll && !following && !needsScroll(f.lines, null, f.viewportH)) following = true; // à vista de novo
      const moving = f.autoScroll && following;
      if (f.settingsOpen && f.dock) {
        // Ajustes abertos sobre a frase: ela sobe até a margem do topo (se a página deixar) e o painel cede o resto.
        // Rolar não basta: o painel pode ter quase a altura da janela, e no topo da página não há para onde subir.
        const fit = clearSentence(f.lines, f.dock, moving ? f.room : { up: 0, down: 0 });
        if (fit) return { kind: 'fit', ...fit };
      }
      if (!moving || !needsScroll(f.lines, f.dock, f.viewportH)) return null;
      return { kind: 'scroll', scroll: f.top - f.viewportH / 3 };
    },
  };
}
