// As redes ONNX do gepard no ORT Web. Codec sempre no WebGPU fp16, na própria página do motor. O passo depende do
// navegador (medido em bench/browser/gepard.html):
// - Chromium: passo fp16 no WebGPU, também aqui (~27 ms por quadro, primeiro áudio em ~0,5 s);
// - WebKit (Zigzag): passo fp32 no WASM, num worker (18,7 ms por quadro; no WebGPU do WebKit eram ~40, perto do
//   limite do tempo real, com pausas). Ver gepard-step-worker.ts.
// Os arquivos vêm do cache como Blob, e o ORT os lê por URL, sem cópia inteira na memória do JS. O ORT do WebGPU só é
// carregado quando a pessoa usa o gepard.
import type { GepardConfig } from '../../lib/neural/gepard';
import type { StepRequest, StepResponse } from './gepard-step-worker';
import type { GepardNet, StepOut } from './models/gepard';

/** WebKit (o Zigzag se apresenta como Safari): passo no WASM. Todo Chromium tem "Chrome/" no user agent. */
export const STEP_ON_WASM = !/Chrome\//.test(navigator.userAgent);

const urlOf = async (blob: (path: string) => Promise<Blob>, path: string) => URL.createObjectURL(await blob(path));

/** Passo e embedding de áudio no worker; um pedido por vez (o laço espera cada quadro). */
async function wasmStep(blob: (path: string) => Promise<Blob>, cfg: GepardConfig) {
  const worker = new Worker(new URL('./gepard-step-worker.ts', import.meta.url), { type: 'module' });
  let waiting: { resolve(r: StepResponse): void; reject(e: Error): void } | null = null;
  worker.onmessage = ({ data }: MessageEvent<StepResponse>) => {
    const w = waiting;
    waiting = null;
    if (data.type === 'error') w?.reject(new Error(`gepard: ${data.error}`));
    else w?.resolve(data);
  };
  worker.onerror = (e) => {
    waiting?.reject(new Error(`gepard: worker: ${e.message}`));
    waiting = null;
  };
  const ask = (req: StepRequest, transfer: Transferable[] = []) =>
    new Promise<StepResponse>((resolve, reject) => {
      waiting = { resolve, reject };
      worker.postMessage(req, transfer);
    });
  const out = async (req: StepRequest, transfer?: Transferable[]): Promise<StepOut> => {
    const r = await ask(req, transfer);
    if (r.type !== 'out') throw new Error('gepard: resposta inesperada do worker');
    return r;
  };

  const urls = await Promise.all(['step.onnx', 'step.onnx.data', 'audio_embed.fp16.onnx', 'audio_embed.fp16.onnx.data'].map((p) => urlOf(blob, p)));
  try {
    const [step, stepData, audio, audioData] = urls as [string, string, string, string];
    await ask({
      type: 'init', step, stepData, audio, audioData,
      layers: cfg.layers, kvHeads: cfg.kv_heads, headDim: cfg.head_dim, heads: cfg.vocab_sizes.length,
    });
  } catch (e) {
    worker.terminate();
    throw e;
  } finally {
    urls.forEach((u) => URL.revokeObjectURL(u));
  }
  return {
    start: (embeds: Float32Array, length: number) => out({ type: 'start', embeds, length, hidden: cfg.hidden_size }, [embeds.buffer]),
    next: (frame: BigInt64Array) => out({ type: 'next', frame }),
    end: () => worker.postMessage({ type: 'end' } satisfies StepRequest),
  };
}

export async function openGepardNet(blob: (path: string) => Promise<Blob>, cfg: GepardConfig): Promise<GepardNet> {
  // Sem os tipos do WebGPU no projeto: só a checagem de que há adaptador.
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!(await gpu?.requestAdapter())) throw new Error('gepard: o navegador não tem WebGPU');
  const ort = await import('onnxruntime-web/webgpu');
  ort.env.wasm.numThreads = 1;

  async function open(name: string, ep: 'webgpu' | 'wasm', opts: object = {}) {
    const [model, data] = await Promise.all([name, `${name}.data`].map((p) => urlOf(blob, p)));
    try {
      return await ort.InferenceSession.create(model!, {
        executionProviders: [ep], logSeverityLevel: 3, externalData: [{ path: `${name}.data`, data: data! }], ...opts,
      });
    } finally {
      URL.revokeObjectURL(model!);
      URL.revokeObjectURL(data!);
    }
  }
  const heads = cfg.vocab_sizes.length;
  const codec = await open('codec_decode_t64.fp16.onnx', 'webgpu');
  const decode = async (codes: BigInt64Array) => {
    const out = await codec.run({ codes: new ort.Tensor('int64', codes, [1, heads, cfg.codec_chunk]) });
    return (await out.audio!.getData()) as Float32Array;
  };
  if (STEP_ON_WASM) return { ...(await wasmStep(blob, cfg)), decode };

  const step = await open('step.fp16.onnx', 'webgpu', { preferredOutputLocation: { present_k: 'gpu-buffer', present_v: 'gpu-buffer' } });
  const audio = await open('audio_embed.fp16.onnx', 'wasm');
  type Tensor = InstanceType<typeof ort.Tensor>;
  const empty = (): Tensor => new ort.Tensor('float32', new Float32Array(0), [cfg.layers, 1, cfg.kv_heads, 0, cfg.head_dim]);
  let k = empty();
  let v = k;
  const release = () => {
    if (k.location === 'gpu-buffer') k.dispose();
    if (v.location === 'gpu-buffer') v.dispose();
  };
  async function run(x: Tensor) {
    const r = await step.run({ inputs_embeds: x, past_k: k, past_v: v });
    const logits = (await r.logits!.getData()) as Float32Array;
    const stop = Number((await r.stop!.getData())[0]);
    release();
    k = r.present_k!;
    v = r.present_v!;
    return { logits, stop };
  }

  return {
    start(embeds, length) {
      release();
      k = v = empty();
      return run(new ort.Tensor('float32', embeds, [1, length, cfg.hidden_size]));
    },
    async next(frame) {
      const x = (await audio.run({ frame: new ort.Tensor('int64', frame, [1, heads]) })).embed!;
      return run(x);
    },
    decode,
    end() {
      release();
      k = v = empty();
    },
  };
}
