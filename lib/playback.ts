// Reprodução do motor neural, no offscreen ou na página lida (page-playback.ts): toca o áudio sintetizado num AudioContext e emite os eventos da fala
// (`start`, `word`, `end`) pelo relógio dele, que para junto com o áudio quando a pessoa pausa.
import { AUTOPLAY_BLOCKED, type EngineRequest, type SpeechEvent, type SynthChunk } from './messages';
import { createStretch } from './neural/stretch';

/** Os trechos de uma frase, na ordem, cada um resolvendo quando fica pronto. */
type Synth = (text: string, lang: string, voice: string, speed: number) => Promise<Promise<SynthChunk>[]>;

export type SpeakArgs = Omit<Extract<EngineRequest, { type: 'speak' }>, 'to' | 'type'>;

/** Folga entre pedir o som e ele começar, para o agendamento não chegar atrasado. */
const LEAD_S = 0.05;
/** Intervalo de checagem do relógio de áudio para os eventos de palavra. */
const TICK_MS = 20;
/** Quanto esperar o contexto de áudio sair do estado suspenso antes de dar a frase como bloqueada. */
const UNLOCK_MS = 1000;

interface Run {
  id: number;
  sources: AudioBufferSourceNode[];
  timer?: ReturnType<typeof setInterval>;
}

/**
 * A síntese é pedida a 1× e a velocidade é aplicada aqui, ao tocar. `ownSpeed`: quem sintetiza já fala na velocidade
 * pedida (as vozes do Mac). `trace`: só no e2e, registra os passos de cada fala para diagnosticar um travamento.
 */
export function createPlayback(
  synth: Synth,
  emit: (id: number, event: SpeechEvent) => void,
  { ownSpeed = false, trace }: { ownSpeed?: boolean; trace?: (step: string) => void } = {},
) {
  let ctx: AudioContext | null = null;
  let gain: GainNode | null = null;
  let run: Run | null = null;
  /** Pausa pedida pelo leitor: o contexto suspenso é esperado e não indica bloqueio. */
  let held = false;
  // Síntese por voz|velocidade|idioma|texto: a antecipada fica aqui até a frase chegar. A velocidade é a da síntese,
  // sempre 1 sem `ownSpeed`: trocar a da leitura reaproveita o que está pronto.
  const cache = new Map<string, Promise<Promise<SynthChunk>[]>>();

  function synthesized(key: string, args: SpeakArgs, text: string, speed: number): Promise<Promise<SynthChunk>[]> {
    let p = cache.get(key);
    if (!p) {
      const made = synth(text, args.lang, args.voice, speed);
      cache.set(key, made);
      // Falha da frase ou de um trecho não fica guardada: a próxima tentativa sintetiza de novo. Isto também dá destino
      // às falhas das antecipadas, que ninguém espera.
      const forget = () => {
        if (cache.get(key) === made) cache.delete(key);
      };
      made.then((parts) => parts.forEach((part) => part.catch(forget)), forget);
      p = made;
    }
    return p;
  }

  function halt() {
    if (!run) return;
    clearInterval(run.timer);
    for (const s of run.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        /* ainda não começou */
      }
      s.disconnect();
    }
    run = null;
  }

  /** Cria o contexto, se falta, e pede para ele tocar. */
  function unlock(): AudioContext {
    if (!ctx) {
      ctx = new AudioContext();
      gain = ctx.createGain();
      gain.connect(ctx.destination);
    }
    void ctx.resume();
    return ctx;
  }

  async function speak(args: SpeakArgs) {
    halt();
    const mine: Run = (run = { id: args.id, sources: [] });
    held = false;
    const c = unlock(); // falar de novo depois de uma pausa tira o contexto do estado suspenso
    gain!.gain.value = args.volume;

    // A frase entra primeiro na fila do pool; as antecipadas vêm depois.
    const synthSpeed = ownSpeed ? args.speed : 1;
    const factor = args.speed / synthSpeed;
    const keyOf = (text: string) => `${args.voice}|${synthSpeed}|${args.lang}|${text}`;
    const wanted = [args.text, ...args.next];
    const jobs = wanted.map((text) => synthesized(keyOf(text), args, text, synthSpeed));
    for (const k of [...cache.keys()]) if (!wanted.some((t) => keyOf(t) === k)) cache.delete(k);
    for (const j of jobs.slice(1)) j.catch(() => {}); // uma antecipada que falha é sintetizada de novo na vez dela

    const fail = (e: unknown) => {
      if (run !== mine) return; // stop ou uma fala nova já tomou o lugar
      halt();
      emit(args.id, { type: 'error', errorMessage: String((e as Error)?.message ?? e) });
    };
    // A frase toca a partir do primeiro trecho pronto; os outros entram na fila do áudio quando ficam prontos (fase 12).
    let parts: Promise<SynthChunk>[];
    let first: SynthChunk | undefined;
    try {
      parts = await jobs[0]!;
      first = await parts[0];
    } catch (e) {
      fail(e);
      return;
    }
    if (run !== mine) return;
    trace?.(`${args.id}: primeiro trecho sintetizado, contexto ${c.state}`);

    // Sem gesto na página, o Chrome cria o contexto suspenso e o relógio não anda: sem isto a frase nunca começaria
    // e o leitor, que só arma o vigia depois do `start`, ficaria parado sem aviso.
    if (!held && c.state !== 'running') {
      const unlocked = await Promise.race([
        c.resume().then(() => true, () => false),
        new Promise<boolean>((r) => setTimeout(() => r(false), UNLOCK_MS)),
      ]);
      trace?.(`${args.id}: desbloqueio ${unlocked}, contexto ${c.state}`);
      if (run !== mine) return;
      if (!unlocked && !held) {
        run = null;
        emit(args.id, { type: 'error', errorMessage: AUTOPLAY_BLOCKED });
        return;
      }
    }
    const t0 = c.currentTime + LEAD_S;
    // Os eventos entram em ordem de tempo: cada trecho começa depois do anterior.
    const timeline: { at: number; event: SpeechEvent }[] = [{ at: t0, event: { type: 'start' } }];
    let next = 0;
    const flush = (until: number) => {
      while (next < timeline.length && timeline[next]!.at <= until) emit(args.id, timeline[next++]!.event);
    };
    if (!first) {
      flush(Infinity); // frase sem nada para falar (só pontuação)
      run = null;
      emit(args.id, { type: 'end' });
      return;
    }

    let cursor = t0;
    const stretch = createStretch(first.sampleRate, factor);
    let heard = 0; // segundos da frase, a 1×, nos trechos já agendados
    let played = 0; // segundos tocados deles
    /** Agenda o trecho logo depois do anterior, ou agora, se ele chegou depois que o anterior acabou. */
    const schedule = (chunk: SynthChunk, final: boolean) => {
      const audio = stretch(chunk.audio, final);
      const at = Math.max(cursor, c.currentTime + LEAD_S);
      const pad = args.paragraphEnd ? Math.round(((chunk.pad ?? 0) / factor) * chunk.sampleRate) : 0;
      const length = Math.max(1, audio.length + pad); // um trecho curtinho pode ficar todo para o seguinte
      const buffer = c.createBuffer(1, length, chunk.sampleRate);
      buffer.getChannelData(0).set(audio);
      const source = c.createBufferSource();
      source.buffer = buffer;
      source.connect(gain!);
      source.start(at);
      mine.sources.push(source);
      for (const e of chunk.events) timeline.push({ at: at + (heard + e.at) / factor - played, event: e.event });
      heard += chunk.audio.length / chunk.sampleRate;
      played += audio.length / chunk.sampleRate;
      const seconds = length / chunk.sampleRate;
      cursor = at + seconds;
      return source;
    };
    let last = schedule(first, parts.length === 1);
    trace?.(`${args.id}: primeiro trecho agendado em ${t0.toFixed(2)} s`);
    mine.timer = setInterval(() => flush(c.currentTime), TICK_MS);
    // Pelo índice, e não por uma cópia: num modelo em fluxo (gepard) a lista cresce enquanto a frase toca, e cada
    // trecho só fica pronto depois que o seguinte já está nela.
    for (let i = 1; i < parts.length; i++) {
      let chunk: SynthChunk;
      try {
        chunk = await parts[i]!;
      } catch (e) {
        cache.delete(keyOf(args.text)); // um trecho que entrou depois na lista não tem o `forget` da síntese
        fail(e);
        return;
      }
      if (run !== mine) return;
      last = schedule(chunk, i === parts.length - 1);
    }
    trace?.(`${args.id}: ${mine.sources.length} trecho(s) agendado(s)`);
    last.onended = () => {
      if (run !== mine) return;
      halt();
      flush(Infinity);
      emit(args.id, { type: 'end' });
    };
  }

  return {
    // Uma falha fora do previsto (o AudioContext, por exemplo) vira erro da frase, e não uma rejeição muda.
    speak: (args: SpeakArgs) => void speak(args).catch((e: unknown) => {
      trace?.(`${args.id}: falhou: ${String((e as Error)?.message ?? e)}`);
      emit(args.id, { type: 'error', errorMessage: String((e as Error)?.message ?? e) });
    }),
    pause: () => {
      held = true;
      void ctx?.suspend();
    },
    resume: () => {
      held = false;
      void ctx?.resume();
    },
    stop: halt,
    /** Libera o áudio; chamado durante um clique na página. No meio de uma pausa, não mexe. */
    unlock: () => void (held || unlock()),
  };
}
