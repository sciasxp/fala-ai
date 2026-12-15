import { describe, expect, it } from 'vitest';
import { clearSentence, needsScroll, scrollsPage, type Box } from '../../lib/viewport';

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const H = 800;
const dock = box(660, 380, 976, 784); // Ajustes aberto no canto inferior direito

describe('needsScroll', () => {
  it('não rola quando a frase está na área livre', () => {
    expect(needsScroll([box(100, 300, 600, 330)], null, H)).toBe(false);
  });

  it('rola quando a frase está perto demais do topo ou do rodapé', () => {
    expect(needsScroll([box(100, 40, 600, 70)], null, H)).toBe(true);
    expect(needsScroll([box(100, 700, 600, 730)], null, H)).toBe(true);
  });

  it('rola quando o painel cobre uma linha da frase', () => {
    expect(needsScroll([box(500, 400, 900, 430)], dock, H)).toBe(true);
  });

  it('não rola quando o painel está do outro lado da página', () => {
    expect(needsScroll([box(40, 400, 600, 430)], dock, H)).toBe(false);
  });

  it('confere linha por linha: só a segunda linha cai sob o painel', () => {
    const lines = [box(100, 300, 900, 330), box(100, 400, 800, 430)];
    expect(needsScroll(lines, dock, H)).toBe(true);
    expect(needsScroll([box(100, 300, 900, 330)], dock, H)).toBe(false); // a primeira, sozinha, fica acima
  });

  it('frase sem retângulos (texto escondido) não rola', () => {
    expect(needsScroll([], dock, H)).toBe(false);
  });
});

describe('clearSentence', () => {
  const tall = box(660, 16, 976, 784); // Ajustes quase da altura da janela
  const free = { up: 2000, down: 2000 };

  it('não faz nada quando o painel não cobre a frase', () => {
    expect(clearSentence([box(40, 400, 600, 430)], tall, free)).toBeNull();
    expect(clearSentence([], tall, free)).toBeNull();
  });

  it('a frase sobe até a margem do topo, e o painel para no fim dela', () => {
    expect(clearSentence([box(100, 500, 900, 530), box(100, 530, 700, 560)], tall, free)).toEqual({ scroll: 440, bottom: 120 });
  });

  it('no topo da página não há para onde subir: só o painel cede', () => {
    expect(clearSentence([box(100, 180, 900, 210)], tall, { up: 0, down: 0 })).toEqual({ scroll: 0, bottom: 210 });
  });

  it('a rolagem respeita o que a página tem', () => {
    expect(clearSentence([box(100, 500, 900, 530)], tall, { up: 0, down: 100 })).toEqual({ scroll: 100, bottom: 430 });
    expect(clearSentence([box(100, 20, 900, 50)], tall, { up: 10, down: 0 })).toEqual({ scroll: -10, bottom: 60 });
  });
});

describe('scrollsPage', () => {
  // Sem DOM nos testes: o alvo só precisa responder ao closest.
  const at = (inField: boolean) => ({ closest: () => (inField ? {} : null) }) as unknown as Element;

  it('as teclas de rolagem rolam a página fora de campos de texto', () => {
    for (const key of ['PageDown', 'PageUp', 'Home', 'End', 'ArrowDown', 'ArrowUp', ' ']) expect(scrollsPage(key, at(false))).toBe(true);
    expect(scrollsPage('PageDown', null)).toBe(true);
  });

  it('num campo de texto a tecla edita em vez de rolar', () => {
    expect(scrollsPage(' ', at(true))).toBe(false);
    expect(scrollsPage('End', at(true))).toBe(false);
  });

  it('as outras teclas não rolam', () => {
    for (const key of ['ArrowLeft', 'ArrowRight', 'Enter', 'Tab', 'a']) expect(scrollsPage(key, at(false))).toBe(false);
  });
});
