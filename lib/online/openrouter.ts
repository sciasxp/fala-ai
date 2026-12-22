// O pedido de fala ao OpenRouter e a leitura da resposta, como no OpenAISpeechProvider do webnovel-connection:
// POST /api/v1/audio/speech com a chave da pessoa. A API aceita CORS de qualquer origem (Access-Control-Allow-Origin: *),
// então o Motor pede direto, sem permissão de host no manifesto. A velocidade não vai no pedido: o áudio vem a 1× e a
// reprodução o acelera sem mudar o tom, como faz com as vozes naturais; trocar de velocidade não paga a frase de novo.

import { onlineModel, parseOnlineVoice } from './catalog';

export const OPENROUTER_SPEECH_URL = 'https://openrouter.ai/api/v1/audio/speech';

/** Por que a voz online falhou, para o Cartão: chave recusada, sem créditos, ou outro motivo (rede, modelo, limite). */
export type OnlineProblem = 'key' | 'credits' | 'other';
const ERROR_PREFIX = 'online-';

/** Erro de uma voz online. A mensagem começa pelo motivo (`online-credits: HTTP 402 …`), que chega ao Leitor como texto. */
export const onlineError = (problem: OnlineProblem, detail: string) => new Error(`${ERROR_PREFIX}${problem}: ${detail}`);

/** O motivo de uma mensagem de erro de voz online; `undefined` se ela não veio de uma. */
export function onlineProblem(message: string): OnlineProblem | undefined {
  const m = /^online-(key|credits|other):/.exec(message);
  return m?.[1] as OnlineProblem | undefined;
}

/** O motivo de uma resposta HTTP de erro. */
export const problemOfStatus = (status: number): OnlineProblem =>
  status === 401 || status === 403 ? 'key' : status === 402 ? 'credits' : 'other';

/** O pedido de fala de uma frase. Uma voz vazia (modelo sem lista de vozes) não vai no corpo. */
export function speechRequest(key: string, voiceName: string, text: string): { url: string; init: RequestInit } {
  const parsed = parseOnlineVoice(voiceName);
  if (!parsed) throw onlineError('other', `voz online inválida: ${voiceName}`);
  const model = onlineModel(parsed.model);
  const body: Record<string, string> = { model: model.id, input: text, response_format: model.format };
  if (parsed.voice) body.voice = parsed.voice;
  return {
    url: OPENROUTER_SPEECH_URL,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${key.trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  };
}

/** A taxa do PCM declarada no Content-Type (`audio/pcm;rate=44100`); sem ela, os 24 kHz do Gemini. */
export function pcmRate(contentType: string | null): number {
  const rate = /(?:^|;)\s*rate\s*=\s*(\d+)/i.exec(contentType ?? '')?.[1];
  return rate ? Number(rate) : 24_000;
}

/** PCM de 16 bits com sinal, little-endian, mono, em amostras de -1 a 1. Um byte sobrando no fim é descartado. */
export function pcm16ToFloat32(bytes: ArrayBuffer): Float32Array {
  const view = new DataView(bytes);
  const out = new Float32Array(bytes.byteLength >> 1);
  for (let i = 0; i < out.length; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}

export interface DecodedAudio {
  audio: Float32Array;
  sampleRate: number;
}

/**
 * O áudio de uma frase. `decode` abre o mp3 (no Motor, o `decodeAudioData`); o PCM é convertido aqui. Uma resposta de
 * erro vira `onlineError` com o motivo e o começo do corpo, que diz o que o provedor recusou.
 */
export async function speechAudio(
  res: Response,
  voiceName: string,
  decode: (bytes: ArrayBuffer) => Promise<DecodedAudio>,
): Promise<DecodedAudio> {
  if (!res.ok) {
    const body = (await res.text().catch(() => '')).slice(0, 300);
    throw onlineError(problemOfStatus(res.status), `HTTP ${res.status} ${body}`);
  }
  const bytes = await res.arrayBuffer();
  const parsed = parseOnlineVoice(voiceName);
  if (parsed && onlineModel(parsed.model).format === 'pcm') {
    return { audio: pcm16ToFloat32(bytes), sampleRate: pcmRate(res.headers.get('Content-Type')) };
  }
  try {
    return await decode(bytes);
  } catch (e) {
    throw onlineError('other', `áudio ilegível (${bytes.byteLength} bytes): ${String((e as Error)?.message ?? e)}`);
  }
}
