# <img src="assets/icon.svg" width="32" alt=""> Fala Aí

![Fala Aí lendo um artigo: a frase atual em amarelo, a palavra em âmbar e o player no canto](docs/screenshot.png)

Ouça qualquer página: o Fala Aí lê em voz alta e destaca a frase e a palavra atuais. Gratuito, sem conta e feito primeiro para o português do Brasil, com suporte também a espanhol e inglês. Funciona no Chrome, em navegadores baseados em Chromium e no Zigzag.

## Instalar

1. Baixe o `fala-ai-<versão>-chrome.zip` da [versão mais recente](https://github.com/sciasxp/fala-ai/releases/latest) e descompacte.
2. Abra `chrome://extensions` e ative o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** e escolha a pasta descompactada.

No Zigzag, remova a versão anterior antes de instalar uma nova: ele guarda uma cópia da extensão por versão.

## Usar

| Ação | Como |
|---|---|
| Ler a página | ícone da extensão ou ⌥⇧R |
| Ler só um trecho | selecione o texto › botão direito › **Ler seleção** |
| Começar de um ponto | botão direito › **Ler a partir daqui** |
| Pular para outro trecho | ⌥-clique no trecho, com o player aberto |
| Levar o foco ao player | ⌥⇧P |

Nos **Ajustes** do player ficam a voz, a velocidade, o lado da tela e a seção **Leitura**: pausa extra entre frases e entre parágrafos, volume, rolagem automática e realce da palavra lida. A lista mostra só as vozes de melhor qualidade de cada idioma. Para uma voz mais natural no macOS, baixe uma voz Premium ou Aprimorada em Ajustes do Sistema › Acessibilidade › Conteúdo Falado › Voz do sistema, ou baixe a voz natural oferecida nos Ajustes do player.

## Desenvolver

```bash
npm install
npm run dev          # extensão em modo de desenvolvimento
npm test             # testes unitários
npm run test:e2e     # testes de ponta a ponta no Chromium
npm run zip          # gera o zip em .output/
npm run screenshot   # atualiza docs/screenshot.png
```
