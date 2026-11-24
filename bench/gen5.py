"""Banca de escuta, rodada 5: Kitten 2 mini em inglês no melhor caso, com o fonemizador de referência do kittenml
(tts_norm, léxico do misaki com o spaCy, CMUdict e o BART), contra as vozes do Kokoro pelo caminho do motor
(bench/browser/r5.bench.ts). Mede se vale portar o fonemizador.

Dentro de bench/:
  .venv/bin/python gen5.py
  cd .. && npx vitest run --config bench/browser/vitest.config.ts bench/browser/r5.bench.ts && cd bench
  .venv/bin/python build_page.py r5
Grava out/r5/raw/kittenref__<voz>__<texto>.wav e out/r5/fonemas.json (o que o Kitten falou, para conferir).
"""

import json
from pathlib import Path

import soundfile as sf
from kittenml import KittenTTS

HERE = Path(__file__).resolve().parent
RAW = HERE / 'out' / 'r5' / 'raw'
# Duas femininas e dois masculinos com perfil de leitura (os outros são personagens: sussurro, avó, militar, locutor).
VOICES = ['Martha', 'Grace', 'Vincent', 'Danny']

RAW.mkdir(parents=True, exist_ok=True)
texts = [t for t in json.loads((HERE / 'texts.json').read_text()) if t['lang'].startswith('en')]
m = KittenTTS('KittenML/kitten-tts-2-mini')
phonemes = {}
for t in texts:
    phonemes[t['id']] = m.phonemize(t['text'], 'en')
    for v in VOICES:
        sf.write(RAW / f'kittenref__{v.lower()}__{t["id"]}.wav', m.generate(t['text'], voice=v, language='en'), 24000)
        print(t['id'], v)
(HERE / 'out' / 'r5' / 'fonemas.json').write_text(json.dumps(phonemes, ensure_ascii=False, indent=2) + '\n')
