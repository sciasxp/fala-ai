// Compressão de tempo sem mudar o tom (WSOLA). Os modelos de voz natural perdem palavras acima de 1,5×: o Kokoro
// engole o começo da frase e o Kitten, o fim (medido com o Whisper no kokoro_onnx e no kittenml, as referências).
// Acima disso o modelo fala a 1,5× e o resto da velocidade sai daqui.

/** Janela de 30 ms, com passo de saída de meia janela. */
const FRAME_S = 0.03;
/** Quanto cada janela pode escorregar para casar com a anterior. */
const TOLERANCE_S = 0.01;

/**
 * `audio` tocado `factor` vezes mais rápido, com o mesmo tom: o áudio sai com `len / factor` amostras. Cada janela é
 * tirada perto do ponto nominal da entrada, no deslocamento que mais se parece com a continuação da janela anterior.
 */
export function stretch(audio: Float32Array, sampleRate: number, factor: number): Float32Array {
  if (factor === 1 || audio.length === 0) return audio;
  const n = Math.max(4, Math.round(FRAME_S * sampleRate));
  const hs = n >> 1;
  const ha = hs * factor;
  const tol = Math.round(TOLERANCE_S * sampleRate);
  const outLen = Math.round(audio.length / factor);
  const window = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  const out = new Float32Array(outLen + n);
  const weight = new Float32Array(outLen + n);
  const at = (i: number) => (i >= 0 && i < audio.length ? audio[i]! : 0);

  let prev = 0; // onde começou, na entrada, a janela anterior
  for (let k = 0; k * hs < outLen; k++) {
    let start = Math.round(k * ha);
    if (k > 0) {
      // A continuação natural da janela anterior começa em prev + hs; casa a metade que vai se sobrepor.
      const target = prev + hs;
      let best = -Infinity;
      let bestStart = start;
      for (let d = -tol; d <= tol; d++) {
        const s = start + d;
        let c = 0;
        for (let i = 0; i < hs; i++) c += at(s + i) * at(target + i);
        if (c > best) {
          best = c;
          bestStart = s;
        }
      }
      start = bestStart;
    }
    const base = k * hs;
    for (let i = 0; i < n; i++) {
      out[base + i]! += window[i]! * at(start + i);
      weight[base + i]! += window[i]!;
    }
    prev = start;
  }
  const result = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) result[i] = weight[i]! > 1e-3 ? out[i]! / weight[i]! : out[i]!;
  return result;
}
