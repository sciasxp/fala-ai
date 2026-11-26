# Fase 13 — Kitten no WebGPU

A fase 9 descartou o WebGPU porque o Kitten int4 não abria a sessão. O motivo é um `Cast` para DOUBLE antes do `CumSum`
das durações, tipo que o WebGPU do ONNX Runtime não tem. Esta fase leva o Kitten à GPU, com o WASM de reserva.

## O que se mediu antes (2026-11-26, M4 Pro)

- **No WASM não há ganho fácil:** o vocoder é ~90% do tempo e as convoluções, 80 a 84% do total. Variantes quantizadas
  do Kokoro (q8, fp32, fp16, q8f16, uint8f16, int8 só nos pesos) ficaram entre RTF 1,12 e 1,15 com 1 thread.
- **No WebGPU:** Kitten RTF ~0,10 com o `Cast` trocado. O Kokoro também (~0,10) com um modelo int8 só nos pesos
  (`DequantizeLinear` por canal a partir do fp32, 83 MB, a 3,5 dB do fp32; o q8 de hoje fica a 5,9 dB). O fp16
  publicado do Kokoro dá NaN. O q8 de hoje não foi testado no WebGPU.

## Passos

1. **Motor** (feito, 2026-11-26, branch `perf/kitten-webgpu`).
   - `lib/neural/onnx-cast.ts` troca, no navegador, o `to` DOUBLE do `Cast` e os tipos DOUBLE do `value_info` por
     FLOAT. O download não muda (int4, 47 MB) e o arquivo no cache também não.
   - `entrypoints/engine/webgpu-worker.ts` (o `worker.ts` e ele usam `worker-serve.ts`).
   - `motor.ts`: o Kitten vai à GPU no Chromium com adaptador que não é de software. Antes de usar, sintetiza um trecho
     de prova (até 20 s, contando a abertura). Se não abrir, ou se um trecho falhar, `withFallback`
     (`worker-pool.ts`) passa ao pool WASM de antes e refaz o trecho.
   - **E2E:** 33 passaram, 1 pulado (screenshot); o offscreen registrou `pool kitten: webgpu`. Uma versão incompleta da
     troca (sem o `value_info`) foi recusada pela GPU, caiu no WASM e a leitura funcionou.
   - **Pelo código do motor** (`node bench/browser/r11.mjs`, Chromium do Playwright): WASM com 4 threads RTF 0,411,
     WebGPU RTF 0,105 (3,9× mais rápido) em 137 s de áudio; tempos das palavras e duração dos clipes idênticos.
2. **Banca de escuta, rodada 11** (feita, 2026-11-26): WASM contra WebGPU, Beatriz e Rafael, pt1 a pt6, às cegas, em
   `bench/escuta-r11/index.html`. A GPU não podia soar pior.
   *Notas (`bench/out/r11/notas.json`):* **empate exato** nas 12 duplas: Beatriz 3 e Rafael 4 em todos os textos, nos
   dois motores. A GPU passa.
3. **Pendências antes de virar versão:**
   - validar no Chrome de uso diário (tempo até a primeira fala, pausa e retomada, memória);
   - GPU fraca: não há medida de velocidade; uma GPU integrada antiga pode ficar mais lenta que o WASM;
   - GPU que trava no meio de uma frase (sem erro) só é pega pelo vigia de 60 s da Narração e não volta ao WASM;
   - Zigzag (WebKit): fora da GPU até ser medido; é onde o ganho importaria mais (3 workers de 1 thread);
   - Kokoro na GPU: precisa hospedar o modelo int8 só nos pesos.
