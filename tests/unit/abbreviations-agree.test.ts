import { describe, expect, it } from 'vitest';
import { ABBREVIATIONS } from '../../lib/neural/normalize';
import { TITLES } from '../../lib/neural/normalize-en';
import { segmentSentences } from '../../lib/text';

// O divisor de frases (TITLE_END em lib/text.ts) e os normalizadores têm listas próprias de abreviações. Se o divisor
// corta depois de uma abreviação que o normalizador expande, a frase sai com pausa e o normalizador não vê o nome.

const cap = (w: string) => w[0]!.toUpperCase() + w.slice(1);

describe('abreviações: o divisor de frases concorda com os normalizadores', () => {
  it('en: todo título que o normalizador expande antes de um nome segura a frase', () => {
    for (const t of Object.keys(TITLES)) {
      const text = `Then ${cap(t)}. Patel arrived.`;
      expect(segmentSentences(text, 'en-US'), text).toHaveLength(1);
    }
  });

  /** Costumam vir antes de número ("pág. 3", "art. 5"), onde o Intl.Segmenter não corta, e podem fechar frase. */
  const BEFORE_NUMBER = new Set(['pág', 'págs', 'art', 'arts', 'tel', 'obs', 'aprox']);

  it('pt: toda abreviação de título que o normalizador expande segura a frase antes de um nome', () => {
    for (const a of Object.keys(ABBREVIATIONS).filter((k) => !BEFORE_NUMBER.has(k))) {
      const text = `Então ${cap(a)}. Silva chegou.`;
      expect(segmentSentences(text, 'pt-BR'), text).toHaveLength(1);
    }
  });

  it('pt: as que vêm antes de número não cortam a frase', () => {
    for (const a of BEFORE_NUMBER) {
      const text = `Veja ${a}. 3 do texto.`;
      expect(segmentSentences(text, 'pt-BR'), text).toHaveLength(1);
    }
  });

  it('toda abreviação do normalizador pt está classificada (título ou antes de número)', () => {
    // Uma abreviação nova no normalizador cai no teste de título; esta garante que a lista de exceções não envelhece.
    for (const a of BEFORE_NUMBER) expect(Object.keys(ABBREVIATIONS)).toContain(a);
  });
});
