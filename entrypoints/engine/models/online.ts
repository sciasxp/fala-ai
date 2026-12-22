// Voz online no Motor: cada frase é um pedido ao OpenRouter, com a chave que o background guarda. Entra no Motor como
// um Modelo de voz natural, para a reprodução, a antecipação das próximas frases e o fallback serem os mesmos. A API não
// dá o tempo das palavras: o trecho não tem eventos e o Leitor destaca só a frase.
import { parseOnlineVoice } from '../../../lib/online/catalog';
import { onlineError, speechAudio, speechRequest, type DecodedAudio } from '../../../lib/online/openrouter';
import { estimateUsd, type OnlineCharge } from '../../../lib/online/spend';
import type { NaturalModel, SynthChunk } from './model';

export interface OnlinePorts {
  /** A chave do OpenRouter; vazia quando a pessoa a removeu. */
  key(): Promise<string>;
  fetch(url: string, init: RequestInit): Promise<Response>;
  /** Abre um mp3 em amostras. */
  decode(bytes: ArrayBuffer): Promise<DecodedAudio>;
}

/**
 * Frases já pagas, guardadas para não pedir de novo: a reprodução descarta a síntese da frase que passou, e aqui o
 * áudio continua valendo para quem volta a ela. Poucas bastam: a frase atual e as antecipadas.
 */
const KEEP = 8;

export function createOnline(ports: OnlinePorts): NaturalModel {
  const made = new Map<string, Promise<SynthChunk>>();

  async function fetchChunk(voice: string, text: string): Promise<SynthChunk> {
    const key = await ports.key();
    if (!key) throw onlineError('key', 'sem chave do OpenRouter');
    const { url, init } = speechRequest(key, voice, text);
    let res: Response;
    try {
      res = await ports.fetch(url, init);
    } catch (e) {
      throw onlineError('other', `rede: ${String((e as Error)?.message ?? e)}`);
    }
    const { audio, sampleRate } = await speechAudio(res, voice, ports.decode);
    // O custo vai junto com o áudio (o Motor o avisa ao Leitor uma vez só, spend.ts): estimado aqui, confirmado depois.
    const model = parseOnlineVoice(voice)!.model;
    const seconds = audio.length / sampleRate;
    const generationId = res.headers.get('X-Generation-Id') ?? undefined;
    const charge: OnlineCharge = { model, chars: text.length, seconds, usd: estimateUsd(model, text.length, seconds), generationId };
    return { audio, sampleRate, events: [], charge };
  }

  function chunk(voice: string, text: string): Promise<SynthChunk> {
    const id = `${voice}|${text}`;
    let p = made.get(id);
    if (p) {
      made.delete(id); // volta ao fim: a mais recente sai por último
      made.set(id, p);
      return p;
    }
    p = fetchChunk(voice, text);
    made.set(id, p);
    // Falha não fica guardada: a próxima tentativa pede de novo.
    p.catch(() => {
      if (made.get(id) === p) made.delete(id);
    });
    while (made.size > KEEP) made.delete(made.keys().next().value!);
    return p;
  }

  return {
    // A velocidade não vai ao provedor: a reprodução acelera o áudio (lib/playback.ts).
    parts: async (text, _lang, voice) => [chunk(voice, text)],
    synth: async (text, _lang, voice) => [await chunk(voice, text)],
    prepare: async () => {},
  };
}
