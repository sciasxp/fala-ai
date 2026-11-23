import { describe, expect, it } from 'vitest';
import { luminance, toneOfText } from '../../lib/tone';

describe('toneOfText', () => {
  it('texto escuro ou cinza médio: fundo claro', () => {
    for (const c of ['rgb(0, 0, 0)', 'rgb(51, 51, 51)', 'rgb(118, 118, 118)', 'rgba(32, 33, 36, 0.87)']) {
      expect(toneOfText(c)).toBe('light');
    }
  });

  it('texto claro: fundo escuro', () => {
    for (const c of ['rgb(230, 230, 230)', 'rgb(201, 209, 217)', 'rgb(255, 255, 255)', 'rgb(216 222 233)']) {
      expect(toneOfText(c)).toBe('dark');
    }
  });

  it('cor que não é rgb: assume fundo claro', () => {
    expect(luminance('oklch(0.9 0 0)')).toBeNull();
    expect(toneOfText('oklch(0.9 0 0)')).toBe('light');
  });
});
