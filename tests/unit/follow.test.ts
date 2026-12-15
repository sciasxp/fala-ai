import { describe, expect, it } from 'vitest';
import { createFollow, type Framing } from '../../lib/follow';
import type { Box } from '../../lib/viewport';

const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom });
const H = 900; // a área livre vai de 60 a 760
const inView = box(100, 300, 600, 330);
const below = box(100, 800, 600, 830);

/** A frase abaixo da área livre, sem painel; cada teste muda só o que importa. */
const frame = (over: Partial<Framing> = {}): Framing => ({
  autoScroll: true, lines: [below], top: 800, dock: null, settingsOpen: false, viewportH: H, room: { up: 1000, down: 1000 },
  ...over,
});

/** O seguidor com um relógio que o teste move. */
function setup() {
  let t = 1000;
  return { follow: createFollow(() => t), at: (ms: number) => void (t = ms) };
}

/** A pessoa rola a página por conta própria: um gesto e, `after` ms depois, a rolagem da janela. */
function release(s: ReturnType<typeof setup>, after = 50) {
  s.follow.gesture();
  s.at(1000 + after);
  s.follow.scrolled();
}

describe('seguir a frase', () => {
  it('segue por padrão: a frase fora da área livre sobe até um terço da janela', () => {
    expect(setup().follow.move(frame())).toEqual({ kind: 'scroll', scroll: 500 });
  });

  it('a frase na área livre não rola', () => {
    expect(setup().follow.move(frame({ lines: [inView], top: 300 }))).toBeNull();
  });

  it('frase sem retângulos (texto escondido) não rola', () => {
    expect(setup().follow.move(frame({ lines: [], top: 0 }))).toBeNull();
  });

  it('o painel sobre a frase faz rolar, mesmo com a frase na área livre', () => {
    const lines = [box(100, 400, 600, 430)];
    expect(setup().follow.move(frame({ lines, top: 400, dock: box(0, 380, 700, 880) }))).toEqual({ kind: 'scroll', scroll: 100 });
  });
});

describe('soltar a página', () => {
  it('um gesto fora do player e a rolagem logo depois soltam: a frase seguinte não rola', () => {
    const s = setup();
    release(s);
    expect(s.follow.move(frame())).toBeNull();
  });

  it('a rolagem sem gesto (a da própria leitura) não solta', () => {
    const s = setup();
    s.at(1500);
    s.follow.scrolled();
    expect(s.follow.move(frame())).toEqual({ kind: 'scroll', scroll: 500 });
  });

  it('a janela é de meio segundo: aos 499 ms a rolagem é da pessoa, aos 500 ms não', () => {
    const early = setup();
    release(early, 499);
    expect(early.follow.move(frame())).toBeNull();
    const late = setup();
    release(late, 500);
    expect(late.follow.move(frame())).toEqual({ kind: 'scroll', scroll: 500 });
  });

  it('pedir a leitura de novo volta a seguir', () => {
    const s = setup();
    release(s);
    s.follow.resume();
    expect(s.follow.move(frame())).toEqual({ kind: 'scroll', scroll: 500 });
  });

  it('o gesto que pediu a leitura não solta a rolagem que vem dele', () => {
    const s = setup();
    s.follow.gesture(); // o ⌥-clique
    s.follow.resume();
    s.at(1050);
    s.follow.scrolled(); // a rolagem até a frase clicada
    expect(s.follow.move(frame())).toEqual({ kind: 'scroll', scroll: 500 });
  });

  it('solta, a frase que reaparece na área livre volta a ser seguida', () => {
    const s = setup();
    release(s);
    expect(s.follow.move(frame({ lines: [inView], top: 300 }))).toBeNull();
    expect(s.follow.move(frame())).toEqual({ kind: 'scroll', scroll: 500 });
  });

  it('com a rolagem desligada nada rola, e a frase à vista não faz voltar a seguir', () => {
    const s = setup();
    expect(s.follow.move(frame({ autoScroll: false }))).toBeNull();
    release(s);
    expect(s.follow.move(frame({ autoScroll: false, lines: [inView], top: 300 }))).toBeNull();
    expect(s.follow.move(frame())).toBeNull(); // ligada de novo, ainda solta
  });
});

describe('Ajustes abertos', () => {
  const dock = box(660, 16, 976, 884); // o painel quase da altura da janela
  const covered = [box(100, 500, 900, 530)];

  it('o painel sobre a frase: a frase sobe até a margem do topo e o painel para no fim dela', () => {
    expect(setup().follow.move(frame({ settingsOpen: true, dock, lines: covered, top: 500 }))).toEqual({ kind: 'fit', scroll: 440, bottom: 90 });
  });

  it('com a rolagem desligada o painel cede, mas a página não rola', () => {
    expect(setup().follow.move(frame({ settingsOpen: true, dock, lines: covered, top: 500, autoScroll: false }))).toEqual({ kind: 'fit', scroll: 0, bottom: 530 });
  });

  it('com a página solta o painel cede, mas a página não rola', () => {
    const s = setup();
    release(s);
    const lines = [box(100, 800, 900, 830)]; // fora da área livre: não volta a seguir
    expect(s.follow.move(frame({ settingsOpen: true, dock: box(660, 700, 976, 884), lines, top: 800 }))).toEqual({ kind: 'fit', scroll: 0, bottom: 830 });
  });

  it('o painel não cobre a frase: vale a regra de sempre', () => {
    expect(setup().follow.move(frame({ settingsOpen: true, dock }))).toEqual({ kind: 'scroll', scroll: 500 });
  });

  it('a página só rola o que tem', () => {
    const room = { up: 0, down: 100 };
    expect(setup().follow.move(frame({ settingsOpen: true, dock, lines: covered, top: 500, room }))).toEqual({ kind: 'fit', scroll: 100, bottom: 430 });
  });
});
