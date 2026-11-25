// O passo do gepard no WASM fp32, num worker: no WebKit (Zigzag) é o caminho rápido (18,7 ms por quadro, contra ~40
// no WebGPU), e no worker os ~19 ms de cada quadro não travam a página onde o iframe do motor está. O embedding de
// áudio e o cache KV ficam aqui também; só os logits e o stop voltam. O codec continua no WebGPU (gepard-net.ts).
import * as ort from 'onnxruntime-web/wasm';

export type StepRequest =
  | { type: 'init'; step: string; stepData: string; audio: string; audioData: string; layers: number; kvHeads: number; headDim: number; heads: number }
  | { type: 'start'; embeds: Float32Array; length: number; hidden: number }
  | { type: 'next'; frame: BigInt64Array }
  | { type: 'end' };

export type StepResponse =
  | { type: 'ready' }
  | { type: 'out'; logits: Float32Array; stop: number }
  | { type: 'error'; error: string };

const post = (msg: StepResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(msg, transfer);

let step: ort.InferenceSession;
let audio: ort.InferenceSession;
let dims: Extract<StepRequest, { type: 'init' }>;
let k: ort.Tensor;
let v: ort.Tensor;
const empty = () => new ort.Tensor('float32', new Float32Array(0), [dims.layers, 1, dims.kvHeads, 0, dims.headDim]);

async function run(x: ort.Tensor) {
  const r = await step.run({ inputs_embeds: x, past_k: k, past_v: v });
  k = r.present_k!;
  v = r.present_v!;
  const logits = new Float32Array(r.logits!.data as Float32Array);
  post({ type: 'out', logits, stop: Number((r.stop!.data as Float32Array)[0]) }, [logits.buffer]);
}

const open = (model: string, data: string, name: string) =>
  ort.InferenceSession.create(model, { executionProviders: ['wasm'], logSeverityLevel: 3, externalData: [{ path: `${name}.data`, data }] });

// As threads do WASM (se houver) carregam este arquivo com o nome "em-pthread": nelas quem responde é o ORT.
if (!self.name.startsWith('em-pthread')) self.onmessage = async ({ data }: MessageEvent<StepRequest>) => {
  try {
    if (data.type === 'init') {
      ort.env.wasm.numThreads = 1; // o iframe do Zigzag não é isolado
      dims = data;
      [step, audio] = await Promise.all([open(data.step, data.stepData, 'step.onnx'), open(data.audio, data.audioData, 'audio_embed.fp16.onnx')]);
      k = v = empty();
      post({ type: 'ready' });
    } else if (data.type === 'start') {
      k = v = empty();
      await run(new ort.Tensor('float32', data.embeds, [1, data.length, data.hidden]));
    } else if (data.type === 'next') {
      const x = (await audio.run({ frame: new ort.Tensor('int64', data.frame, [1, dims.heads]) })).embed!;
      await run(x);
    } else {
      k = v = empty();
    }
  } catch (e) {
    post({ type: 'error', error: String((e as Error)?.message ?? e) });
  }
};
