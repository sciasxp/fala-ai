// Um worker do pool do motor neural: uma sessão (Kokoro ou Kitten) no ORT WASM, com as threads que o pool der (mais de
// 1 só na página isolada; ver openPool em motor.ts).
import * as ort from 'onnxruntime-web/wasm';
import { serve } from './worker-serve';

serve(ort, { executionProviders: ['wasm'] });
