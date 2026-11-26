# Fase 13 — Kitten e Kokoro no WebGPU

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
3. **Zigzag, a prioridade** (2026-11-26, Zigzag 0.9.5, WebKit 27.2, 8 núcleos). `node bench/browser/zigzag.mjs` abre no
   Zigzag uma página com o motor do produto. WebGPU na página e no worker, com adaptador de verdade. Frases cortadas nas
   vírgulas, como no Zigzag; "1º trecho" é a espera pelo primeiro áudio de cada frase pedida sozinha.

   | Modelo | Motor | RTF | 1º trecho (s) | 1ª frase a frio (s) |
   |---|---|---|---|---|
   | Kitten int4 | 3 workers WASM (hoje) | 0,669 | 3,0 a 7,0 | 6,84 |
   | Kitten int4 | **WebGPU** | **0,141** | **0,34 a 0,74** | **2,63** |
   | Kokoro q8 | 3 workers WASM (hoje) | 0,671 | 1,7 a 5,6 | 6,63 |
   | Kokoro dq8 (pesos int8) | 3 workers WASM | 0,696 | 1,8 a 5,6 | 6,77 |
   | Kokoro dq8 (pesos int8) | **WebGPU** | **0,153** | **0,25 a 0,67** | **1,65** |
   | Kokoro q8 | WebGPU | 1,202 | 2,9 a 4,2 | 11,12 |

   WebGPU contra WASM no mesmo modelo: correlação 0,997 (Kitten) e 0,996 (Kokoro dq8), nenhuma amostra inválida e
   durações idênticas. O `model_dq8.onnx` sai de `bench/kokoro_dq8.py`. Consequências:
   - a GPU foi liberada para o Kitten no Zigzag (saiu a checagem de Chromium); **falta validar no offscreen do Zigzag**,
     pela extensão;
   - o Kokoro dq8 pode **substituir** o q8: mesmo tempo no WASM, ~4× mais rápido na GPU e 83 MB contra 92. Falta a banca
     contra o q8 e hospedar o arquivo.
4. **Banca de escuta do Kokoro, rodada 12** (feita, 2026-11-26): q8 no WASM (hoje) contra o dq8 no WebGPU, geradas no
   Zigzag pelo código do motor (`node bench/browser/r12.mjs`), às cegas, em `bench/escuta-r12/index.html`: Dora e Alex
   (pt1, pt5, pt6), Michael e Heart (en4, en5) e a Dora em espanhol (es1, es3). O dq8 não podia soar pior.
   *Notas (`bench/out/r12/notas.json`):* **empate exato** nas 12 duplas (todas as amostras com 3), sem erro marcado. O
   dq8 passa.
5. **Kokoro dq8 no produto** (feito, 2026-11-26).
   - Publicado em `huggingface.co/sciasxp/Kokoro-82M-v1.0-ONNX-dq8` (público, Apache-2.0), revisão `038ad60`, com as
     cinco vozes do catálogo copiadas sem mudança; os arquivos baixados conferem (SHA-256) com os locais.
   - `catalog.ts` aponta para ele; o Kokoro aparece com 86 MB (eram 95). Quem já tinha o Kokoro baixa o modelo e as
     vozes de novo na primeira fala, e o motor apaga os antigos (`prune`).
   - `motor.ts`: o Kokoro também vai à GPU, com a mesma prova e o mesmo fallback.
   - **E2E:** 33 passaram, 1 pulado (screenshot); numa execução com a checagem a mais, o offscreen registrou
     `pool kokoro: webgpu`.
6. **No Zigzag, pela extensão** (2026-11-26, build 0.2.24.2): **funcionou**, no relato do usuário. Sem medida de tempo,
   de memória ou da atualização por cima.
7. **Corte nas vírgulas só sem GPU** (2026-11-26, pedido do usuário): com a GPU, a frase é sintetizada inteira, sem as
   emendas da fase 12. Quem decide é a sessão (`split`, no pool com mais de um worker), então a reserva em WASM sem
   threads continua cortando, inclusive depois de uma falha da GPU. Estimativa pelas medidas do passo 3: a espera pelo
   primeiro áudio de uma frase pedida sozinha passa a ser a da frase inteira, de 0,3 a 2,3 s no Zigzag.
8. **Versão** (2026-11-26): sai na **v0.2.25**.
9. **Pendências:**
   - validar no Chrome de uso diário;
   - GPU fraca: não há medida de velocidade; uma GPU integrada antiga pode ficar mais lenta que o WASM;
   - GPU que trava no meio de uma frase (sem erro) só é pega pelo vigia de 60 s da Narração e não volta ao WASM.
