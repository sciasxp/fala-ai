# Fase 8 — Kitten 2 mini int4

Plano para trocar o modelo do Kitten (o padrão do português) pela versão int4, menor no download.

## O que já se sabe (2026-11-24)

- **Mesmo repositório, mesma revisão.** `KittenML/kitten-tts-2-mini` na revisão `8e89ae2` (a do produto) tem
  `kitten_tts_2_mini_int4.onnx` com 47.468.831 bytes, ao lado do `kitten_tts_2_mini.onnx` de hoje (int8,
  82.711.386 bytes): **35 MB a menos (−43%)**. As vozes (`voices_pt.npz`) e o `vocab.json` são os mesmos.
- **Risco:** int4 costuma vir como `MatMulNBits`, operador que o `onnxruntime-web` (WASM) pode não ter ou rodar mais
  devagar. E a qualidade da voz pode cair com a quantização mais forte.

## Passos (um por vez, cada um verificado)

1. **Roda no motor?** Operadores do int4, sessão no `onnxruntime-web` (WASM, o do produto) e tempo de síntese
   (RTF) contra o int8, nos mesmos textos.
   *Medido (2026-11-24):* roda. O int4 não usa `MatMulNBits`: são os mesmos operadores do int8, com
   `DequantizeLinear` de int4 (opset 21) e `Cast` a mais. No `onnxruntime-web` 1.31 (WASM, 1 thread, Node), nos 12
   clipes de `bench/browser/r8.bench.ts`: int8 RTF 1,159 (carga 1,1 s), int4 RTF 1,195 (carga 0,6 s). Velocidade
   igual (+3%); o ganho é só o download.
2. **Banca de escuta, rodada 8.** int8 contra int4 pelo caminho do motor (`bench/browser/r8.bench.ts`), às cegas,
   Beatriz e Rafael, textos pt1 a pt6. Decide se a troca passa: o int4 não pode soar pior.
   *Notas (2026-11-24, `bench/out/r8/notas.json`):* **empate exato**. Nas 12 duplas (mesma voz, mesmo texto), o int4
   levou a mesma nota do int8: Beatriz 3 e Rafael 4 em todos os textos, nos dois modelos. A troca passa.
3. **Motor e catálogo:** `lib/neural/assets.ts` com o int4, o int8 já baixado fora do cache, tamanho do Kitten na
   interface e nos testes.
   *Feito (2026-11-24):* `assets.ts` aponta para o `kitten_tts_2_mini_int4.onnx`, e o Kitten aparece com 54 MB (eram
   90). O cache continua `kitten-mini-v1`, para o `voices_pt.npz` já baixado não ser baixado de novo; o arquivo do
   modelo tem outro nome, então quem já tinha o Kitten baixa o int4 (47 MB) na primeira fala depois de atualizar, e o
   motor apaga do cache o que o modelo não usa mais (`prune` em `entrypoints/engine/core.ts`), ou seja, os 83 MB do
   int8. O e2e serve o int4 e espera "54 MB".
4. **E2E** pelo caminho do motor, e versão nova.
   *E2E (2026-11-24):* 28 passaram e 1 pulado (o screenshot do README, como antes), com o int4 servido no lugar do
   int8. Inclui o teste novo de que o int8 de antes sai do cache quando o Kitten abre, e os Ajustes com "54 MB".
   *Versão (2026-11-24):* **v0.2.17** publicada (tag no commit `fac678f`, release no GitHub com o zip). O commit da
   versão só muda o `package.json` e o `package-lock.json`, então o e2e acima vale para ela.

**Fase concluída (2026-11-24).** O Kitten int4 substitui o int8: mesmo som na banca, mesma velocidade e download de 90
para 54 MB.
