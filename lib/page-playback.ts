// Reprodução na página lida, para a ligação que só sintetiza (o iframe do Safari): pede cada frase ao Motor com `synth`,
// junta os trechos que voltam e os toca aqui. Para o motor natural, é uma ligação como as outras.

import type { EngineMessage, EngineRequest, SynthChunk } from './messages';
import type { EngineLink, Send } from './neural-engine';
import { createPlayback } from './playback';

/** Um trecho que ainda vai chegar. */
interface Slot {
  promise: Promise<SynthChunk>;
  resolve(chunk: SynthChunk): void;
  reject(e: Error): void;
}

function slot(): Slot {
  let resolve!: Slot['resolve'];
  let reject!: Slot['reject'];
  const promise = new Promise<SynthChunk>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  promise.catch(() => {}); // quem toca trata a falha; uma frase antecipada pode não ter quem a espere
  return { promise, resolve, reject };
}

/** Um pedido `synth` em andamento. A lista cresce: o trecho seguinte entra antes de o atual ficar pronto. */
interface Job {
  parts: Promise<SynthChunk>[];
  next: Slot;
  ready(parts: Promise<SynthChunk>[]): void;
  failed(e: Error): void;
}

/** `ownSpeed`: a ligação sintetiza já na velocidade da leitura (playback.ts). */
export function playInPage(link: EngineLink, ownSpeed = false): EngineLink & { /** Libera o áudio; chamar durante um clique. */ unlock(): void } {
  let receive: (m: EngineMessage) => void = () => {};
  let send: Send | null = null;
  let ids = 0;
  const jobs = new Map<number, Job>();

  const playback = createPlayback(
    (text, lang, voice, speed) => new Promise((ready, failed) => {
      const id = ++ids;
      const next = slot();
      jobs.set(id, { parts: [next.promise], next, ready, failed });
      if (!send) return fail(id, 'o motor neural não está aberto');
      void send({ to: 'fala-engine', type: 'synth', synth: id, text, lang, voice, speed });
    }),
    (id, event) => receive({ from: 'fala-engine', type: 'event', id, event }),
    { ownSpeed },
  );

  function fail(id: number, why: string) {
    const job = jobs.get(id);
    jobs.delete(id);
    job?.failed(new Error(why)); // sem efeito se o primeiro trecho já chegou: aí quem falha é o trecho esperado
    job?.next.reject(new Error(why));
  }

  function onMessage(m: EngineMessage) {
    if (m.type === 'synth-failed') return fail(m.synth, m.error);
    if (m.type !== 'chunk') return receive(m);
    const job = jobs.get(m.synth);
    if (!job) return;
    if (!m.chunk) job.parts.length = 0;
    else {
      const { resolve } = job.next;
      if (!m.last) {
        job.next = slot();
        job.parts.push(job.next.promise);
      }
      resolve(m.chunk);
    }
    if (m.last) jobs.delete(m.synth);
    job.ready(job.parts);
  }

  return {
    async open(to) {
      receive = to;
      const opened = await link.open(onMessage);
      send = opened;
      return (msg: EngineRequest) => {
        if (msg.type === 'speak') playback.speak(msg);
        else if (msg.type === 'pause' || msg.type === 'resume' || msg.type === 'stop') playback[msg.type]();
        else return opened(msg);
      };
    },
    close() {
      playback.stop();
      send = null;
      for (const id of [...jobs.keys()]) fail(id, 'motor neural descartado');
      link.close();
    },
    unlock: playback.unlock,
  };
}
