import { describe, expect, it } from 'vitest';
import { stretch } from '../../lib/neural/stretch';

const SR = 24000;
const sine = (hz: number, seconds: number) =>
  Float32Array.from({ length: Math.round(SR * seconds) }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hz * i) / SR));

/** Frequência pelas passagens por zero subindo, longe das bordas. */
function pitch(a: Float32Array): number {
  const from = Math.round(0.1 * a.length);
  const to = Math.round(0.9 * a.length);
  let ups = 0;
  for (let i = from + 1; i < to; i++) if (a[i - 1]! < 0 && a[i]! >= 0) ups++;
  return ups / ((to - from) / SR);
}

describe('stretch', () => {
  it('fator 1 devolve o mesmo áudio', () => {
    const a = sine(220, 0.5);
    expect(stretch(a, SR, 1)).toBe(a);
  });

  it('encurta na proporção do fator e mantém o tom', () => {
    const a = sine(220, 1);
    const out = stretch(a, SR, 2 / 1.5);
    expect(out.length).toBe(Math.round(a.length / (2 / 1.5)));
    expect(pitch(out)).toBeCloseTo(220, -1);
  });

  it('não estoura nem some: a amplitude fica perto da original', () => {
    const out = stretch(sine(180, 1), SR, 1.5);
    const mid = out.subarray(Math.round(0.1 * out.length), Math.round(0.9 * out.length));
    const peak = mid.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
    expect(peak).toBeGreaterThan(0.4);
    expect(peak).toBeLessThan(0.6);
  });

  it('áudio mais curto que uma janela também sai', () => {
    expect(stretch(sine(220, 0.01), SR, 2).length).toBe(Math.round(240 / 2));
  });
});
