"""Inteligibilidade de uma rodada da banca sem ouvido humano: o Whisper transcreve cada clipe e mede o erro de palavras
(WER) contra o texto de bench/texts.json. Serve para línguas que ninguém da banca avalia (o espanhol da rodada 7).
Mede se a fala se entende, não se soa natural.

Dentro de bench/:  .venv-mlx/bin/python wer.py r7 es
Lê out/<rodada>/raw/<motor>__<voz>__<texto>.wav; grava out/<rodada>/wer.json com a transcrição de cada clipe.
"""
import json
import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

import mlx_whisper

HERE = Path(__file__).resolve().parent
ROUND, LANG = sys.argv[1], sys.argv[2]
OUT = HERE / 'out' / ROUND
TEXTS = {t['id']: t['text'] for t in json.loads((HERE / 'texts.json').read_text())}


def norm(s):
    """Minúsculas, sem acento nem pontuação, "20.000" como "20000"; o Whisper escreve número em algarismos."""
    s = unicodedata.normalize('NFD', s.lower())
    s = ''.join(c for c in s if not unicodedata.combining(c))
    s = re.sub(r'(?<=\d)[.,](?=\d{3}\b)', '', s)
    return re.sub(r'[^\w\s]', ' ', s).split()


def edits(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (x != y))
    return row[-1]


rows, by_voice = [], defaultdict(lambda: [0, 0])
for wav in sorted((OUT / 'raw').glob('*.wav')):
    engine, voice, text = wav.stem.split('__')
    heard = mlx_whisper.transcribe(str(wav), path_or_hf_repo='mlx-community/whisper-large-v3-turbo', language=LANG,
                                   temperature=0.0, condition_on_previous_text=False)['text'].strip()
    ref, hyp = norm(TEXTS[text]), norm(heard)
    e = edits(ref, hyp)
    rows.append({'engine': engine, 'voice': voice, 'text': text, 'erros': e, 'palavras': len(ref), 'ouvido': heard})
    by_voice[(engine, voice)][0] += e
    by_voice[(engine, voice)][1] += len(ref)
    print(f'{engine:10} {voice:8} {text}  WER {e / len(ref):6.1%}  {heard}', flush=True)
(OUT / 'wer.json').write_text(json.dumps(rows, ensure_ascii=False, indent=1))
print()
for (engine, voice), (e, n) in sorted(by_voice.items(), key=lambda kv: kv[1][0] / kv[1][1]):
    print(f'{engine:10} {voice:8} WER {e / n:6.1%}  ({e} de {n} palavras)')
