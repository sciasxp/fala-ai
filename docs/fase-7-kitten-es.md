# Fase 7 — Kitten 2 mini em espanhol

Plano para dar ao espanhol as vozes do Kitten 2 mini, ao lado da Dora do Kokoro (hoje a única em espanhol).

## O que já se sabe (2026-11-24)

- **Mesmo modelo, mesmo caminho do pt.** O `kitten_tts_2_mini.onnx` já baixado fala espanhol. O espanhol do Kitten vai
  pelo espeak (`phonemize_v2`, voz `es`), como o pt: `lib/neural/kitten.ts` já faz esse caminho. Não há fonemizador
  novo para portar, ao contrário do inglês (fase 5).
- **Vozes:** `voices_es.npz` (6,8 MB, revisão `8e89ae2`) tem 13 vozes: 4 nativas (Lucia, Carmen, Javier, Diego) e as 9
  personagens do inglês.
- **Falta no pacote do espeak do Kitten:** o `es_dict` e a voz `lang/roa/es` (o pacote hoje tem pt e o `en_dict`).
- **Kokoro em espanhol:** Dora (`ef_dora`, no catálogo) e Alex (`em_alex`, fora dele), pelo espeak es, sem
  normalizador.

## Passos (um por vez, cada um verificado)

1. **Banca de escuta, rodada 7.** Kitten pela referência em Python (`bench/gen7.py`; Lucia, Carmen, Javier, Diego)
   contra o Kokoro pelo caminho do motor (`bench/browser/r7.bench.ts`; Dora e Alex), nos textos es1 a es4 de
   `bench/texts.json` (es3 diálogo e es4 notícia com "Dra.", "Sr.", "2,5 millones de euros" e um ano são novos).
   Decide se o Kitten entra em espanhol e quais vozes.
   *Sem notas (2026-11-24):* ninguém da banca entende espanhol para avaliar `bench/escuta-r7/index.html` (24 amostras
   às cegas). No lugar da escuta, duas medidas automáticas, nenhuma das duas decisiva:
   - **Inteligibilidade, WER com o Whisper** (`bench/wer.py r7 es`, `whisper-large-v3-turbo`): Carmen, Diego e Lucía
     1,9%; Javier, Dora e Alex 2,8%. Os 6,7% de todos no es4 vêm da referência ("Dra.", "Sr."), que todos leram
     certo ("doctora", "señor"). Erros reais: Javier solta um "Le" no começo do es3 (o travessão), e Dora e Alex
     leem "Lucía" como "Lucilla". Empate técnico, com leve vantagem do Kitten.
   - **Naturalidade, UTMOS22** (`bench/utmos.py`, SpeechMOS `utmos22_strong`, treinado em inglês): Diego 3,42;
     Dora 3,36; Carmen 3,18; Javier 3,13; Alex 3,10; Lucía 2,87, os dois motores misturados. Na calibração com a
     rodada 5 (inglês, com notas da banca) o UTMOS contradiz a banca: põe o Michael (4,00, primeiro da banca) em
     6º de 7 e o Danny (3,25) em 1º. Não serve para decidir.
2. **Fonemizador em JS contra a referência**, como na fase 4: `g2p.json` com textos es, o pacote do espeak do Kitten
   com o espanhol, e o teste de `kitten.ts` em es.
   *Medido (2026-11-24):* `bench/kitten_g2p_es.py` grava o pacote `models/kitten-mini/espeak-es/` (o `es_dict` tem
   49 KB) e `g2p_es.json` (es1 a es4 e 300 frases de 10 verbetes da Wikipédia em espanhol);
   `tests/unit/kitten-es.test.ts` compara. **286 de 304 textos idênticos**, e as 18 diferenças são uma palavra só:
   "ser" sai `sˈer` no espeak do treino e `sˈeɾ` no do WASM, mais novo, com os mesmos dados ("hacer", "poder",
   "seres" batem). Correção prevista, depois da banca: trocar a palavra `sˈeɾ` inteira por `sˈer` na saída do espeak
   es do Kitten, como o "ʲ" do pt.
3. **Normalizador es** para o que o espeak es errar (sonda antes das regras), nos dois motores.
4. **Motor e catálogo:** vozes `kt_` es, `voices_es.npz` no download do Kitten, padrão do espanhol pela banca.
5. **E2E e banca final** pelo caminho do motor.

**Fase encerrada (2026-11-24); passos 3 a 5 suspensos.** Sem escuta e sem vitória clara nas medidas automáticas, vale
o critério da fase 5: o Kitten não entra em espanhol, e a Dora do Kokoro segue como única voz. A correção do "ser" fica
para quando o assunto voltar (os 18 textos seguem pulados em `tests/unit/kitten-es.test.ts`); a medida do passo 2
continua válida. Reabre se alguém que fale espanhol der as notas da rodada 7.
