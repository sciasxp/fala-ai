// As redes ONNX do gepard no ORT Web, na própria página do motor (o laço é quase todo espera da GPU): passo e codec no
// WebGPU em fp16, embedding de áudio no WASM. Configuração medida em bench/browser/gepard.html (no Chromium, ~27 ms
// por quadro e o primeiro áudio em ~0,5 s). Os arquivos vêm do cache como Blob, e o ORT os lê por URL, sem cópia
// inteira na memória do JS. O ORT do WebGPU só é carregado quando a pessoa usa o gepard.
import type { GepardConfig } from '../../lib/neural/gepard';
import type { GepardNet } from './models/gepard';

export async function openGepardNet(blob: (path: string) => Promise<Blob>, cfg: GepardConfig): Promise<GepardNet> {
  // Sem os tipos do WebGPU no projeto: só a checagem de que há adaptador.
  const gpu = (navigator as { gpu?: { requestAdapter(): Promise<unknown> } }).gpu;
  if (!(await gpu?.requestAdapter())) throw new Error('gepard: o navegador não tem WebGPU');
  const ort = await import('onnxruntime-web/webgpu');
  ort.env.wasm.numThreads = 1;

  async function open(name: string, ep: 'webgpu' | 'wasm', opts: object = {}) {
    const [model, data] = await Promise.all([name, `${name}.data`].map(async (p) => URL.createObjectURL(await blob(p))));
    try {
      return await ort.InferenceSession.create(model!, {
        executionProviders: [ep], logSeverityLevel: 3, externalData: [{ path: `${name}.data`, data: data! }], ...opts,
      });
    } finally {
      URL.revokeObjectURL(model!);
      URL.revokeObjectURL(data!);
    }
  }
  const step = await open('step.fp16.onnx', 'webgpu', { preferredOutputLocation: { present_k: 'gpu-buffer', present_v: 'gpu-buffer' } });
  const audio = await open('audio_embed.fp16.onnx', 'wasm');
  const codec = await open('codec_decode_t64.fp16.onnx', 'webgpu');

  const heads = cfg.vocab_sizes.length;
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
    async decode(codes) {
      const out = await codec.run({ codes: new ort.Tensor('int64', codes, [1, heads, cfg.codec_chunk]) });
      return (await out.audio!.getData()) as Float32Array;
    },
    end() {
      release();
      k = v = empty();
    },
  };
}
