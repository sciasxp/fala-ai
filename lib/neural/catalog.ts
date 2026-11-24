// Catálogo de modelos da voz natural: as vozes de cada modelo, o padrão de cada idioma e os arquivos que a pessoa baixa
// uma vez (o modelo e as vozes dele). É o único lugar que diz de qual modelo é uma voz. As revisões do Hugging Face são
// fixas (veja o motor), então os tamanhos são exatos e dão o total do progresso mesmo sem Content-Length. O pacote de
// dados do espeak do Kitten (900 KB) vai na própria extensão, não aqui.

import type { VoiceInfo } from '../messages';

/** Vozes do motor neural: `neural:pf_dora`. As demais são do sistema. */
export const NEURAL_PREFIX = 'neural:';
export const isNeuralVoice = (voiceName: string) => voiceName.startsWith(NEURAL_PREFIX);

/** Vozes naturais (Kitten em pt-BR, Kokoro). Entram na lista depois do download do modelo; destacam cada palavra. */
export const NEURAL_VOICES: VoiceInfo[] = [
  ['kt_beatriz', 'pt-BR'], ['kt_camila', 'pt-BR'], ['kt_rafael', 'pt-BR'], ['kt_thiago', 'pt-BR'],
  ['pf_dora', 'pt-BR'], ['pm_alex', 'pt-BR'], ['ef_dora', 'es-ES'], ['am_michael', 'en-US'],
  ['af_heart', 'en-US'],
].map(([id, lang]) => ({ voiceName: NEURAL_PREFIX + id, lang: lang!, remote: false, eventTypes: ['start', 'word', 'end', 'error'] }));

/** Voz natural padrão de cada idioma do produto, depois do download. Em inglês, a Michael (banca de 2026-11-24). */
export const NEURAL_DEFAULT: Record<string, string> = { pt: 'neural:kt_beatriz', es: 'neural:ef_dora', en: 'neural:am_michael' };

export type ModelId = 'kokoro' | 'kitten';

export interface ModelAssets {
  /** Cache Storage onde ficam os arquivos do modelo. */
  cache: string;
  /** Pasta do repositório do Hugging Face, numa revisão fixa. */
  base: string;
  model: string;
  /** Modelo e vozes, nesta ordem: o modelo é quase todo o tamanho. */
  files: { path: string; bytes: number }[];
}

/** As vozes do Kitten têm o prefixo `kt_`; as demais são do Kokoro. */
export const KITTEN_PREFIX = 'kt_';
export const modelOf = (voiceId: string): ModelId => (voiceId.startsWith(KITTEN_PREFIX) ? 'kitten' : 'kokoro');
/** O modelo de uma voz natural pelo nome completo (`neural:kt_beatriz`). */
export const modelOfVoice = (voiceName: string): ModelId => modelOf(voiceName.slice(NEURAL_PREFIX.length));
const voiceId = (v: { voiceName: string }) => v.voiceName.slice(NEURAL_PREFIX.length);

/** Kokoro com timestamps: as durações por token vêm daqui. */
export const voicePath = (id: string) => `voices/${id}.bin`;
/** Cada voz do Kokoro: 510 linhas de estilo × 256 floats de 4 bytes. */
const KOKORO_VOICE_BYTES = 522_240;

export const KITTEN_VOICES_PATH = 'voices_pt.npz';

export const MODELS: Record<ModelId, ModelAssets> = {
  kokoro: {
    cache: 'kokoro-v1',
    base: 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/dd4401a9add81ac692d20e240d22ec9dda82cc29/',
    model: 'onnx/model_quantized.onnx',
    files: [
      { path: 'onnx/model_quantized.onnx', bytes: 92_361_055 },
      ...NEURAL_VOICES.filter((v) => modelOfVoice(v.voiceName) === 'kokoro').map((v) => ({ path: voicePath(voiceId(v)), bytes: KOKORO_VOICE_BYTES })),
    ],
  },
  // Kitten 2 mini int4 (fase 8: soa igual ao int8 e baixa 35 MB a menos); o .npz tem as 13 vozes pt (as 4 do catálogo e mais 9 em inglês).
  kitten: {
    cache: 'kitten-mini-v1',
    base: 'https://huggingface.co/KittenML/kitten-tts-2-mini/resolve/8e89ae2a718ee4bb893c67d67657e520e6112faf/',
    model: 'kitten_tts_2_mini_int4.onnx',
    files: [
      { path: 'kitten_tts_2_mini_int4.onnx', bytes: 47_468_831 },
      { path: KITTEN_VOICES_PATH, bytes: 6_792_306 },
    ],
  },
};

/** O modelo da voz natural padrão do idioma: o único baixado de início. */
export const modelForLang = (lang: string): ModelId => modelOfVoice(NEURAL_DEFAULT[lang.slice(0, 2).toLowerCase()] ?? NEURAL_DEFAULT.pt!);

export const downloadBytes = (model: ModelId) => MODELS[model].files.reduce((n, f) => n + f.bytes, 0);

/** As vozes do catálogo que são deste modelo, na ordem do catálogo. */
export const voicesOf = (model: ModelId) => NEURAL_VOICES.filter((v) => modelOfVoice(v.voiceName) === model);
