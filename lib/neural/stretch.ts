// Compressão e expansão de tempo sem mudar o tom (WSOLA). As vozes naturais e as online são sintetizadas sempre a 1×, e a
// velocidade da leitura sai toda daqui, na reprodução (playback.ts): trocar de velocidade não sintetiza de novo.

/** Janela de 30 ms, com passo de saída de meia janela. */
const FRAME_S = 0.03;
/** Quanto cada janela pode escorregar para casar com a anterior. */
const TOLERANCE_S = 0.01;

/**
 * Estica uma frase que chega em trechos: cada chamada recebe o trecho seguinte e devolve o áudio já pronto, `factor`
 * vezes mais rápido e com o mesmo tom. A emenda entre dois trechos sai contínua: o fim de cada um espera o próximo, e
 * `last` solta o resto. No total saem `len / factor` amostras.
 */
export function createStretch(sampleRate: number, factor: number): (audio: Float32Array, last: boolean) => Float32Array {
  if (factor === 1) return (audio) => audio;
  const hs = Math.max(2, Math.round((FRAME_S * sampleRate) / 2));
  const n = 2 * hs;
  const tol = Math.round(TOLERANCE_S * sampleRate);
  // Hann periódica: as metades de duas janelas vizinhas somam 1.
  const window = Float32Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

  let input = new Float32Array(0); // o que ainda pode ser usado da entrada
  let base = 0; // a posição de input[0] na frase
  let prev = 0; // onde começou, na frase, a janela anterior
  let k = 0; // a próxima janela
  let sent = 0;
  const tail = new Float32Array(hs); // a segunda metade da janela anterior

  /** O começo, perto de `nominal`, que mais se parece com a continuação da janela anterior. */
  function match(nominal: number, end: number): number {
    const target = prev + hs - base;
    const lo = Math.max(0, nominal - tol - base);
    const hi = Math.min(nominal + tol - base, end - base - hs); // a janela não passa do fim: seria silêncio na emenda
    const size = Math.min(hs, input.length - target);
    const score = (s: number, step: number) => {
      let c = 0;
      for (let i = 0; i < size; i += step) c += input[s + i]! * input[target + i]!;
      return c;
    };
    if (hi <= lo) return Math.max(0, hi) + base;
    const search = (from: number, to: number, step: number) => {
      let best = -Infinity;
      let at = from;
      for (let s = from; s <= to; s += step) {
        const c = score(s, step);
        if (c > best) {
          best = c;
          at = s;
        }
      }
      return at;
    };
    // De duas em duas amostras e depois afinado: um quarto da conta, que no Safari roda na página lida.
    const near = search(lo, hi, 2);
    return search(Math.max(lo, near - 1), Math.min(hi, near + 1), 1) + base;
  }

  return (audio, last) => {
    const joined = new Float32Array(input.length + audio.length);
    joined.set(input);
    joined.set(audio, input.length);
    input = joined;
    const end = base + input.length;
    const total = Math.round(end / factor); // só vale no último trecho
    const out: Float32Array[] = [];
    for (; last ? k * hs < total : Math.round(k * hs * factor) + tol + n <= end; k++) {
      const start = k ? match(Math.round(k * hs * factor), end) : 0;
      const from = start - base;
      const hop = new Float32Array(hs);
      for (let i = 0; i < hs; i++) {
        const x = input[from + i] ?? 0;
        hop[i] = k ? tail[i]! + window[i]! * x : x; // a primeira janela não tem anterior: entra inteira
        tail[i] = window[hs + i]! * (input[from + hs + i] ?? 0);
      }
      out.push(hop);
      prev = start;
    }
    const length = last ? Math.max(0, total - sent) : out.length * hs;
    const result = new Float32Array(length);
    out.forEach((hop, i) => result.set(hop.subarray(0, Math.max(0, length - i * hs)), Math.min(length, i * hs)));
    sent += length;
    // Guarda da continuação da janela anterior em diante, ou do alcance da próxima, o que vier antes.
    const keep = Math.max(0, Math.min(prev + hs, Math.round(k * hs * factor) - tol, end) - base);
    input = input.slice(keep);
    base += keep;
    return result;
  };
}
