# Fase 14: pausa entre frases (2026-11-26)

## Bancas

Um ouvinte, às cegas, em pares (A melhor, iguais, B melhor). As notas de 1 a 5 das rodadas 8, 11 e 12 empataram em todas
as duplas; o par pede uma escolha direta.

| Rodada | Comparação | Resultado |
|---|---|---|
| 13 | Parágrafo numa síntese só × frase a frase (Kitten e Kokoro) | 12 × 6 (p = 0,24) |
| 13 | Kokoro fp32 × int8 só nos pesos | 2 × 1, 7 iguais: fp32 descartado |
| 14 | Frase a frase com pausa curta × parágrafo | 8 × 8, 2 iguais (Kitten 6 × 2, Kokoro 2 × 6; p = 0,29) |

Nenhuma diferença se distingue do acaso. Como o agrupamento pede separar o áudio por frase (destaque, pulo) e atrasa o
primeiro áudio, entrou só a pausa menor. A pausa curta não foi comparada diretamente com a antiga; foi conferida no
Zigzag.

## O que mudou

`entrypoints/engine/pause.ts` encurta o silêncio das pontas de cada frase do Kitten e do Kokoro: 0,15 s e 0,30 s por
emenda a 1×, divididos pela velocidade. No fim de parágrafo e depois de título, a pausa é de 0,70 s e 0,58 s; o leitor
marca essas frases (`paragraphEnd`). O gepard e a voz do sistema não mudam.

## Medidas

Node, modelos locais, 1×: a emenda do Kitten (Beatriz) foi de 0,70 para 0,15 s; a do Kokoro (pf_dora), de 0,41 para
0,29 s. Nenhuma das 107 palavras por voz e velocidade ficou com o destaque mais de 80 ms antes do som.

No Zigzag, pela extensão (build 0.2.25.1): funcionou, no relato do usuário.

## Bancas no repositório

`node bench/browser/r13.mjs` gera a rodada 13 no Zigzag; `python3 bench/build_r14.py` monta a 14 com as amostras dela.
Gerar de novo troca a chave. Cada gerador precisa de porta própria e sem HMR: abas de rodadas antigas reconectam.
