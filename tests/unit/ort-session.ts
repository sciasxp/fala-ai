// A sessão do Modelo de voz natural no Node: o ORT WASM, como no worker do motor (entrypoints/engine/worker.ts), com
// o arquivo .onnx local. Para os testes com o modelo de verdade.
import { readFileSync } from 'node:fs';
import * as ort from 'onnxruntime-web';
import type { Session } from '../../entrypoints/engine/models/model';

export async function ortSession(path: string, threads: number): Promise<Session> {
  ort.env.wasm.numThreads = threads;
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(path)), { executionProviders: ['wasm'] });
  return {
    async run(ids, style, speed) {
      const out = await session.run({
        input_ids: new ort.Tensor('int64', ids, [1, ids.length]),
        style: new ort.Tensor('float32', style, [1, style.length]),
        speed: new ort.Tensor('float32', new Float32Array([speed]), [1]),
      });
      // Como o worker: as durações do Kitten vêm em int64.
      return {
        audio: new Float32Array(out.waveform!.data as Float32Array),
        durations: Float32Array.from(out.durations!.data as ArrayLike<number | bigint>, Number),
      };
    },
  };
}
