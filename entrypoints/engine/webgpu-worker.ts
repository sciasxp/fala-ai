// O worker da GPU: a sessão do Kitten ou do Kokoro no WebGPU (fase 13). O que o WebGPU não faz roda no WASM deste mesmo
// pacote.
import * as ort from 'onnxruntime-web/webgpu';
import { serve } from './worker-serve';

// logSeverityLevel 3: sem o aviso de que alguns nós ficaram no WASM.
serve(ort as unknown as Parameters<typeof serve>[0], { executionProviders: ['webgpu'], logSeverityLevel: 3 });
