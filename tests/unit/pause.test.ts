import { describe, expect, it } from 'vitest';
import { PAUSES, trimPause } from '../../entrypoints/engine/pause';
import { paragraphEnds, segmentSentences } from '../../lib/text';

const SR = 24000;
const kokoro = PAUSES.kokoro!;
/** 0,3 s de silêncio, 1 s de som e 0,4 s de silêncio, com uma palavra no começo do som. */
function chunk() {
  const audio = new Float32Array(1.7 * SR);
  audio.fill(0.5, 0.3 * SR, 1.3 * SR);
  return { audio, sampleRate: SR, events: [{ at: 0.3, event: { type: 'word' as const, charIndex: 0, length: 3 } }] };
}
const seconds = (c: { audio: Float32Array }) => c.audio.length / SR;

describe('pausa entre frases', () => {
  it('encurta as duas pontas, de modo que a emenda com a folga da reprodução dê a pausa alvo', () => {
    const out = trimPause(chunk(), kokoro, 1, true, true);
    expect(seconds(out)).toBeCloseTo(0.125 + 1 + 0.125, 3);
    expect(out.events[0]!.at).toBeCloseTo(0.125, 3);
    expect(out.pad).toBeCloseTo(0.28, 6);
  });

  it('num trecho do meio de uma frase cortada, só mexe na ponta que é da frase', () => {
    const start = trimPause(chunk(), kokoro, 1, true, false);
    expect(seconds(start)).toBeCloseTo(0.125 + 1.4, 3);
    expect(start.pad).toBeUndefined();
    const end = trimPause(chunk(), kokoro, 1, false, true);
    expect(seconds(end)).toBeCloseTo(1.3 + 0.125, 3);
    expect(end.events[0]!.at).toBe(0.3);
    expect(seconds(trimPause(chunk(), kokoro, 1, false, false))).toBeCloseTo(1.7, 3);
  });

  it('a pausa encolhe com a velocidade', () => {
    const out = trimPause(chunk(), kokoro, 2, true, true);
    expect(seconds(out)).toBeCloseTo(0.05 + 1 + 0.05, 3);
    expect(out.pad).toBeCloseTo(0.14, 6);
  });

  it('não alonga um silêncio curto nem mexe num trecho mudo', () => {
    const short = { audio: new Float32Array(SR).fill(0.5), sampleRate: SR, events: [] };
    expect(trimPause(short, kokoro, 1, true, true).audio.length).toBe(SR);
    const mute = { audio: new Float32Array(SR), sampleRate: SR, events: [] };
    expect(trimPause(mute, kokoro, 1, true, true).audio.length).toBe(SR);
  });
});

describe('fim de parágrafo', () => {
  it('marca a frase seguida de quebra de linha e a última', () => {
    const text = 'Título\nUma frase. Outra frase.\nA última. Fim.';
    expect(paragraphEnds(text, segmentSentences(text, 'pt-BR'))).toEqual([true, false, true, false, true]);
  });
});
