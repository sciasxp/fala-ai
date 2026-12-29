import { describe, expect, it, vi } from 'vitest';
import { createWebSpeechEngine, webVoices } from '../../lib/web-speech';

const voice = (name: string, voiceURI: string, lang = 'pt-BR') => ({ name, voiceURI, lang, localService: true }) as SpeechSynthesisVoice;

function fakeSynth(voices: SpeechSynthesisVoice[] = []) {
  const spoken: SpeechSynthesisUtterance[] = [];
  const synth = {
    getVoices: () => voices,
    speak: (u: SpeechSynthesisUtterance) => void spoken.push(u),
    cancel: vi.fn(),
    pause: vi.fn(),
    resume: vi.fn(),
  };
  return { synth: synth as unknown as SpeechSynthesis, cancel: synth.cancel, spoken };
}

const req = (id: number) => ({ id, text: 'Bom dia', rate: 1.5, volume: 0.5, voiceName: 'Luciana (Enhanced)', lang: 'pt-BR', next: [] });
const utter = (text: string) => ({ text }) as SpeechSynthesisUtterance;

describe('vozes da página (speechSynthesis)', () => {
  it('leva a qualidade do voiceURI para o nome e junta nomes repetidos', async () => {
    const { synth } = fakeSynth([
      voice('Luciana', 'com.apple.voice.compact.pt-BR.Luciana'),
      voice('Luciana', 'com.apple.voice.enhanced.pt-BR.Luciana'),
      voice('Luciana', 'com.apple.voice.compact.pt-BR.Luciana'),
    ]);
    expect((await webVoices(synth)).map((v) => v.voiceName)).toEqual(['Luciana', 'Luciana (Enhanced)']);
  });

  it('fala com a voz escolhida e traduz os eventos', () => {
    const enhanced = voice('Luciana', 'com.apple.voice.enhanced.pt-BR.Luciana');
    const { synth, spoken } = fakeSynth([enhanced]);
    const events: unknown[] = [];
    createWebSpeechEngine((id, e) => events.push([id, e]), synth, utter).speak(req(1));
    const u = spoken[0]!;
    expect([u.voice, u.rate, u.volume]).toEqual([enhanced, 1.5, 0.5]);
    u.onstart!({} as SpeechSynthesisEvent);
    u.onboundary!({ name: 'word', charIndex: 4, charLength: 0 } as SpeechSynthesisEvent);
    u.onend!({} as SpeechSynthesisEvent);
    expect(events).toEqual([[1, { type: 'start' }], [1, { type: 'word', charIndex: 4, length: 3 }], [1, { type: 'end' }]]);
  });

  it('ignora os eventos da fala cancelada', () => {
    const { synth, spoken, cancel } = fakeSynth();
    const events: unknown[] = [];
    const engine = createWebSpeechEngine((id) => events.push(id), synth, utter);
    engine.stop();
    expect(cancel).not.toHaveBeenCalled(); // sem fala nossa, a da página segue
    engine.speak(req(1));
    engine.speak(req(2));
    spoken[0]!.onerror!({ error: 'canceled' } as SpeechSynthesisErrorEvent);
    spoken[1]!.onend!({} as SpeechSynthesisEvent);
    expect(events).toEqual([2]);
  });
});
