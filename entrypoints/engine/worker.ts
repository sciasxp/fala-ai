// Um worker do pool do motor neural: uma sessão (Kokoro ou Kitten) no ORT WASM com 1 thread. A página do motor não é
// cross-origin isolated, então o WASM não tem threads; o paralelismo vem de vários workers em frases diferentes.
import * as ort from 'onnxruntime-web/wasm';

export type WorkerRequest =
  | { type: 'init'; model: Uint8Array }
  | { type: 'run'; id: number; ids: BigInt64Array; style: Float32Array; speed: number };

export type WorkerResponse =
  | { type: 'ready' }
  | { type: 'done'; id: number; audio: Float32Array; durations: Float32Array }
  | { type: 'error'; id?: number; error: string };

const post = (msg: WorkerResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

let session: ort.InferenceSession | null = null;

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    if (data.type === 'init') {
      ort.env.wasm.numThreads = 1;
      session = await ort.InferenceSession.create(data.model, { executionProviders: ['wasm'] });
      post({ type: 'ready' });
      return;
    }
    if (!session) throw new Error('worker sem sessão');
    const out = await session.run({
      input_ids: new ort.Tensor('int64', data.ids, [1, data.ids.length]),
      style: new ort.Tensor('float32', data.style, [1, data.style.length]),
      speed: new ort.Tensor('float32', new Float32Array([data.speed]), [1]),
    });
    const audio = new Float32Array(out.waveform!.data as Float32Array);
    // Kokoro: float32; Kitten: int64 (BigInt64Array, que o Float32Array não copia direto).
    const durations = Float32Array.from(out.durations!.data as ArrayLike<number | bigint>, Number);
    post({ type: 'done', id: data.id, audio, durations }, [audio.buffer, durations.buffer]);
  } catch (e) {
    post({ type: 'error', id: data.type === 'run' ? data.id : undefined, error: String((e as Error)?.message ?? e) });
  }
};
