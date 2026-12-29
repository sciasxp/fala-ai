# Política de privacidade — Fala Aí

Última atualização: 2026-12-22

## Português

O Fala Aí lê em voz alta o texto da página que você está vendo. **Ele não coleta, não armazena em servidores e não vende nenhum dado pessoal.**

- **Texto das páginas:** é lido e falado no seu próprio navegador. Não é enviado a nenhum servidor nosso, nem de terceiros a menos que você escolha uma voz online (abaixo).
- **Acesso às páginas:** só acontece na aba em que você clica no ícone, usa o atalho ou o menu de contexto (permissão `activeTab`).
- **Ajustes:** voz, velocidade e preferências ficam no armazenamento local do navegador (`storage`) e nunca saem do seu dispositivo.
- **Vozes naturais:** se você ativar uma voz natural nos Ajustes, o modelo (dezenas de megabytes) é baixado uma única vez do Hugging Face (`huggingface.co`) e guardado no cache do navegador. Nessa requisição o Hugging Face recebe seu endereço IP, como em qualquer download. Nenhum texto seu é enviado. Depois do download, tudo roda offline.
- **Voz do sistema:** usa as vozes do seu sistema operacional por meio do navegador. No Safari, o app do Fala Aí fala com as vozes do Mac: o texto passa da extensão para o app, no mesmo computador, e não é guardado.
- **Vozes online (opcional):** só existem se você salvar uma chave do OpenRouter na página de opções da extensão. Com uma voz online escolhida, cada frase lida é enviada, com a sua chave, ao OpenRouter (`openrouter.ai`) e ao fabricante do modelo (Microsoft, Google, Fish Audio ou HeyGen), que devolvem o áudio; o uso é cobrado na sua conta do OpenRouter e segue as políticas deles. A chave fica no armazenamento local do navegador, nunca entra nas páginas que você visita e pode ser removida na mesma página de opções. Para mostrar quanto as vozes online custaram, a extensão guarda no armazenamento local um histórico de gastos (data, título e site da página lida, modelo, caracteres e valor) e pergunta ao OpenRouter o valor cobrado por cada frase, pelo identificador que ele mesmo devolveu, sem enviar texto. O histórico não sai do navegador e pode ser apagado na página de opções.
- **Sem análise de uso, sem anúncios, sem cookies de rastreamento.**

Para apagar tudo, remova a extensão ou limpe os dados dela nos Ajustes do navegador.

Contato: https://github.com/sciasxp/fala-ai/issues

## English

Fala Aí reads the text of the page you are viewing aloud. **It does not collect, store on servers or sell any personal data.**

- **Page text** is read and spoken inside your browser. It is never sent to us, nor to third parties unless you pick an online voice (below).
- **Page access** only happens on the tab where you click the icon, use the shortcut or the context menu (`activeTab` permission).
- **Settings** (voice, speed, preferences) stay in the browser's local storage on your device.
- **Natural voices:** if you enable one in Settings, the model (tens of megabytes) is downloaded once from Hugging Face (`huggingface.co`) and kept in the browser cache. Hugging Face sees your IP address in that request, as with any download. None of your text is sent. After the download everything runs offline.
- **System voice** uses your operating system's voices through the browser. In Safari, the Fala Aí app speaks with the Mac's voices: the text goes from the extension to the app, on the same computer, and is not kept.
- **Online voices (optional)** only exist if you save an OpenRouter key on the extension's options page. With an online voice picked, each sentence being read is sent, with your key, to OpenRouter (`openrouter.ai`) and to the model maker (Microsoft, Google, Fish Audio or HeyGen), which return the audio; usage is billed to your OpenRouter account and follows their policies. The key stays in the browser's local storage, never enters the pages you visit, and can be removed on the same options page. To show what online voices cost, the extension keeps a spending history in local storage (date, title and site of the page read, model, characters and amount) and asks OpenRouter what each sentence was charged, using the identifier OpenRouter itself returned, without sending any text. The history never leaves the browser and can be cleared on the options page.
- **No analytics, no ads, no tracking cookies.**

To erase everything, remove the extension or clear its data in the browser settings.

Contact: https://github.com/sciasxp/fala-ai/issues
