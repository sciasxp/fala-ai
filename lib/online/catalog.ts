// Catálogo das vozes online: os modelos de fala do OpenRouter que o Fala Aí oferece, com as vozes de cada um. É uma
// lista curada, como a do webnovel-connection: uma voz fora dela faria o pedido falhar (HTTP 400) e a frase cair na voz
// do sistema. Os ids são os da API de modelos do OpenRouter (/api/v1/models?output_modalities=speech) em 2026-12-15.
//
// O nome de uma voz online leva o provedor, o modelo e a voz (`online:openrouter:google/gemini-3.8-flash-tts#Kore`):
// a voz lembrada por idioma continua válida mesmo que a pessoa troque de modelo e volte.

import type { VoiceInfo } from '../voice-info';

export const ONLINE_PREFIX = 'online:';
export const isOnlineVoice = (voiceName: string) => voiceName.startsWith(ONLINE_PREFIX);

export type OnlineProvider = 'openrouter';
/** O áudio que o modelo devolve: mp3, ou PCM cru de 16 bits (o Gemini e o HeyGen só falam PCM). */
export type AudioFormat = 'mp3' | 'pcm';

export interface OnlineModel {
  id: string;
  /** Nome do modelo e o fabricante, iguais em todos os idiomas. */
  label: string;
  vendor: string;
  /** Sem custo no OpenRouter: a página de opções diz que é grátis. */
  free?: boolean;
  format: AudioFormat;
  /**
   * Preço de tabela no OpenRouter (US$), para estimar o custo de cada frase na hora (spend.ts): por caractere lido e por
   * segundo de áudio gerado. Sem preço, o modelo é grátis.
   */
  price?: { perChar?: number; perSecond?: number };
  /**
   * Vozes do modelo. `lang` diz o idioma de uma voz de um idioma só (as do MAI); sem ele, a voz fala qualquer idioma e
   * aparece em todos. Voz vazia: o modelo não tem lista de vozes e o pedido vai sem `voice` (o Fish).
   */
  voices: { id: string; lang?: string }[];
}

const mai = (lang: string, names: string[]) => names.map((n) => ({ id: `${lang}-${n}:MAI-Voice-2.1`, lang }));

export const OPENROUTER_MODELS: OnlineModel[] = [
  {
    id: 'microsoft/mai-voice-2.1',
    label: 'MAI-Voice 2.1',
    vendor: 'Microsoft',
    format: 'mp3',
    price: { perChar: 22 / 1e6 }, // US$ 22 por 1M de caracteres
    voices: [
      ...mai('pt-BR', ['Luana', 'Caio', 'Pedro', 'Rafael', 'Harper', 'Grant']),
      ...mai('es-MX', ['Valeria', 'Alejo', 'Harper', 'Grant']),
      ...mai('es-ES', ['Marta']),
      ...mai('en-US', ['Harper', 'Ethan', 'Grant', 'Iris', 'Jasper', 'Olivia', 'Sage']),
    ],
  },
  {
    id: 'google/gemini-3.8-flash-tts',
    label: 'Gemini 3.8 Flash TTS',
    vendor: 'Google',
    format: 'pcm',
    // US$ 0,50 por 1M de tokens de entrada (≈ 4 caracteres cada) e US$ 9 por 1M de saída, a 25 tokens por segundo de áudio.
    price: { perChar: 0.5 / 4 / 1e6, perSecond: (25 * 9) / 1e6 },
    voices: ['Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede'].map((id) => ({ id })),
  },
  {
    id: 'fish-audio/s3-pro:free',
    label: 'Fish Audio S3 Pro',
    vendor: 'Fish Audio',
    free: true,
    format: 'mp3',
    voices: [{ id: '' }],
  },
  {
    // Como o Gemini, só fala PCM; a taxa (44,1 kHz) vem no Content-Type.
    id: 'heygen/heygen-voice-1-turbo:free',
    label: 'HeyGen Voice 1 Turbo',
    vendor: 'HeyGen',
    free: true,
    format: 'pcm',
    voices: ['nadine', 'tabitha', 'bram', 'gareth', 'noelle', 'meredith', 'sabrina', 'lucian', 'weston', 'vincent']
      .map((id) => ({ id })),
  },
];

/** O modelo de quem salva a chave sem escolher outro: o único com vozes próprias de pt-BR. */
export const DEFAULT_ONLINE_MODEL = OPENROUTER_MODELS[0]!.id;

/** O modelo do catálogo; um id fora dele (de uma versão antiga) volta ao padrão. */
export const onlineModel = (id: unknown): OnlineModel =>
  OPENROUTER_MODELS.find((m) => m.id === id) ?? OPENROUTER_MODELS.find((m) => m.id === DEFAULT_ONLINE_MODEL)!;

export const onlineVoiceName = (model: string, voice: string, provider: OnlineProvider = 'openrouter') =>
  `${ONLINE_PREFIX}${provider}:${model}#${voice}`;

/** Provedor, modelo e voz de um nome de voz online; `undefined` se o nome não é de uma voz online válida. */
export function parseOnlineVoice(voiceName: string): { provider: OnlineProvider; model: string; voice: string } | undefined {
  const m = /^online:(openrouter):([^#]+)#(.*)$/.exec(voiceName);
  return m ? { provider: m[1] as OnlineProvider, model: m[2]!, voice: m[3]! } : undefined;
}

/** Nome da voz para a pessoa: "Luana" (MAI), "Kore" (Gemini), o do modelo quando ele não tem vozes (Fish). */
export function onlineVoiceTitle(voiceName: string): string {
  const parsed = parseOnlineVoice(voiceName);
  if (!parsed) return voiceName;
  if (!parsed.voice) return onlineModel(parsed.model).label;
  return /^[a-z]{2}-[A-Z]{2}-([^:]+):/.exec(parsed.voice)?.[1] ?? parsed.voice;
}

/**
 * As vozes do modelo para uma página em `lang`. A de um idioma só fica com o idioma dela (o rótulo mostra a região); a
 * que fala qualquer idioma recebe o da página, sem região. Sem tempo das palavras: só destacam a frase.
 */
export function onlineVoices(model: string, lang: string): VoiceInfo[] {
  const base = lang.slice(0, 2).toLowerCase();
  return onlineModel(model).voices
    .filter((v) => !v.lang || v.lang.slice(0, 2).toLowerCase() === base)
    .map((v) => ({
      voiceName: onlineVoiceName(onlineModel(model).id, v.id),
      lang: v.lang ?? base,
      remote: true,
      eventTypes: ['start', 'end', 'error'],
    }));
}
