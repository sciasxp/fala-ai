"""Banca rodada 15: os fonemas de referência do kittenml (como no treino, com CMUdict e BART no lugar do espeak) para
cada frase de r15_texts.json. Dentro de bench/: .venv/bin/python gen15.py   (depois, bench/browser/r15.bench.ts)
"""

import json
from pathlib import Path

from kittenml import KittenTTS

HERE = Path(__file__).resolve().parent
OUT = HERE / 'out' / 'r15'
OUT.mkdir(parents=True, exist_ok=True)
m = KittenTTS('KittenML/kitten-tts-2-mini')
texts = json.loads((HERE / 'r15_texts.json').read_text())
phonemes = {i: [m.phonemize(s, 'en') for s in sentences] for i, sentences in texts.items()}
(OUT / 'fonemas.json').write_text(json.dumps(phonemes, ensure_ascii=False, indent=2) + '\n')
print(json.dumps(phonemes['en4'], ensure_ascii=False))
