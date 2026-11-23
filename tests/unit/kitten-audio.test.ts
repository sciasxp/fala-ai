// Estilo, pós-processamento dos trechos do Kitten e leitor de .npz. O .npz de verdade (bench/models/kitten-mini/,
// fora do git) é conferido contra os .bin que o kitten_ref.py tirou do mesmo arquivo com o numpy.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { finishChunk, styleFor, withGaps } from '../../lib/neural/kitten';
import { readNpz } from '../../lib/neural/npz';

describe('estilo', () => {
  const pack = Float32Array.from({ length: 510 * 256 }, (_, i) => Math.floor(i / 256));
  it('a linha é a do número de tokens menos um, e fica na última para entradas longas', () => {
    expect(styleFor(pack, 1)[0]).toBe(0);
    expect(styleFor(pack, 40)[255]).toBe(39);
    expect(styleFor(pack, 900)[0]).toBe(509);
    expect(styleFor(pack, 40)).toHaveLength(256);
  });
});

describe('finishChunk', () => {
  // 10 quadros de 600 amostras; o pad inicial dura 5 quadros e o final, 3.
  const wave = new Float32Array(6000).fill(0.5);
  const dur = [5, 1, 1, 3];
  it('o primeiro trecho guarda o começo e corta o fim menos um quadro', () => {
    expect(finishChunk(wave, dur, true)).toHaveLength(6000 - 2 * 600);
  });
  it('os outros cortam também o começo', () => {
    expect(finishChunk(wave, dur, false)).toHaveLength(6000 - 4 * 600 - 2 * 600);
  });
  it('fade de 5 ms nas pontas e corte do que passa de ±1', () => {
    const w = finishChunk(new Float32Array(1200).fill(3), [1, 1], true);
    expect(w[0]).toBe(0);
    expect(w.at(-1)).toBe(0);
    expect(w[60]).toBeGreaterThan(0.4);
    expect(Math.max(...w)).toBe(1);
    expect(w[300]).toBe(1);
  });
  it('não corta se o que sobra seria menos que um quadro', () => {
    expect(finishChunk(new Float32Array(1200).fill(0.5), [1, 5000], true)).toHaveLength(1200);
  });
});

describe('withGaps', () => {
  it('0,15 s de silêncio depois de cada trecho, menos do último', () => {
    const out = withGaps([new Float32Array([1, 1]), new Float32Array([2]), new Float32Array([3])]);
    expect(out.map((p) => p.length)).toEqual([2 + 3600, 1 + 3600, 1]);
    expect([out[0]![1], out[0]![2]]).toEqual([1, 0]);
  });
});

/** Zip sem compressão com um .npy float32 por entrada, como o np.savez. */
function npz(entries: Record<string, number[]>): Uint8Array {
  const parts: number[] = [];
  const u16 = (n: number) => [n & 255, n >> 8];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  for (const [name, values] of Object.entries(entries)) {
    const header = `{'descr': '<f4', 'fortran_order': False, 'shape': (${values.length},), }`.padEnd(118) + '\n';
    const data = [0x93, ...Buffer.from('NUMPY'), 1, 0, ...u16(header.length), ...Buffer.from(header), ...new Uint8Array(Float32Array.from(values).buffer)];
    const file = Buffer.from(`${name}.npy`);
    parts.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u32(data.length), ...u32(data.length),
      ...u16(file.length), ...u16(0), ...file, ...data);
  }
  return Uint8Array.from(parts);
}

describe('readNpz', () => {
  it('lê cada entrada pelo nome, sem ".npy"', () => {
    const out = readNpz(npz({ ana: [1, 2, 3], beto: [0.5] }));
    expect(Object.keys(out)).toEqual(['ana', 'beto']);
    expect([...out.ana!]).toEqual([1, 2, 3]);
    expect([...out.beto!]).toEqual([0.5]);
  });
  it('recusa o que não é .npz', () => {
    expect(() => readNpz(new Uint8Array(10))).toThrow('inválido');
  });

  const DIR = 'bench/models/kitten-mini';
  it.skipIf(!existsSync(`${DIR}/voices_pt.npz`))('o voices_pt.npz de verdade bate com os .bin do numpy', () => {
    const pack = readNpz(new Uint8Array(readFileSync(`${DIR}/voices_pt.npz`)));
    expect(Object.keys(pack).slice(0, 4)).toEqual(['beatriz', 'camila', 'rafael', 'thiago']);
    for (const name of ['beatriz', 'rafael']) {
      expect(pack[name]).toHaveLength(510 * 256);
      expect(new Uint8Array(pack[name]!.buffer, pack[name]!.byteOffset, pack[name]!.byteLength)).toEqual(new Uint8Array(readFileSync(`${DIR}/${name}.bin`)));
    }
  });
});
