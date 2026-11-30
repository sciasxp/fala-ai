# Publicação: Chrome Web Store e Safari (2026-11-30)

Estado de partida: v0.2.30. Chrome está perto de pronto; Safari é um projeto à parte e o risco é técnico.

## Fase A: preparação comum (1–2 dias)

- [x] `LICENSE` (GPL-3.0, cópia do texto oficial) e `"license": "GPL-3.0-only"` no `package.json`.
- [x] `THIRD_PARTY_NOTICES.md`.
- [x] Rascunho da política de privacidade em `docs/privacidade.md` (pt-BR e en).
- [ ] Publicar a política numa URL estável (GitHub Pages ou o próprio `docs/` no repositório público).
- [ ] Conferir as licenças dos modelos nos cartões do Hugging Face: Kokoro, Kitten 2 mini e Gepard. Decidir se o Gepard entra no build da loja.
- [ ] Decidir a versão da primeira submissão (0.3.0 ou 1.0.0).
- [ ] Assets: screenshots 1280×800 (3–5, `npm run screenshot`), promo pequena 440×280, ícone 128 (já existe), descrição curta e longa em pt-BR, en e es.
- [ ] Nome "Fala Aí": checar conflito de marca nas duas lojas.

## Fase B: Chrome Web Store (~1 semana, com revisão)

1. Conta no Developer Dashboard: taxa única de US$ 5, 2FA, declaração de trader (UE).
2. Pacote: `npm run zip` (nunca `--mode gepard` ou `e2e`). Rodar `npm run test:e2e` no terminal do usuário antes.
3. Finalidade única: "Ler em voz alta o texto da página com realce da frase".
4. Justificar cada permissão: `activeTab`, `scripting`, `tts`, `storage`, `contextMenus`, `offscreen` (áudio e workers do motor neural).
5. Práticas de dados: não coleta nem vende dados.
6. Pontos que podem atrasar a revisão, a explicar na ficha:
   - `web_accessible_resources` com `<all_urls>` (o motor roda num iframe da extensão dentro da página);
   - CSP com `wasm-unsafe-eval` (ORT e espeak compilam WebAssembly);
   - download de ~80 MB de pesos do Hugging Face (dados, não código remoto; o `noEspeakCdn` já remove CDN).
7. Primeira publicação como não listada ou com testadores; abrir ao público depois.

## Fase C: Safari (~2–3 semanas, mais a revisão da Apple)

1. **Spike de compatibilidade (1–2 dias; decide o resto).** `wxt build -b safari`, depois `xcrun safari-web-extension-converter`, abrir no Xcode e testar no Safari 26. A confirmar:
   - se `chrome.tts` existe (suspeita: não; então a Voz do sistema precisa de caminho com `speechSynthesis`, ou o motor natural vira o padrão);
   - `chrome.offscreen` ausente cai no iframe (o `hasOffscreen()` já detecta; é o caminho do Zigzag);
   - WebGPU, COOP/COEP no manifest, menu de contexto e atalhos.
2. App contêiner no Xcode com tela útil que ensina a ativar a extensão nos Ajustes do Safari (guideline 4.2).
3. Apple Developer Program (US$ 99/ano), App Sandbox, assinatura, TestFlight, Mac App Store, questionário de privacidade ("dados não coletados").
4. iOS fica fora da v1 (memória e áudio em segundo plano pedem outro spike).

## Decisões em aberto

1. Conta pessoa física ou organização (nome do editor, declaração de trader).
2. Repositório `sciasxp/fala-ai` público?
3. Safari entra só com voz natural se não houver `chrome.tts`?
4. Gepard no build da loja?
