# Avisos de terceiros

O Fala Aí é distribuído sob a GPL-3.0 (veja `LICENSE`). Componentes incluídos no pacote ou baixados em uso:

| Componente | Uso | Licença |
|---|---|---|
| eSpeak NG (via `espeak-phonemizer`, WebAssembly) | Fonemização para os motores neurais | GPL-3.0 |
| ONNX Runtime Web (`onnxruntime-web`) | Inferência dos modelos | MIT |
| `@huggingface/tokenizers` | Tokenização do motor Gepard | Apache-2.0 |
| Kokoro-82M (pesos int8 em `sciasxp/Kokoro-82M-v1.0-ONNX-dq8`) | Voz natural, baixada pelo usuário | Apache-2.0 |
| Kitten TTS 2 mini (`KittenML/kitten-tts-2-mini`) | Voz natural, baixada pelo usuário | Apache-2.0 |
| Gepard 1.0 (`sciasxp/gepard-1.0-onnx`) | Voz de desenvolvimento, só nos builds `development` e `gepard`; nunca baixada no build da loja | Outra (ver o cartão do modelo) |

Os modelos não vão no pacote: são baixados do Hugging Face, uma vez, depois que o usuário confirma nos Ajustes.
