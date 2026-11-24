// Worker da página perf.html: uma sessão do Kitten com N threads no WASM, ou no WebGPU.
declare const __ORT_DIST__: string;

type Ort = typeof import('onnxruntime-web/wasm');
let ort: Ort;
let session: import('onnxruntime-web/wasm').InferenceSession;

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      ort = data.ep === 'webgpu' ? ((await import('onnxruntime-web/webgpu')) as unknown as Ort) : await import('onnxruntime-web/wasm');
      ort.env.wasm.wasmPaths = __ORT_DIST__;
      ort.env.wasm.numThreads = data.threads;
      session = await ort.InferenceSession.create(data.model, { executionProviders: [data.ep] });
      postMessage({ type: 'ready' });
      return;
    }
    const t0 = performance.now();
    const out = await session.run({
      input_ids: new ort.Tensor('int64', data.ids, [1, data.ids.length]),
      style: new ort.Tensor('float32', data.style, [1, 256]),
      speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
    });
    postMessage({ type: 'done', id: data.id, samples: (out.waveform!.data as Float32Array).length, ms: performance.now() - t0 });
  } catch (e) {
    postMessage({ type: 'error', id: data.id, error: String((e as Error)?.message ?? e) });
  }
};
