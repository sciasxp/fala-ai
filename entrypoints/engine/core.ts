// Núcleo do motor neural, comum ao iframe e ao offscreen document: escolhe o Modelo de voz natural
// da voz (ou a voz online), baixa os arquivos de um modelo avisando o progresso e dá a cada leitor a sua reprodução. Os
// modelos e o cache chegam montados (motor.ts); a reprodução fica em playback.ts.
import type { EngineMessage, EngineRequest } from '../../lib/messages';
import { modelOf, MODELS, type ModelId } from '../../lib/neural/catalog';
import { isOnlineVoice } from '../../lib/online/catalog';
import type { ModelCache } from './model-cache';
import type { NaturalModel, SynthChunk } from './models/model';
import { PAUSES, trimPause } from './pause';
import { createPlayback } from './playback';
import { stretch } from '../../lib/neural/stretch';

/** Acima disso o Kokoro perde o começo da frase e o Kitten, o fim (medido com o Whisper a 1,5, 1,75 e 2). */
export const MAX_MODEL_SPEED = 1.5;

/** O trecho `factor` vezes mais rápido, sem mudar o tom; as palavras chegam antes na mesma proporção. */
function faster(chunk: SynthChunk, factor: number): SynthChunk {
  return {
    ...chunk,
    audio: stretch(chunk.audio, chunk.sampleRate, factor),
    events: chunk.events.map((e) => ({ ...e, at: e.at / factor })),
  };
}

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

  /**
   * A velocidade que vai ao modelo. O gepard não usa velocidade e a lista de `parts` dele cresce durante a geração
   * (não dá para mapeá-la de uma vez): fica fora do limite. A voz online vem sempre a 1× e a velocidade sai toda daqui.
   */
  const modelSpeedOf = (voiceName: string, speed: number) =>
    isOnlineVoice(voiceName) ? 1 : modelOf(voiceName) === 'gepard' ? speed : Math.min(speed, MAX_MODEL_SPEED);

  /** Sintetiza uma frase inteira com o modelo da voz. */
  async function synth(text: string, lang: string, voiceName: string, speed: number): Promise<SynthChunk[]> {
    const modelSpeed = modelSpeedOf(voiceName, speed);
    const made = await modelFor(voiceName).synth(text, lang, voiceName, modelSpeed);
    const factor = speed / modelSpeed;
    return factor === 1 ? made : made.map((c) => faster(c, factor));
  }

  /**
   * Sintetiza uma frase com o modelo da voz, um trecho por promessa (a reprodução toca cada um quando fica pronto).
   * O modelo fala no máximo a MAX_MODEL_SPEED; o que passa disso é compressão de tempo do áudio. O silêncio nas pontas
   * da frase é encurtado (pause.ts).
   */
  async function parts(text: string, lang: string, voiceName: string, speed: number): Promise<Promise<SynthChunk>[]> {
    const modelSpeed = modelSpeedOf(voiceName, speed);
    const made = await modelFor(voiceName).parts(text, lang, voiceName, modelSpeed);
    const factor = speed / modelSpeed;
    const timed = factor === 1 ? made : made.map((p) => p.then((c) => faster(c, factor)));
    const pause = isOnlineVoice(voiceName) ? undefined : PAUSES[modelOf(voiceName)];
    if (!pause) return timed;
    return timed.map((p, i) => p.then((c) => trimPause(c, pause, speed, i === 0, i === timed.length - 1)));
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
    // O trecho online pronto avisa o custo ao Leitor. Uma vez só: o mesmo áudio volta quando a velocidade muda.
    const charged = async (...a: Parameters<typeof parts>) => (await parts(...a)).map((p) => p.then((c) => {
      if (c.charge && !billed.has(c.charge)) {
        billed.add(c.charge);
        send({ from: 'fala-engine', type: 'charge', charge: c.charge });
      }
      return c;
    }));
    const playback = createPlayback(charged, (id, event) => {
      step?.(`${id}: ${event.type}${event.errorMessage ? ` (${event.errorMessage})` : ''}`);
      send({ from: 'fala-engine', type: 'event', id, event });
    }, step);
    return (m) => {
      step?.(`mensagem ${m.type}${m.type === 'speak' ? ` ${m.id}` : ''}`);
      if (m.type === 'speak') playback.speak(m);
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
