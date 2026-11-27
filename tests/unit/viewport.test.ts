import { describe, expect, it } from 'vitest';
import { needsScroll, scrollsPage, type Box } from '../../lib/viewport';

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
