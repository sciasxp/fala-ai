# Publicação: Chrome Web Store e Safari (2026-11-30)

Estado de partida: v0.2.30. Chrome está perto de pronto; Safari é um projeto à parte e o risco é técnico.

## Fase A: preparação comum (1–2 dias)

- [x] `LICENSE` (GPL-3.0, cópia do texto oficial) e `"license": "GPL-3.0-only"` no `package.json`.
- [x] `THIRD_PARTY_NOTICES.md`.
- [x] Rascunho da política de privacidade em `docs/privacidade.md` (pt-BR e en).
- [x] Política no GitHub Pages do repositório público (main, pasta `docs/`): https://sciasxp.github.io/fala-ai/privacidade
- [x] Licenças dos modelos (API do Hugging Face, 2026-11-30): Kokoro e Kitten 2 mini são Apache-2.0. O Gepard (licença "other") não entra: a voz dele só existe nos builds `development` e `gepard`.
- [x] Versão da primeira submissão: 0.3.0.
- [x] Assets: `npm run loja` gera em `docs/loja/` três screenshots 1280×800 e a promo 440×280; ícone 128 já existe; descrições em `docs/ficha-loja.md`.
- [x] Contato da política: issues do repositório.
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
   **Achados (2026-11-30, Safari 27.2, Xcode 27.2):**
   - O WXT gera MV2 para Safari por padrão: usar `wxt build -b safari --mv3`.
   - O conversor avisa que `tts`, `offscreen`, `cross_origin_embedder_policy` e `cross_origin_opener_policy` não são suportados. A Voz do sistema não funciona como está; o motor natural vai pelo iframe (como no Zigzag) e sem COOP/COEP (WASM com 1 thread).
   - Com o nome "Fala Aí" o conversor gera o bundle id do app como `com.sciasxp.Fala-Ai-` (o acento vira hífen) e o build falha ("Embedded binary's bundle identifier is not prefixed..."). O esquema também fica com o nome em NFD. No projeto definitivo, usar nomes de target sem acento e só o nome de exibição com acento.
   - Comando usado: `xcrun safari-web-extension-converter .output/safari-mv3 --project-location .output/safari-xcode --app-name "Fala Aí" --bundle-identifier com.sciasxp.falaai --macos-only --swift --no-open --no-prompt --force`; build com assinatura ad hoc (`CODE_SIGN_IDENTITY=-`).
   - Teste real (Safari 27.2): o motor natural sintetiza no iframe (~3–4 s por frase sem cache de sessão), mas o `AudioContext` do iframe só toca depois de um clique real na página. Com o clique no play, a leitura e os eventos de palavra funcionaram.
   - Corrigido no branch: o background responde `voices` com `[]` sem `chrome.tts` (antes a mensagem ficava sem resposta); o leitor sai de "sem vozes" quando a primeira voz natural termina de baixar; e, com áudio bloqueado e sem voz do sistema, a leitura pausa com o aviso "toque no play" em vez de pular frases.
   - **Decidido (2026-11-30):** o Safari v1 sai só com a voz natural; a Voz do sistema fica para depois (`speechSynthesis` ou app nativo).
   - Ainda falta saber se o atalho ⌥⇧P funciona no Safari (no teste o espaço não chegou ao player).
   - Pacote de 51 MB: o build leva os dois `.wasm` do ORT (threaded 15 MB e asyncify 29 MB). Ver se o asyncify é usado.
2. App contêiner no Xcode com tela útil que ensina a ativar a extensão nos Ajustes do Safari (guideline 4.2).
   **Feito (2026-11-30):** projeto em `safari/FalaAi/`.
   - Targets `FalaAi` e `FalaAi Extension` (sem acento); nome de exibição "Fala Aí"; bundle ids `com.sciasxp.falaai` e `com.sciasxp.falaai.Extension`; versão do `package.json` (o `npm run safari:app` a passa ao Xcode; `npm run safari:archive` também, com o número de commits como número do build); macOS 14 no mínimo (não testado abaixo do 27.2); categoria Produtividade.
   - A extensão é referenciada de `.output/safari-mv3`, sem cópia no git: rode `npm run build:safari` antes de abrir o projeto. Um arquivo novo na raiz do build precisa entrar no `project.xcproj`.
   - Tela do app em pt-BR, es e en (pelo idioma do sistema): estado da extensão, três passos e o botão que abre os Ajustes do Safari. Ícones gerados por `npm run icons` a partir de `assets/icon.svg`.
   - Sandbox com rede de saída: sem ela o WKWebView do app fica em branco, mesmo carregando arquivos locais.
   - Build local sem conta: `npm run safari:app`.
   - Team ID, copyright e a declaração de criptografia (só HTTPS) já estão no projeto. O Archive em Release compila para arm64 e x86_64.
   **Revisão (2026-12-22, v0.3.6, WebKit do Safari 27.3 num app de teste com `WKWebExtension`):**
   - Corrigido: `options.html` não ia no app (sem a página de opções, sem vozes online); com a chave do OpenRouter e nenhuma voz baixada, a leitura travava em "Preparando a voz…"; os itens do menu de contexto não eram criados quando o `onInstalled` não disparava; as dicas mandavam instalar vozes do macOS.
   - Conferido: download, síntese na GPU, destaque de frase e palavra, aviso de áudio bloqueado, comando do ⌥⇧P, página de opções e a chave online só com o token.
   - Corrigido: a voz natural não tocava. No Safari 27.3 nenhum clique da página libera o `AudioContext` do iframe, nem com `postMessage` síncrono. O iframe agora só sintetiza e a página toca (`lib/page-playback.ts`); um clique ou tecla na página libera o som. Conferido com cliques reais e áudio bloqueado por padrão.
   - Sem nenhuma voz, o cartão oferece o download da natural, e a leitura começa sozinha no fim.
   - **Vozes do Mac (decidido em 2026-12-22):** o `speechSynthesis` do Safari só libera as versões super-compactas (em pt-BR, uma Luciana), sem as Premium e Aprimoradas. Por isso o app sintetiza com o `AVSpeechSynthesizer` (`SystemSpeech.swift`), chamado pelo background com `sendNativeMessage` (permissão `nativeMessaging`, só no Safari), e a página toca. Uma frase sai em 0,2 a 0,7 s, com os tempos de cada palavra. As da Siri não são liberadas pela Apple.
   **No Safari de verdade (27.3, 2026-12-23):**
   - Corrigido: o background dormia e não acordava mais; depois de uns 40 s, nem o ícone, nem os atalhos respondiam numa página nova. Como service worker, o defeito se repetiu; como página de eventos (`background.scripts`, só no build do Safari), o mesmo teste passou.
   - Corrigido: "≈ 3 h 24 min" saía cortado na pílula.
   - Conferido: Luciana (Aprimorada) e Beatriz com destaque de palavra, ⌥⇧R, ⌥⇧P, espaço, submenu "Ler seleção" e "Ler a partir daqui", página de opções, 0,75×, 1,5× e 2×, e a voz natural ainda baixada depois de reabrir o Safari.
   - Limites: a voz natural leva uns 10 s para começar em cada página, porque o modelo é carregado de novo no iframe.
   - Não testado: voz online (sem chave salva no Safari), macOS 14 e Mac Intel.
3. **Decidido (2026-12-23):** por enquanto, fora da App Store, com Developer ID e notarização; a voz natural continua no app.
   - [x] `npm run safari:dmg`: Archive, exportação com Developer ID, DMG (com `LICENSE` e `THIRD_PARTY_NOTICES.md`), notarização e tíquete. O DMG sai em `safari/build/`.
   - [ ] Certificado Developer ID Application, que só o titular da conta cria: Xcode › Settings › Accounts › Manage Certificates › + › Developer ID Application.
   - [ ] Primeira notarização e instalação do DMG baixado, de preferência em outro Mac.
   - [ ] Versão nova no GitHub com o DMG e a instalação no `README.md`.

   Se um dia for para a App Store (2026-12-22):
   - [ ] **Licença:** decidir a GPL-3.0 do eSpeak NG na App Store (os termos da loja são tidos como incompatíveis com a GPL; o VLC saiu em 2011). Pesquisa de 2026-12-23:
     - Exceção na licença do eSpeak: descartada. O mantenedor diz que não dá para mudar a licença nem abrir exceção, porque o autor original não é localizado ([espeak-ng#908](https://github.com/espeak-ng/espeak-ng/issues/908)).
     - `lib/neural/kitten.ts` porta trechos do `phonemizer` do Python, que também é GPL-3.0: trocar só o eSpeak não basta.
     - Outro fonemizador: o [polyg2p](https://github.com/maxmelichov/polyg2p) (Apache-2.0, pt, es e en, símbolos do eSpeak) é o candidato, mas tem dois meses, um autor só, é em Rust (falta levar ao WASM) e pede nova banca de escuta.
     - Fora da loja: a Apple documenta extensão do Safari com Developer ID e notarização. Mantém tudo como está.
     - Na loja sem as naturais: só vozes do Mac e online, sem eSpeak nem `phonemizer` no pacote. O resto do código é de um autor só, que pode licenciá-lo para a loja.
     - **Recomendado:** a última na App Store e, se quiser as naturais no Safari já, o Developer ID em paralelo. Não é parecer jurídico.
   - [ ] Pessoa física ou organização; declaração de trader (União Europeia).
   - [ ] Uma voz online no Safari; macOS 14 e um Mac Intel, ou subir os mínimos.
   - [x] Capturas no Safari (`docs/loja/safari/`). Textos, notas da revisão e URLs: `ficha-loja.md`.
   - [x] Bundle ids `com.sciasxp.falaai` e `com.sciasxp.falaai.Extension` registrados.
   - [ ] Conta: contratos, app no App Store Connect (o nome "Fala Aí" está livre?), preço, países, classificação etária, privacidade.
   - [ ] `npm run safari:archive`, `open safari/build/FalaAi.xcarchive`, validar e enviar; TestFlight em outro Mac; revisão com liberação manual.
4. iOS fica fora da v1 (memória e áudio em segundo plano pedem outro spike).

## Decisões em aberto

1. Conta pessoa física ou organização (nome do editor, declaração de trader).
2. ~~Repositório público~~: decidido que sim (2026-11-30), por causa da GPL do eSpeak NG que vai no pacote.
3. ~~Safari só com voz natural~~: decidido que sim em novembro; revisto em 2026-12-22, com as vozes do Mac pelo app.
4. Gepard no build da loja?
