// As vozes do Mac no Safari, que não tem chrome.tts: o app da extensão lista e sintetiza (SystemSpeech.swift), o
// background leva a mensagem até ele, e a página toca (page-playback.ts).

import type { MacSynth, SynthChunk, VoiceInfo } from './messages';
import type { EngineLink } from './neural-engine';

/** A frase sintetizada: áudio Int16 mono em base64 e a amostra em que cada palavra começa. */
export interface MacSpeech {
  audio: string;
  sampleRate: number;
  words: { sample: number; charIndex: number; length: number }[];
}

export function macVoices(answer: unknown): VoiceInfo[] {
  const voices = (answer as { voices?: { voiceName: string; lang: string }[] } | undefined)?.voices ?? [];
  return voices.map(({ voiceName, lang }) => ({ voiceName, lang, remote: false, eventTypes: ['start', 'word', 'end'] }));
}

/** O trecho para a reprodução; `null` numa frase sem nada para falar. Lança o erro que o app devolveu. */
export function macChunk(answer: unknown): SynthChunk | null {
  const { audio, sampleRate, words, error } = (answer ?? {}) as Partial<MacSpeech> & { error?: string };
  if (typeof audio !== 'string') throw new Error(error ?? 'o app do Fala Aí não respondeu');
  if (!audio || !sampleRate) return null;
  const bytes = Uint8Array.from(atob(audio), (c) => c.charCodeAt(0));
  const pcm = new DataView(bytes.buffer);
  return {
    audio: Float32Array.from({ length: bytes.length >> 1 }, (_, i) => pcm.getInt16(i * 2, true) / 32768),
    sampleRate,
    events: (words ?? []).map(({ sample, charIndex, length }) => ({ at: sample / sampleRate, event: { type: 'word', charIndex, length } })),
  };
}

/** A ligação que só sintetiza, para o `playInPage`: cada pedido vai ao app por `ask`. */
export function macLink(ask: (req: MacSynth) => Promise<unknown>): EngineLink {
  return {
    open: async (receive) => (msg) => {
      if (msg.type !== 'synth') return;
      const { synth, text, voice, lang, speed } = msg;
      void ask({ type: 'synth', text, voice, lang, speed }).then(macChunk).then(
        (chunk) => receive({ from: 'fala-engine', type: 'chunk', synth, chunk, last: true }),
        (e: unknown) => receive({ from: 'fala-engine', type: 'synth-failed', synth, error: String((e as Error)?.message ?? e) }),
      );
    },
    close() {},
  };
}
