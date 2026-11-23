// Spike neural: um worker do pool WASM. Cada um tem a própria sessão de uma thread; o pool sintetiza frases
// diferentes em paralelo, porque o iframe não é cross-origin isolated e o WASM não pode usar threads.
import * as ort from './vendor/ort/ort.webgpu.bundle.min.mjs';

let session = null;
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'init') {
      ort.env.wasm.wasmPaths = data.wasmPaths;
      ort.env.wasm.numThreads = 1;
      session = await ort.InferenceSession.create(data.model, { executionProviders: ['wasm'] });
      self.postMessage({ type: 'ready', inputs: session.inputNames, outputs: session.outputNames });
      return;
    }
    if (data.type === 'run') {
      const idsName = session.inputNames.find((n) => /input_ids|tokens/.test(n));
      const out = await session.run({
        [idsName]: new ort.Tensor('int64', data.ids, [1, data.ids.length]),
        style: new ort.Tensor('float32', data.style, [1, 256]),
        speed: new ort.Tensor('float32', new Float32Array([1]), [1]),
      });
      const audio = new Float32Array(out[session.outputNames[0]].data);
      const durOut = session.outputNames[1] ? out[session.outputNames[1]].data : null;
      const dur = durOut ? Float64Array.from(durOut, Number) : null;
      self.postMessage({ type: 'done', id: data.id, audio, dur }, [audio.buffer]);
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: data.id, error: String(e?.message ?? e) });
  }
};
