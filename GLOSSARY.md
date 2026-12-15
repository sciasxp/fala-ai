# Fala Aí

Extensão de navegador que lê em voz alta o texto da página aberta e destaca a frase e a palavra atuais.

## Leitura

**Leitor**:
A extensão dentro da página lida: extrai o texto, desenha os destaques e liga o player à Narração.
_Avoid_: content script (para o conceito), reader

**Frase**:
O trecho de texto que a fala trata como unidade: uma fala por vez, com eventos de início, palavra e fim.
_Avoid_: sentença, utterance

**Narração**:
O andamento da leitura de uma página: qual frase está sendo falada, se está pausada, o que fazer quando a fala termina, falha ou trava, e quanto falta.
_Avoid_: sessão, playback, leitura (para o andamento)

**Pílula**:
O player compacto no canto da página: play, progresso em anel e um status curto (tempo restante, fim, download).
_Avoid_: player (para o conceito), barra

**Cartão**:
A mensagem sob a Pílula: um erro, um aviso que fica até ser dispensado, o resumo do fim ou a dica de primeiro uso.
_Avoid_: toast, banner, notificação

## Vozes

**Voz do sistema**:
Uma voz que o sistema ou o navegador já trazem, falada pelo `chrome.tts`.
_Avoid_: voz nativa, TTS (para a voz)

**Voz natural**:
Uma voz de um Modelo de voz natural, baixada uma vez e sintetizada no próprio navegador.
_Avoid_: voz neural (na interface), voz local

**Modelo de voz natural**:
Uma rede de síntese (hoje Kokoro ou Kitten) com as suas vozes, o seu jeito de transformar uma frase em áudio e o tempo de cada palavra.
_Avoid_: engine, motor (o motor é onde o modelo roda)

**Catálogo de modelos**:
A lista dos Modelos de voz natural com os arquivos, o tamanho do download e as vozes de cada um; é o que diz de qual modelo é uma voz.
_Avoid_: registro, assets

**Voz online**:
Uma voz de um modelo de fala na nuvem (hoje pelo OpenRouter), sintetizada a cada frase com a chave que a pessoa salva na página de opções. Destaca só a frase.
_Avoid_: voz na nuvem, voz por API (na interface), voz remota (essa é a voz do sistema que precisa de internet)

**Gasto online**:
O que as frases lidas por voz online custaram, em dólares: estimado pelo preço de tabela quando a frase fica pronta e trocado pelo valor que o OpenRouter cobrou segundos depois. Soma-se por leitura (uma página numa aba, com um modelo) no histórico da página de opções.
_Avoid_: crédito (é o saldo no OpenRouter), consumo

**Motor**:
O lugar onde as vozes naturais e online rodam fora da página: o offscreen document onde a API existe (Chrome e Zigzag) ou um iframe da extensão onde ela falta (Safari).
_Avoid_: engine host, backend
