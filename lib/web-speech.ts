// As vozes do sistema pelo speechSynthesis da página, para o navegador sem chrome.tts que também não é o Safari (o
// Orion). O background responde `null` à lista de vozes, e o leitor passa a falar por aqui.

import type { SpeakRequest, SpeechEngine } from './speech-engine';
import type { SpeechEvent, VoiceInfo } from './messages';

/** No WebKit a lista pode chegar vazia na primeira chamada. */
const VOICES_WAIT_MS = 3000;

/** A qualidade só aparece no voiceURI: entra no nome para a escolha das vozes (voices.ts) enxergá-la. */
function voiceName(v: SpeechSynthesisVoice): string {
  const quality = /\b(premium|enhanced)\b/i.exec(v.voiceURI)?.[1];
  if (!quality || /\([^()]*\)\s*$/.test(v.name)) return v.name;
  return `${v.name} (${quality.charAt(0).toUpperCase()}${quality.slice(1).toLowerCase()})`;
}

export async function webVoices(synth: SpeechSynthesis = speechSynthesis): Promise<VoiceInfo[]> {
  const end = Date.now() + VOICES_WAIT_MS;
  while (!synth.getVoices().length && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
  const byName = new Map<string, VoiceInfo>();
  for (const v of synth.getVoices()) {
    byName.set(voiceName(v), { voiceName: voiceName(v), lang: v.lang, remote: !v.localService, eventTypes: ['start', 'word', 'end'] });
  }
  return [...byName.values()];
}

export function createWebSpeechEngine(
  onEvent: (id: number, event: SpeechEvent) => void,
  synth: SpeechSynthesis = speechSynthesis,
  utter: (text: string) => SpeechSynthesisUtterance = (text) => new SpeechSynthesisUtterance(text),
): SpeechEngine {
  /** A fala em curso. Guardada também para o WebKit não a coletar antes dos eventos. */
  let current: SpeechSynthesisUtterance | null = null;

  function stop() {
    if (!current) return; // não corta a fala que é da própria página
    current = null;
    synth.cancel();
    synth.resume(); // cancelar durante uma pausa deixa a fila pausada
  }
  // O WebKit segue falando depois que a página navega.
  globalThis.addEventListener?.('pagehide', stop);

  return {
    slowStart: false,
    speak({ id, text, rate, volume, voiceName: name, lang }: SpeakRequest) {
      stop();
      const u = utter(text);
      const voice = synth.getVoices().find((v) => voiceName(v) === name);
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? lang;
      u.rate = rate;
      u.volume = volume;
      const emit = (event: SpeechEvent) => {
        if (current === u) onEvent(id, event);
      };
      u.onstart = () => emit({ type: 'start' });
      u.onboundary = (e) => {
        if (e.name !== 'word') return;
        const length = e.charLength || /^\S*/.exec(text.slice(e.charIndex))![0].length;
        emit({ type: 'word', charIndex: e.charIndex, length });
      };
      u.onend = () => emit({ type: 'end' });
      u.onerror = (e) => emit({ type: 'error', errorMessage: e.error });
      current = u;
      synth.speak(u);
    },
    pause: () => synth.pause(),
    resume: () => synth.resume(),
    stop,
  };
}
