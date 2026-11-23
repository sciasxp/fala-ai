// Arquivos da voz natural que a pessoa baixa uma vez: o modelo e as vozes do catálogo. A revisão do Hugging Face é
// fixa (veja o motor), então os tamanhos são exatos e dão o total do progresso mesmo sem Content-Length.

import { NEURAL_PREFIX, NEURAL_VOICES } from '../voices';

export const MODEL_PATH = 'onnx/model_quantized.onnx';
export const voicePath = (id: string) => `voices/${id}.bin`;

/** Modelo e vozes, nesta ordem: o modelo é quase todo o tamanho. */
export const DOWNLOAD_FILES: { path: string; bytes: number }[] = [
  { path: MODEL_PATH, bytes: 92_361_055 },
  // Cada voz: 510 linhas de estilo × 256 floats de 4 bytes.
  ...NEURAL_VOICES.map((v) => ({ path: voicePath(v.voiceName.slice(NEURAL_PREFIX.length)), bytes: 522_240 })),
];

export const DOWNLOAD_BYTES = DOWNLOAD_FILES.reduce((n, f) => n + f.bytes, 0);
