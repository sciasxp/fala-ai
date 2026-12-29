# Ficha das lojas (rascunho de 2026-11-30)

Sem depoimentos, números de usuários ou avaliações: não existem (PRODUCT.md). Não citar o Speechify nem outra marca.

## Chrome Web Store

### Nome
Fala Aí

### Resumo (limite 132 caracteres)

| Idioma | Texto |
|---|---|
| pt-BR | Ouça qualquer página: lê em voz alta e destaca a frase e a palavra. Grátis, sem conta, com vozes naturais opcionais. |
| en | Listen to any page: reads aloud and highlights the current sentence and word. Free, no account, optional natural voices. |
| es | Escucha cualquier página: lee en voz alta y resalta la frase y la palabra. Gratis, sin cuenta, con voces naturales opcionales. |

### Descrição detalhada

**pt-BR**

```text
Ouça qualquer página em vez de lê-la. O Fala Aí lê o texto em voz alta e destaca a frase e a palavra atuais, para você acompanhar com os olhos ou descansar a vista.

COMO USAR
• Clique no ícone ou use Alt+Shift+R (⌥⇧R no Mac) para ler a página.
• Selecione um trecho, clique com o botão direito e escolha "Ler seleção".
• Clique com o botão direito num ponto da página e escolha "Ler a partir daqui".
• Com o player aberto, Alt+clique num trecho para pular até ele.

O QUE TEM
• Player em cápsula no canto da página, claro ou escuro conforme o site: play/pausa, frase anterior e próxima, tempo restante.
• Destaque da frase e da palavra que está sendo lida, com rolagem automática opcional.
• Velocidade, volume e pausa extra entre frases e parágrafos.
• Extrai o texto principal e ignora menus, tabelas, figuras e notas de rodapé.
• Feito primeiro para o português do Brasil, com interface e leitura também em espanhol e inglês. O idioma do texto é detectado quando a página está marcada errado.
• Gratuito, sem conta e sem anúncios.

VOZES
Use as vozes do seu sistema ou, se quiser, baixe uma voz natural nos Ajustes. O download acontece uma única vez, depois de você confirmar, e a voz roda no seu próprio navegador.

PRIVACIDADE
O texto das páginas é lido e falado no seu navegador e não é enviado a servidor algum, a menos que você ative uma voz online com a sua própria chave do OpenRouter (opcional). Não há coleta de dados, análise de uso nem anúncios. A extensão só acessa a aba em que você a aciona.

Código aberto (GPL-3.0): https://github.com/sciasxp/fala-ai
```

**en**

```text
Listen to any page instead of reading it. Fala Aí reads the text aloud and highlights the current sentence and word, so you can follow along or rest your eyes.

HOW TO USE
• Click the icon or press Alt+Shift+R (⌥⇧R on Mac) to read the page.
• Select some text, right-click and choose "Read selection".
• Right-click a spot on the page and choose "Read from here".
• With the player open, Alt+click a passage to jump to it.

FEATURES
• A capsule player in the corner of the page, light or dark to match the site: play/pause, previous and next sentence, time left.
• The sentence and the word being read are highlighted, with optional auto-scroll.
• Speed, volume and extra pauses between sentences and paragraphs.
• Extracts the main text and skips menus, tables, figures and footnotes.
• Built first for Brazilian Portuguese, with interface and reading in Spanish and English too. The text's language is detected when a page is mislabeled.
• Free, no account, no ads.

VOICES
Use your system's voices or, if you like, download a natural voice in Settings. The download happens once, after you confirm, and the voice runs inside your own browser.

PRIVACY
Page text is read and spoken in your browser and is not sent to any server, unless you turn on an online voice with your own OpenRouter key (optional). No data collection, no analytics, no ads. The extension only accesses the tab where you trigger it.

Open source (GPL-3.0): https://github.com/sciasxp/fala-ai
```

**es**

```text
Escucha cualquier página en lugar de leerla. Fala Aí lee el texto en voz alta y resalta la frase y la palabra actuales, para que sigas con la vista o descanses los ojos.

CÓMO USARLO
• Haz clic en el icono o usa Alt+Shift+R (⌥⇧R en Mac) para leer la página.
• Selecciona un fragmento, haz clic derecho y elige "Leer selección".
• Haz clic derecho en un punto de la página y elige "Leer desde aquí".
• Con el reproductor abierto, Alt+clic en un fragmento para saltar a él.

QUÉ INCLUYE
• Reproductor en cápsula en la esquina de la página, claro u oscuro según el sitio: reproducir/pausar, frase anterior y siguiente, tiempo restante.
• Resalta la frase y la palabra que se está leyendo, con desplazamiento automático opcional.
• Velocidad, volumen y pausa extra entre frases y párrafos.
• Extrae el texto principal y omite menús, tablas, figuras y notas al pie.
• Pensado primero para el portugués de Brasil, con interfaz y lectura también en español e inglés. Detecta el idioma del texto cuando la página está mal etiquetada.
• Gratis, sin cuenta y sin anuncios.

VOCES
Usa las voces de tu sistema o, si quieres, descarga una voz natural en Ajustes. La descarga ocurre una sola vez, tras tu confirmación, y la voz funciona dentro de tu propio navegador.

PRIVACIDAD
El texto de las páginas se lee y se reproduce en tu navegador y no se envía a ningún servidor, salvo que actives una voz en línea con tu propia clave de OpenRouter (opcional). Sin recopilación de datos, sin analítica, sin anuncios. La extensión solo accede a la pestaña donde la activas.

Código abierto (GPL-3.0): https://github.com/sciasxp/fala-ai
```

### Aba "Práticas de privacidade" (em inglês, é o que o revisor lê)

**Single purpose**
```text
Read the text of the current web page aloud, highlighting the sentence and word being spoken.
```

**activeTab**
```text
Gives temporary access to the tab where the user clicks the toolbar icon, uses the keyboard shortcut or picks a context-menu item. It is how the extension reads that page's text without asking for permanent access to any site.
```

**scripting**
```text
Injects the reader (text extraction, highlight and player UI) into the active tab, only after the user triggers the extension on it.
```

**tts**
```text
Speaks the extracted text with the voices installed on the user's system, and reports word and sentence events so the page can highlight what is being read.
```

**storage**
```text
Saves the user's settings (voice, speed, volume, pauses, player side), which natural voice has been downloaded and, only if the user adds one on the options page, their OpenRouter key and model for online voices, and the spending history of online voices (date, page title and site, model, characters, amount), shown on the options page. Nothing is synced; the key is only sent to OpenRouter when an online voice speaks or to confirm what a sentence cost.
```

**contextMenus**
```text
Adds the "Read this page", "Read selection" and "Read from here" items to the right-click menu.
```

**offscreen**
```text
The optional natural voices run a text-to-speech model that needs audio playback and web workers. Chrome service workers have neither, so the extension creates an offscreen document (reasons AUDIO_PLAYBACK and WORKERS) to synthesize and play audio.
```

**Host permissions**
```text
None requested. All page access comes from activeTab.
```

**Remote code**
```text
No. All JavaScript and WebAssembly (ONNX Runtime and eSpeak NG) ship inside the package; nothing is loaded from a CDN or evaluated from remote sources. The only network request is the optional, user-confirmed download of text-to-speech model weights (data files, not code) from huggingface.co, which are then cached by the browser.
```

**Notas para o revisor (campo de instruções de teste)**
```text
1. Open any article page (for example a Wikipedia article).
2. Click the extension icon (or press Alt+Shift+R). The player appears in a page corner and starts reading with the system voice; the current sentence and word are highlighted.
3. Select some text, right-click, choose "Read selection".
4. Natural voices are optional: Settings (gear in the player) > "Download the natural voice". It downloads once from huggingface.co and then runs locally. The extension works without it.
Notes: web_accessible_resources lists the engine page because the natural-voice engine runs in an extension iframe inside the page being read (needed so audio can play without a user gesture on that page). The CSP uses 'wasm-unsafe-eval' only because ONNX Runtime and eSpeak NG are WebAssembly. No data is collected.
```

**Uso de dados (formulário)**: não coleta nenhuma categoria. Marcar as três certificações (sem venda a terceiros, sem uso fora da finalidade, sem uso para crédito). URL da política: publicar `docs/privacidade.md`.

## Safari / App Store Connect

| Campo | Limite | Texto |
|---|---|---|
| Nome do app | 30 | Fala Aí |
| Subtítulo (pt-BR) | 30 | Leitura em voz alta |
| Subtítulo (en) | 30 | Read any page aloud |
| Subtítulo (es) | 30 | Lectura en voz alta |
| Palavras-chave (pt-BR) | 100 | leitor,voz,ouvir,texto,página,acessibilidade,narração,tts,audiolivro,estudo |
| Palavras-chave (en) | 100 | reader,voice,listen,text to speech,tts,page,accessibility,narration,study |
| Palavras-chave (es) | 100 | lector,voz,escuchar,texto,página,accesibilidad,narración,tts,audiolibro,estudio |
| Texto promocional (pt-BR) | 170 | Ouça qualquer página no Safari. O Fala Aí lê em voz alta e destaca a frase e a palavra atuais. Grátis, sem conta e sem anúncios. |
| Texto promocional (en) | 170 | Listen to any page in Safari. Fala Aí reads aloud and highlights the current sentence and word. Free, no account, no ads. |
| Texto promocional (es) | 170 | Escucha cualquier página en Safari. Fala Aí lee en voz alta y resalta la frase y la palabra actuales. Gratis, sin cuenta y sin anuncios. |
| URL da política | | https://sciasxp.github.io/fala-ai/privacidade |
| URL de suporte | | https://sciasxp.github.io/fala-ai/suporte |
| URL de marketing (opcional) | | https://github.com/sciasxp/fala-ai |

### Descrição (limite 4000)

Os atalhos ⌥⇧R e ⌥⇧P funcionam no Safari 27.3; podem entrar na descrição.

**pt-BR**

```text
Ouça qualquer página em vez de lê-la. O Fala Aí lê o texto em voz alta e destaca a frase e a palavra atuais, para você acompanhar com os olhos ou descansar a vista.

COMO USAR
• Abra o app e ative a extensão em Ajustes do Safari › Extensões.
• Clique no ícone na barra do Safari para ler a página.
• Selecione um trecho, clique com o botão direito e escolha "Ler seleção".
• Clique com o botão direito num ponto da página e escolha "Ler a partir daqui".
• Com o player aberto, ⌥-clique num trecho para pular até ele.

O QUE TEM
• Player em cápsula no canto da página, claro ou escuro conforme o site: play/pausa, frase anterior e próxima, tempo restante.
• Destaque da frase e da palavra que está sendo lida, com rolagem automática opcional.
• Velocidade, volume e pausa extra entre frases e parágrafos.
• Extrai o texto principal e ignora menus, tabelas, figuras e notas de rodapé.
• Feito primeiro para o português do Brasil, com interface e leitura também em espanhol e inglês. O idioma do texto é detectado quando a página está marcada errado.
• Gratuito, sem conta e sem anúncios.

VOZES
Use as vozes do Mac, inclusive as Premium e Aprimoradas que você já baixou, ou, se quiser, baixe uma voz natural nos Ajustes. O download acontece uma única vez, depois de você confirmar, e a voz roda no seu próprio Mac.

PRIVACIDADE
O texto das páginas é lido e falado no seu navegador e não é enviado a servidor algum, a menos que você ative uma voz online com a sua própria chave do OpenRouter (opcional). Não há coleta de dados, análise de uso nem anúncios. A extensão só acessa a aba em que você a aciona.

Código aberto (GPL-3.0): https://github.com/sciasxp/fala-ai
```

**en**

```text
Listen to any page instead of reading it. Fala Aí reads the text aloud and highlights the current sentence and word, so you can follow along or rest your eyes.

HOW TO USE
• Open the app and turn the extension on in Safari Settings › Extensions.
• Click the icon in the Safari toolbar to read the page.
• Select some text, right-click and choose "Read selection".
• Right-click a spot on the page and choose "Read from here".
• With the player open, ⌥-click a passage to jump to it.

FEATURES
• A capsule player in the corner of the page, light or dark to match the site: play/pause, previous and next sentence, time left.
• The sentence and the word being read are highlighted, with optional auto-scroll.
• Speed, volume and extra pauses between sentences and paragraphs.
• Extracts the main text and skips menus, tables, figures and footnotes.
• Built first for Brazilian Portuguese, with interface and reading in Spanish and English too. The text's language is detected when a page is mislabeled.
• Free, no account, no ads.

VOICES
Use your Mac's voices, including the Premium and Enhanced ones you have downloaded, or, if you like, download a natural voice in Settings. The download happens once, after you confirm, and the voice runs on your own Mac.

PRIVACY
Page text is read and spoken in your browser and is not sent to any server, unless you turn on an online voice with your own OpenRouter key (optional). No data collection, no analytics, no ads. The extension only accesses the tab where you trigger it.

Open source (GPL-3.0): https://github.com/sciasxp/fala-ai
```

**es**

```text
Escucha cualquier página en lugar de leerla. Fala Aí lee el texto en voz alta y resalta la frase y la palabra actuales, para que sigas con la vista o descanses los ojos.

CÓMO USARLO
• Abre la app y activa la extensión en Ajustes de Safari › Extensiones.
• Haz clic en el icono de la barra de Safari para leer la página.
• Selecciona un fragmento, haz clic derecho y elige "Leer selección".
• Haz clic derecho en un punto de la página y elige "Leer desde aquí".
• Con el reproductor abierto, ⌥-clic en un fragmento para saltar a él.

QUÉ INCLUYE
• Reproductor en cápsula en la esquina de la página, claro u oscuro según el sitio: reproducir/pausar, frase anterior y siguiente, tiempo restante.
• Resalta la frase y la palabra que se está leyendo, con desplazamiento automático opcional.
• Velocidad, volumen y pausa extra entre frases y párrafos.
• Extrae el texto principal y omite menús, tablas, figuras y notas al pie.
• Pensado primero para el portugués de Brasil, con interfaz y lectura también en español e inglés. Detecta el idioma del texto cuando la página está mal etiquetada.
• Gratis, sin cuenta y sin anuncios.

VOCES
Usa las voces del Mac, incluidas las Premium y Mejoradas que ya descargaste, o, si quieres, descarga una voz natural en Ajustes. La descarga ocurre una sola vez, tras tu confirmación, y la voz funciona en tu propio Mac.

PRIVACIDAD
El texto de las páginas se lee y se reproduce en tu navegador y no se envía a ningún servidor, salvo que actives una voz en línea con tu propia clave de OpenRouter (opcional). Sin recopilación de datos, sin analítica, sin anuncios. La extensión solo accede a la pestaña donde la activas.

Código abierto (GPL-3.0): https://github.com/sciasxp/fala-ai
```

### Notas para a revisão da Apple

```text
Fala Aí is a Safari extension with a small container app. No account or login is needed.

HOW TO TEST
1. Open the app and follow the screen that explains how to turn the extension on in Safari > Settings > Extensions.
2. Open an article (for example a Wikipedia page) and click the toolbar icon. Allow access to the page if Safari asks.
3. The player appears in a corner of the page and reads with the Mac's voices, highlighting the sentence and word. If there is no sound, press play: Safari only allows audio after a click on the page.

VOICES
- Mac voices (default): the extension sends each sentence to its own app extension by native messaging, which synthesizes it with AVSpeechSynthesizer. Nothing leaves the Mac.
- Natural voices (optional): in the player's Settings (gear), after the user confirms, model weights are downloaded once from huggingface.co. They are data files, not code, and run locally. All JavaScript and WebAssembly ship inside the app.
- Online voices (optional, off by default): only with the user's own OpenRouter API key, entered on the extension's options page. That page names who receives the text (OpenRouter and the model maker) and the user agrees by pressing "Agree and save key". The app sells nothing and has no in-app purchases.

Source code: https://github.com/sciasxp/fala-ai
```

As vozes online pedem uma chave: se o revisor quiser testá-las, mandar uma com limite de gasto só no App Store Connect, nunca aqui.

### Privacidade (App Store Connect)

Nada chega ao desenvolvedor, mas uma voz online manda o texto a terceiros. Recomendado, por cautela: declarar **Outro conteúdo do usuário**, para **funcionalidade do app**, sem rastreamento. "Dados não coletados" só se a leitura das definições da Apple confirmar que o envio com a chave da própria pessoa não conta como coleta.

### Capturas

De 1 a 10, no Safari, em 1280×800, 1440×900, 2560×1600 ou 2880×1800. As do Safari (1440×900, sem alfa) estão em `docs/loja/safari/`; as de `docs/loja/` são do Chromium.

## Pendências desta ficha

- Screenshots e promo 440×280 (rodar `npm run screenshot` no terminal do usuário; o player já aparece em `docs/screenshot.png`).
- Conferir se "ignora tabelas, figuras e notas" vale em todos os sites antes de prometer na ficha (o PRODUCT.md diz que sim; testar em 3 sites reais).
