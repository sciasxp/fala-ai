// Catálogo de modelos da voz natural: as vozes de cada modelo, o padrão de cada idioma e os arquivos que a pessoa baixa
// uma vez (o modelo e as vozes dele). É o único lugar que diz de qual modelo é uma voz. As revisões do Hugging Face são
// fixas (veja o motor), então os tamanhos são exatos e dão o total do progresso mesmo sem Content-Length. O pacote de
// dados do espeak do Kitten (900 KB) vai na própria extensão, não aqui.

import type { VoiceInfo } from '../messages';

/** Vozes do motor neural: `neural:pf_dora`. As demais são do sistema. */
export const NEURAL_PREFIX = 'neural:';
export const isNeuralVoice = (voiceName: string) => voiceName.startsWith(NEURAL_PREFIX);

/** Builds em que a voz de desenvolvimento do gepard aparece (`wxt` e `wxt build --mode gepard`). */
export const GEPARD_DEV = import.meta.env.MODE === 'development' || import.meta.env.MODE === 'gepard';

/** Vozes naturais (Kitten em pt-BR e en-US, Kokoro). Entram na lista depois do download do modelo; destacam cada palavra. */
export const NEURAL_VOICES: VoiceInfo[] = [
  ['kt_beatriz', 'pt-BR'], ['kt_camila', 'pt-BR'], ['kt_rafael', 'pt-BR'], ['kt_thiago', 'pt-BR'],
  ['pf_dora', 'pt-BR'], ['pm_alex', 'pt-BR'], ['ef_dora', 'es-ES'], ['am_michael', 'en-US'],
  ['af_heart', 'en-US'], ['kt_grace', 'en-US'], ['kt_vincent', 'en-US'],
  // Gepard: a voz de desenvolvimento (OmniVoice, CC-BY-NC) não vai para a loja nem para o Hugging Face; só aparece nos
  // builds de desenvolvimento e vem do servidor local (bench/serve_cors.py). A voz gravada para distribuir entra aqui.
  ...(GEPARD_DEV ? [['gp_dev', 'pt-BR']] : []),
].map(([id, lang]) => ({ voiceName: NEURAL_PREFIX + id, lang: lang!, remote: false, eventTypes: ['start', 'word', 'end', 'error'] }));

/** Voz natural padrão de cada idioma do produto, depois do download. Em inglês, a Michael (banca de 2026-11-24). */
export const NEURAL_DEFAULT: Record<string, string> = { pt: 'neural:kt_beatriz', es: 'neural:ef_dora', en: 'neural:am_michael' };

export type ModelId = 'kokoro' | 'kitten' | 'gepard';

export interface ModelAssets {
  /** Cache Storage onde ficam os arquivos do modelo. */
  cache: string;
  /** Pasta do repositório do Hugging Face, numa revisão fixa. */
  base: string;
  model: string;
  /** Modelo e vozes, nesta ordem: o modelo é quase todo o tamanho. */
  files: { path: string; bytes: number }[];
}

/** As vozes do Kitten têm o prefixo `kt_`, as do Gepard `gp_`; as demais são do Kokoro. */
export const KITTEN_PREFIX = 'kt_';
export const GEPARD_PREFIX = 'gp_';
export const modelOf = (voiceId: string): ModelId =>
  voiceId.startsWith(KITTEN_PREFIX) ? 'kitten' : voiceId.startsWith(GEPARD_PREFIX) ? 'gepard' : 'kokoro';
/** O modelo de uma voz natural pelo nome completo (`neural:kt_beatriz`). */
export const modelOfVoice = (voiceName: string): ModelId => modelOf(voiceName.slice(NEURAL_PREFIX.length));
const voiceId = (v: { voiceName: string }) => v.voiceName.slice(NEURAL_PREFIX.length);

/** Kokoro com timestamps: as durações por token vêm daqui. */
export const voicePath = (id: string) => `voices/${id}.bin`;
/** Cada voz do Kokoro: 510 linhas de estilo × 256 floats de 4 bytes. */
const KOKORO_VOICE_BYTES = 522_240;
/** Cada voz do Gepard: 8 × 1024 floats de 4 bytes. */
const GEPARD_VOICE_BYTES = 32_768;

/** As vozes do Kitten em cada idioma que ele fala aqui. */
export const KITTEN_VOICES_PATH = 'voices_pt.npz';
export const KITTEN_VOICES_EN_PATH = 'voices_en.npz';

export const MODELS: Record<ModelId, ModelAssets> = {
  // Kokoro int8 só nos pesos (fase 13), exportado de bench/kokoro_dq8.py: o mesmo tempo do q8 no WASM e roda no WebGPU.
  kokoro: {
    cache: 'kokoro-v1',
    base: 'https://huggingface.co/sciasxp/Kokoro-82M-v1.0-ONNX-dq8/resolve/038ad60cff22af586b6e4ac9dae6bf7d1f1a1926/',
    model: 'model_dq8.onnx',
    files: [
      { path: 'model_dq8.onnx', bytes: 83_072_428 },
      ...NEURAL_VOICES.filter((v) => modelOfVoice(v.voiceName) === 'kokoro').map((v) => ({ path: voicePath(voiceId(v)), bytes: KOKORO_VOICE_BYTES })),
    ],
  },
  // Kitten 2 mini int4 (fase 8: soa igual ao int8 e baixa 35 MB a menos); um .npz de vozes por idioma.
  kitten: {
    cache: 'kitten-mini-v1',
    base: 'https://huggingface.co/KittenML/kitten-tts-2-mini/resolve/8e89ae2a718ee4bb893c67d67657e520e6112faf/',
    model: 'kitten_tts_2_mini_int4.onnx',
    files: [
      { path: 'kitten_tts_2_mini_int4.onnx', bytes: 47_468_831 },
      { path: KITTEN_VOICES_PATH, bytes: 6_792_306 },
      { path: KITTEN_VOICES_EN_PATH, bytes: 5_747_328 },
    ],
  },
  // Gepard 1.0 em ONNX (bench/gepard_onnx.py): o passo depende do navegador (gepardFiles); a tabela de embeddings de
  // texto é lida em pedaços direto do cache. Cada voz é um prefixo de 8 × 1024 floats.
  gepard: {
    cache: 'gepard-v1',
    base: 'https://huggingface.co/sciasxp/gepard-1.0-onnx/resolve/b30d26e95b87303d6c92487eb9ee1b85c1d0b3f5/',
    model: 'step.fp16.onnx',
    files: gepardFiles(false),
  },
};

/**
 * Os arquivos do gepard: no Chromium o passo fp16 roda no WebGPU; no WebKit (Zigzag) o fp32 roda no WASM, que lá é
 * mais rápido (entrypoints/engine/gepard-net.ts). O resto é comum: codec, embeddings, tokenizador e vozes.
 */
export function gepardFiles(stepOnWasm: boolean): ModelAssets['files'] {
  const step = stepOnWasm
    ? [{ path: 'step.onnx.data', bytes: 1_028_642_304 }, { path: 'step.onnx', bytes: 3_280_300 }]
    : [{ path: 'step.fp16.onnx.data', bytes: 514_306_048 }, { path: 'step.fp16.onnx', bytes: 3_198_160 }];
  return [
    ...step,
    { path: 'embed_tokens.f16.bin', bytes: 508_559_360 },
    { path: 'codec_decode_t64.fp16.onnx.data', bytes: 81_202_060 },
    { path: 'tokenizer.json', bytes: 19_989_343 },
    { path: 'codec_decode_t64.fp16.onnx', bytes: 4_999_901 },
    { path: 'audio_embed.fp16.onnx.data', bytes: 4_200_448 },
    { path: 'audio_embed.fp16.onnx', bytes: 109_581 },
    { path: 'tokenizer_config.json', bytes: 1_102 },
    { path: 'gepard.json', bytes: 819 },
    ...NEURAL_VOICES.filter((v) => modelOfVoice(v.voiceName) === 'gepard').map((v) => ({ path: voicePath(voiceId(v)), bytes: GEPARD_VOICE_BYTES })),
  ];
}

/** O modelo da voz natural padrão do idioma: o único baixado de início. */
export const modelForLang = (lang: string): ModelId => modelOfVoice(NEURAL_DEFAULT[lang.slice(0, 2).toLowerCase()] ?? NEURAL_DEFAULT.pt!);

export const downloadBytes = (model: ModelId) => MODELS[model].files.reduce((n, f) => n + f.bytes, 0);

/** As vozes do catálogo que são deste modelo, na ordem do catálogo. */
export const voicesOf = (model: ModelId) => NEURAL_VOICES.filter((v) => modelOfVoice(v.voiceName) === model);
