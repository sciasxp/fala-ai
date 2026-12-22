// Núcleo do motor neural, comum ao iframe e ao offscreen document: escolhe o Modelo de voz natural
// da voz (ou a voz online), baixa os arquivos de um modelo avisando o progresso e dá a cada leitor a sua reprodução. Os
// modelos e o cache chegam montados (motor.ts); a reprodução fica em lib/playback.ts.
import type { EngineMessage, EngineRequest } from '../../lib/messages';
import { modelOf, MODELS, type ModelId } from '../../lib/neural/catalog';
import { isOnlineVoice } from '../../lib/online/catalog';
import type { ModelCache } from './model-cache';
import type { NaturalModel, SynthChunk } from './models/model';
import { PAUSES, trimPause } from './pause';
import { createPlayback } from '../../lib/playback';

export interface MotorDeps {
  models: Record<ModelId, NaturalModel>;
  /** As vozes online (models/online.ts): sem ele, uma voz online falha. */
  online?: NaturalModel;
  cache: Pick<ModelCache, 'store'>;
  /** Os arquivos de um modelo neste navegador, quando diferem do catálogo (o passo do gepard no WebKit). */
  files?: (model: ModelId) => (typeof MODELS)[ModelId]['files'];
  /** Rastro do e2e. */
  step?: (s: string) => void;
}

export function createMotor({ models, online, cache, files: filesOf, step }: MotorDeps) {
  /** Custos já avisados, da página toda: a frase que duas abas pedem é paga uma vez. */
  const billed = new WeakSet<object>();

  /** O modelo da voz (`pf_dora`, `kt_beatriz`, ou a voz online inteira). */
  function modelFor(voiceName: string): NaturalModel {
    if (isOnlineVoice(voiceName)) {
      if (!online) throw new Error('vozes online indisponíveis neste motor');
      return online;
    }
    if (!/^[a-z]{2}_[a-z]+$/.test(voiceName)) throw new Error(`voz inválida: ${voiceName}`);
    return models[modelOf(voiceName)];
  }

  /** Sintetiza uma frase inteira com o modelo da voz, a 1×. */
  const synth = async (text: string, lang: string, voiceName: string): Promise<SynthChunk[]> =>
    modelFor(voiceName).synth(text, lang, voiceName, 1);

  /**
   * Sintetiza uma frase com o modelo da voz, um trecho por promessa (a reprodução toca cada um quando fica pronto).
   * Sempre a 1×: a velocidade é da reprodução (lib/playback.ts). O silêncio nas pontas da frase é encurtado (pause.ts).
   */
  async function parts(text: string, lang: string, voiceName: string): Promise<Promise<SynthChunk>[]> {
    const made = await modelFor(voiceName).parts(text, lang, voiceName, 1);
    const pause = isOnlineVoice(voiceName) ? undefined : PAUSES[modelOf(voiceName)];
    if (!pause) return made;
    return made.map((p, i) => p.then((c) => trimPause(c, pause, i === 0, i === made.length - 1)));
  }

  /**
   * Baixa o modelo pedido e as vozes dele, avisando a fração baixada de 1% em 1%, e
   * abre a sessão. O que já está no cache conta como baixado.
   */
  async function download(model: ModelId, lang: string, progress: (pct: number) => void) {
    const files = filesOf?.(model) ?? MODELS[model].files;
    const total = files.reduce((n, f) => n + f.bytes, 0);
    let done = 0;
    let last = -1;
    const report = (bytes: number) => {
      const pct = Math.min(100, Math.floor((bytes / total) * 100));
      if (pct !== last) progress((last = pct) / 100);
    };
    report(0);
    step?.(`download ${model}: início`);
    for (const f of files) {
      let part = 0;
      await cache.store(model, f.path, (n) => report(done + (part += n)));
      done += f.bytes;
      report(done);
      step?.(`download ${model}: ${f.path} no cache`);
    }
    await models[model].prepare(lang);
    step?.(`download ${model}: sessão pronta`);
  }

  /**
   * Motor de um leitor (uma aba): reprodução própria e o download, com as respostas saindo por `send`. O modelo, as
   * vozes e o pool de workers são da página toda.
   */
  function createEngineHost(send: (msg: EngineMessage) => void): (m: EngineRequest) => void {
    // O trecho online pronto avisa o custo ao Leitor. Uma vez só: o mesmo áudio volta quando a frase é ouvida de novo.
    const charged = async (text: string, lang: string, voiceName: string) => {
      const made = await parts(text, lang, voiceName);
      if (!isOnlineVoice(voiceName)) return made; // sem copiar: a lista do gepard cresce enquanto a frase é gerada
      return made.map((p) => p.then((c) => {
        if (c.charge && !billed.has(c.charge)) {
          billed.add(c.charge);
          send({ from: 'fala-engine', type: 'charge', charge: c.charge });
        }
        return c;
      }));
    };
    const playback = createPlayback(charged, (id, event) => {
      step?.(`${id}: ${event.type}${event.errorMessage ? ` (${event.errorMessage})` : ''}`);
      send({ from: 'fala-engine', type: 'event', id, event });
    }, { trace: step });
    /** Só sintetiza: cada trecho vai ao Leitor quando fica pronto, e quem toca é a página (lib/page-playback.ts). */
    async function synthesize({ synth: id, text, lang, voice }: Extract<EngineRequest, { type: 'synth' }>) {
      try {
        const made = await charged(text, lang, voice);
        for (const p of made) p.catch(() => {}); // a falha de um trecho já encerra a frase; a dos outros não interessa
        if (!made.length) send({ from: 'fala-engine', type: 'chunk', synth: id, chunk: null, last: true });
        for (let i = 0; i < made.length; i++) {
          const chunk = await made[i]!;
          send({ from: 'fala-engine', type: 'chunk', synth: id, chunk, last: i === made.length - 1 });
        }
      } catch (e) {
        send({ from: 'fala-engine', type: 'synth-failed', synth: id, error: String((e as Error)?.message ?? e) });
      }
    }
    return (m) => {
      step?.(`mensagem ${m.type}${m.type === 'speak' ? ` ${m.id}` : ''}`);
      if (m.type === 'speak') playback.speak(m);
      else if (m.type === 'synth') void synthesize(m);
      else if (m.type === 'download') {
        download(m.model, m.lang, (pct) => send({ from: 'fala-engine', type: 'progress', pct })).then(
          () => send({ from: 'fala-engine', type: 'downloaded' }),
          (e: unknown) => send({ from: 'fala-engine', type: 'download-failed', error: String((e as Error)?.message ?? e) }),
        );
      } else playback[m.type]();
    };
  }

  return { synth, download, createEngineHost };
}
