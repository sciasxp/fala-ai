// Tipos do módulo Emscripten do espeak-ng que o espeak-phonemizer distribui sem declaração. Só o que espeak.ts usa.
declare module 'espeak-phonemizer/dist/wasm/espeak-ng.mjs' {
  export interface EspeakModule {
    FS: { mkdirTree(path: string): void; writeFile(path: string, data: Uint8Array): void };
    cwrap(name: string, ret: 'number' | 'string' | null, args: ('number' | 'string')[]): (...args: unknown[]) => unknown;
    _malloc(bytes: number): number;
    _free(ptr: number): void;
    lengthBytesUTF8(text: string): number;
    stringToUTF8(text: string, ptr: number, max: number): void;
    getValue(ptr: number, type: 'i32'): number;
    setValue(ptr: number, value: number, type: 'i32'): void;
  }
  export default function createEspeakModule(arg?: { locateFile?: (path: string) => string }): Promise<EspeakModule>;
}
