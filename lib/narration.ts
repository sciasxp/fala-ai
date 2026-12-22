// Narração: a leitura em voz alta de uma lista de frases, uma por vez. Cuida da frase atual, de pausa e retomada, do
// vigia de travamento, da calibração do tempo restante e da troca de motor (sistema ou natural). Não conhece a página:
// recebe o texto das frases e avisa o Leitor por três sinais (frase, palavra, estado mudou).

import { isNeuralVoice } from './neural/catalog';
import { isOnlineVoice } from './online/catalog';
import { AUTOPLAY_BLOCKED, type SpeechEvent } from './messages';
import type { SpeakRequest, SpeechEngine } from './speech-engine';
import { wordLengthAt } from './text';

/** Quantas frases seguintes o motor natural sintetiza antes da hora (o pool tem até 3 workers). */
const LOOKAHEAD = 3;
/**
 * Prazo para o primeiro som da voz natural. Ele inclui abrir o iframe e a sessão (~3 s) e, se o navegador limpou o
 * cache, baixar o modelo de novo. Sem nenhum sinal nesse tempo, o motor travou (iframe morto, por exemplo).
 */
export const NEURAL_START_MS = 60_000;
/** O erro de fala fica ao menos isto à vista: a frase seguinte começa na hora, e o aviso piscaria. */
export const ERROR_MIN_MS = 6_000;
/** Sem medição ainda: cerca de 14 caracteres por segundo a 1× (fala corrida em pt-BR). */
const DEFAULT_CHARS_PER_MS = 14 / 1000;

export interface NarrationState {
  /** Índice da frase atual; passa do fim quando a leitura termina. */
  readonly i: number;
  readonly total: number;
  readonly playing: boolean;
  readonly paused: boolean;
  readonly rate: number;
  readonly voiceName: string;
  /**
   * Erro de fala (o motor falhou e a leitura seguiu); some quando a fala volta, passados `ERROR_MIN_MS`. `autoplay`: o
   * navegador bloqueou o áudio e a leitura pausou até o play.
   */
  readonly error: 'speech' | 'autoplay' | null;
  /** Número da frase em fala; eventos de outro número são descartados. */
  readonly uttId: number;
  /** O motor já começou a falar a frase atual. */
  readonly started: boolean;
  /** Resumo do fim: frases ouvidas até o fim e tempo de fala, sem contar pausas. */
  readonly heard: number;
  readonly heardMs: number;
  // Métricas expostas aos testes E2E.
  readonly wordEvents: number;
  readonly latencyMs: number | null;
  readonly stalls: number;
}

export interface NarrationDeps {
  tts: SpeechEngine;
  neural: SpeechEngine & { reset(): void };
  /** Frase atual (ou `null` ao parar ou terminar). */
  onSentence(i: number | null): void;
  /** Palavra em fala, em offsets da frase (ou `null` para limpar). */
  onWord(word: { at: number; length: number } | null): void;
  /** Qualquer mudança do estado. */
  onChange(): void;
  /**
   * A voz natural ou online falhou (`reason`, a mensagem do Motor): devolve o nome da melhor voz do sistema, ou
   * `undefined` se não há.
   */
  useSystemVoice(reason: string): string | undefined;
}

export interface Narration {
  readonly state: NarrationState;
  /** Troca o texto em leitura e começa da frase `index`. `ends`: quais frases fecham um parágrafo. */
  load(sentences: string[], lang: string, index?: number, ends?: boolean[]): void;
  play(): void;
  pause(): void;
  toggle(): void;
  stop(): void;
  /** A pessoa dispensou o erro de fala. */
  dismissError(): void;
  skip(delta: number): void;
  setRate(rate: number): void;
  /** Troca o volume; `restart` recomeça a frase em fala com o volume novo. */
  setVolume(volume: number, restart?: boolean): void;
  /** Silêncio extra, em ms, depois de cada frase e depois da que fecha um parágrafo (ou é título). */
  setPauses(pauses: { sentence: number; paragraph: number }): void;
  /** Troca a voz; `restart` recomeça a frase em fala com a voz nova. */
  setVoice(voiceName: string, restart: boolean): void;
  /** Entrada dos eventos de fala dos dois motores. */
  speechEvent(id: number, e: SpeechEvent): void;
  remainingMs(): number | null;
}

export function createNarration(deps: NarrationDeps): Narration {
  const { tts, neural } = deps;
  let sentences: string[] = [];
  let paragraphEnds: boolean[] = [];
  let lang = 'pt-BR';
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  /** Motor que falou por último: pausa, retomada e parada vão para ele. */
  let engine: SpeechEngine | null = null;
  const st = {
    i: 0, total: 0, playing: false, paused: false, rate: 1, volume: 1, voiceName: '', error: null as 'speech' | 'autoplay' | null,
    uttId: 0, started: false, heard: 0, heardMs: 0, wordEvents: 0, latencyMs: null as number | null, stalls: 0,
  };
  let startedAt = 0;
  let errorAt = 0;
  let speakingSince: number | null = null;
  // Calibração do tempo restante: caracteres por ms na velocidade 1×, medidos nas frases ouvidas até o fim.
  let sentenceMs = 0;
  let calChars = 0;
  let calMs = 0;
  // Não há fala parada para retomar, e o play fala a frase atual: ela acabou enquanto a pausa chegava ao motor de voz
  // (a atual já é a próxima), ou outra aba tomou a voz do sistema.
  let pendingNext = false;
  let pauses = { sentence: 0, paragraph: 0 };
  /** A espera da pausa extra entre o fim de uma frase e o começo da seguinte. */
  let gap: ReturnType<typeof setTimeout> | undefined;
  function cancelGap(): boolean {
    if (gap === undefined) return false;
    clearTimeout(gap);
    gap = undefined;
    return true;
  }

  const text = () => sentences[st.i] ?? '';
  /** Há uma frase em fala (e não a pausa extra depois dela) para recomeçar com um ajuste novo. */
  const speaking = () => st.playing && !st.paused && gap === undefined;

  /** A frase não pôde ser falada: avisa e segue para a próxima. */
  function skipFailed() {
    st.error = 'speech';
    errorAt = Date.now();
    nextSentence();
  }

  function stopClock() {
    if (speakingSince !== null) {
      const elapsed = performance.now() - speakingSince;
      st.heardMs += elapsed;
      sentenceMs += elapsed;
    }
    speakingSince = null;
  }

  function remainingMs(): number | null {
    if (st.i >= sentences.length) return null;
    let chars = 0;
    for (let k = st.i; k < sentences.length; k++) chars += sentences[k]!.length;
    const perMsAt1x = calMs > 3000 ? calChars / calMs : DEFAULT_CHARS_PER_MS;
    return chars / (perMsAt1x * st.rate);
  }

  // Se o service worker morrer no meio da frase, os eventos somem e a leitura trava: reinicia a frase.
  function armWatchdog() {
    clearTimeout(watchdog);
    // Pausado não arma: um evento de palavra que chega depois da pausa religaria o vigia, e ele voltaria a ler sozinho.
    if (st.paused) return;
    // O motor natural pode levar segundos para o primeiro som: antes do `start`, o vigia só pega um motor travado.
    if (engine?.slowStart && !st.started) {
      watchdog = setTimeout(() => fallBack('a voz natural não respondeu'), NEURAL_START_MS);
      return;
    }
    const ms = (text().length / (12 * st.rate)) * 2000 + 5000;
    watchdog = setTimeout(() => {
      st.stalls++;
      speakCurrent();
    }, ms);
  }

  function speakCurrent() {
    cancelGap();
    clearTimeout(watchdog);
    pendingNext = false;
    st.started = false;
    stopClock(); // frase interrompida (pulo, troca de voz): conta o tempo já falado
    sentenceMs = 0; // frase incompleta não entra na calibração
    deps.onWord(null);
    if (st.i >= sentences.length) {
      st.playing = false;
      st.paused = false;
      deps.onSentence(null);
      deps.onChange();
      return;
    }
    deps.onSentence(st.i);
    const id = ++st.uttId;
    startedAt = performance.now();
    // A voz online roda no mesmo Motor das naturais.
    const next = isNeuralVoice(st.voiceName) || isOnlineVoice(st.voiceName) ? neural : tts;
    if (engine && engine !== next) engine.stop(); // trocou de voz no meio da leitura
    engine = next;
    const req: SpeakRequest = {
      id, text: text(), rate: st.rate, volume: st.volume, voiceName: st.voiceName, lang,
      next: sentences.slice(st.i + 1, st.i + 1 + LOOKAHEAD),
      paragraphEnd: paragraphEnds[st.i] ?? false,
    };
    engine.speak(req);
    armWatchdog();
    deps.onChange();
  }

  /** Segue para a próxima frase; se a pausa já foi pedida, ela espera o play em vez de começar a falar. */
  function nextSentence() {
    st.i++;
    if (!st.paused) return speakCurrent();
    pendingNext = true;
    deps.onChange();
  }

  /**
   * A voz natural falhou (iframe, download, workers, áudio bloqueado ou sem resposta), ou a online (chave, créditos,
   * rede): a frase recomeça com a melhor voz do sistema. Vale só nesta aba: a preferência guardada continua a mesma.
   */
  function fallBack(reason: string) {
    console.warn('Fala Aí: a voz natural falhou', reason);
    clearTimeout(watchdog);
    const voice = deps.useSystemVoice(reason);
    neural.reset();
    if (!voice) return skipFailed();
    st.voiceName = voice;
    if (!st.paused) return speakCurrent();
    pendingNext = true; // pausada: o play fala a frase atual, já com a voz do sistema
    deps.onChange();
  }

  /**
   * O navegador só toca depois de um clique na página (Safari), seja qual for a voz: trocar de voz ou pular a frase não
   * adianta. A leitura pausa até o play, com o motor aberto.
   */
  function waitForClick() {
    clearTimeout(watchdog);
    st.paused = true;
    pendingNext = true;
    st.error = 'autoplay';
    deps.onChange();
  }

  function play() {
    if (!sentences.length) return;
    if (st.i >= sentences.length) {
      st.i = 0;
      st.heard = 0;
      st.heardMs = 0;
    }
    st.playing = true;
    st.paused = false;
    st.error = null;
    speakCurrent();
  }

  function pause() {
    // Na pausa extra a frase já acabou: o play fala a seguinte.
    if (cancelGap()) {
      st.i++;
      pendingNext = true;
    }
    stopClock();
    st.paused = true;
    clearTimeout(watchdog);
    engine?.pause();
    deps.onChange();
  }

  function resume() {
    if (pendingNext) {
      st.paused = false;
      if (st.error === 'autoplay') st.error = null; // o play é o clique que faltava
      speakCurrent();
      return;
    }
    speakingSince = performance.now();
    st.paused = false;
    armWatchdog();
    engine?.resume();
    deps.onChange();
  }

  return {
    get state() {
      return st;
    },
    load(next, nextLang, index = 0, ends = []) {
      paragraphEnds = ends;
      sentences = next;
      st.total = next.length;
      lang = nextLang;
      st.i = index;
      st.heard = 0;
      st.heardMs = 0;
      play();
    },
    play,
    pause,
    toggle() {
      if (!st.playing) play();
      else if (st.paused) resume();
      else pause();
    },
    stop() {
      st.playing = false;
      st.paused = false;
      st.uttId++; // descarta eventos da frase em andamento
      cancelGap();
      clearTimeout(watchdog);
      engine?.stop();
      deps.onSentence(null);
      deps.onWord(null);
      deps.onChange();
    },
    dismissError() {
      st.error = null;
      deps.onChange();
    },
    skip(delta) {
      if (!sentences.length) return;
      st.i = Math.max(0, Math.min(sentences.length - 1, st.i + delta));
      if (st.playing) {
        st.paused = false;
        speakCurrent();
      } else deps.onChange();
    },
    setRate(rate) {
      st.rate = rate;
      if (speaking()) speakCurrent(); // reinicia a frase com o novo ajuste
    },
    setVolume(volume, restart = false) {
      st.volume = volume;
      if (restart && speaking()) speakCurrent();
    },
    setPauses(next) {
      pauses = next;
    },
    setVoice(voiceName, restart) {
      st.voiceName = voiceName;
      if (restart && speaking()) speakCurrent(); // recomeça a frase com a voz nova
    },
    speechEvent(id, e) {
      if (id !== st.uttId) return; // evento de uma frase já interrompida
      if (st.i >= sentences.length) return;
      switch (e.type) {
        case 'start':
          // A fala voltou: um erro de frase anterior não fica preso na tela, mas dá tempo de ser lido.
          if (Date.now() - errorAt >= ERROR_MIN_MS) st.error = null;
          st.started = true;
          speakingSince = performance.now();
          armWatchdog();
          if (st.latencyMs === null) st.latencyMs = Math.round(performance.now() - startedAt);
          break;
        case 'word': {
          st.wordEvents++;
          const at = e.charIndex ?? 0;
          deps.onWord({ at, length: e.length || wordLengthAt(text(), at, lang) });
          armWatchdog();
          break;
        }
        case 'end':
          stopClock();
          // Calibra o tempo restante com a frase completa, normalizada para 1×.
          calChars += text().length;
          calMs += sentenceMs * st.rate;
          sentenceMs = 0;
          st.heard++;
          {
            const ms = st.i < sentences.length - 1 ? (paragraphEnds[st.i] ? pauses.paragraph : pauses.sentence) : 0;
            if (ms > 0 && !st.paused) {
              clearTimeout(watchdog);
              gap = setTimeout(() => {
                gap = undefined;
                nextSentence();
              }, ms);
              break;
            }
          }
          nextSentence();
          return;
        case 'interrupted':
          // Outra aba (ou outra extensão) tomou a voz do sistema. Vira pausa, sem pedir pausa ao motor, que agora fala
          // a dela; sem isso o vigia recomeçaria a frase e tomaria a voz de volta, e as duas se interromperiam em ciclo.
          stopClock();
          clearTimeout(watchdog);
          st.paused = true;
          pendingNext = true;
          break;
        case 'error':
          if (e.errorMessage === AUTOPLAY_BLOCKED) return waitForClick();
          if (engine === neural) return fallBack(e.errorMessage ?? '');
          // Mensagem técnica fica no console; a pessoa vê o que aconteceu e que a leitura continua.
          console.warn('Fala Aí: erro na fala', e.errorMessage);
          skipFailed();
          return;
      }
      deps.onChange();
    },
    remainingMs,
  };
}
