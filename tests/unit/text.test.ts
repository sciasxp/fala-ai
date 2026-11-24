import { describe, expect, it } from 'vitest';
import { clipSpans, isBracketed, lastAtOrBefore, segmentSentences, wordLengthAt } from '../../lib/text';

const slices = (text: string) => segmentSentences(text, 'pt-BR').map((s) => text.slice(s.start, s.end));

describe('segmentSentences', () => {
  it('quebra no separador de bloco, mesmo sem pontuação', () => {
    expect(slices('Uma tarde no parque\nO sol brilhava.  As crianças corriam.')).toEqual([
      'Uma tarde no parque',
      'O sol brilhava.',
      'As crianças corriam.',
    ]);
  });

  it('não quebra em número com vírgula decimal', () => {
    expect(slices('Custa 3,5 mil reais. Fim.')).toEqual(['Custa 3,5 mil reais.', 'Fim.']);
  });

  it('descarta trechos sem letras nem números', () => {
    expect(slices('Oi.\n — \n…\nTchau.')).toEqual(['Oi.', 'Tchau.']);
  });

  it('não quebra depois de abreviação de título ("Sr.", "Dr."), só na mesma linha', () => {
    expect(slices('O Sr. Silva chegou. A Dra. Ana saiu. Fim.')).toEqual(['O Sr. Silva chegou.', 'A Dra. Ana saiu.', 'Fim.']);
    const en = 'Dr. Patel said no. Mrs. Lee and Gen. Grant met on Sept. 3 in St. Louis. They left, etc. Then rain.';
    expect(segmentSentences(en, 'en-US').map((s) => en.slice(s.start, s.end))).toEqual([
      'Dr. Patel said no.', 'Mrs. Lee and Gen. Grant met on Sept. 3 in St. Louis.', 'They left, etc.', 'Then rain.',
    ]);
    expect(slices('Falou com o Dr.\nPedro chegou.')).toEqual(['Falou com o Dr.', 'Pedro chegou.']);
  });

  it('offsets apontam para o texto original', () => {
    const text = '  Olá mundo.  ';
    const [s] = segmentSentences(text, 'pt-BR');
    expect(s).toEqual({ start: 2, end: 12 });
  });
});

describe('wordLengthAt', () => {
  it('mede a palavra a partir do índice', () => {
    expect(wordLengthAt('poesia brasileira', 7, 'pt-BR')).toBe('brasileira'.length);
    expect(wordLengthAt('poesia brasileira', 2, 'pt-BR')).toBe('esia'.length);
  });
});

describe('lastAtOrBefore', () => {
  const items = [{ start: 0 }, { start: 5 }, { start: 9 }];
  it.each([
    [-1, -1],
    [0, 0],
    [4, 0],
    [5, 1],
    [100, 2],
  ])('offset %i → índice %i', (off, idx) => {
    expect(lastAtOrBefore(items, off)).toBe(idx);
  });
  it('lista vazia → -1', () => expect(lastAtOrBefore([], 3)).toBe(-1));
});

describe('isBracketed', () => {
  it.each(['[1]', ' [editar | editar código-fonte] ', '[carece de fontes]'])('"%s" é nota', (t) => {
    expect(isBracketed(t)).toBe(true);
  });
  it.each(['m²', '[1] texto', 'texto'])('"%s" não é nota', (t) => {
    expect(isBracketed(t)).toBe(false);
  });
});

describe('clipSpans', () => {
  const spans = [{ start: 0, end: 10 }, { start: 11, end: 20 }, { start: 21, end: 30 }];
  it('mantém só os spans que tocam o intervalo, cortados nas bordas', () => {
    expect(clipSpans(spans, { start: 5, end: 15 })).toEqual([{ start: 5, end: 10 }, { start: 11, end: 15 }]);
  });
  it('intervalo entre spans → vazio', () => expect(clipSpans(spans, { start: 10, end: 11 })).toEqual([]));
});
