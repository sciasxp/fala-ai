"""Banca de escuta, rodada 7: Kitten 2 mini em espanhol pela referência do kittenml (espeak es, o mesmo caminho do pt),
contra as vozes do Kokoro pelo caminho do motor (bench/browser/r7.bench.ts). Mede se vale pôr o Kitten em espanhol.

Dentro de bench/:
  .venv/bin/python gen7.py
  cd .. && npx vitest run --config bench/browser/vitest.config.ts bench/browser/r7.bench.ts && cd bench
  .venv/bin/python build_page.py r7
Grava out/r7/raw/kittenref__<voz>__<texto>.wav e out/r7/fonemas.json (o que o Kitten falou, para conferir).
"""

import json
from pathlib import Path

import soundfile as sf
from kittenml import KittenTTS

HERE = Path(__file__).resolve().parent
RAW = HERE / 'out' / 'r7' / 'raw'
# As 4 vozes nativas do espanhol (as outras 9 do voices_es.npz são as personagens do inglês).
VOICES = ['Lucia', 'Carmen', 'Javier', 'Diego']

RAW.mkdir(parents=True, exist_ok=True)
texts = [t for t in json.loads((HERE / 'texts.json').read_text()) if t['lang'] == 'es']
m = KittenTTS('KittenML/kitten-tts-2-mini')
phonemes = {}
for t in texts:
    phonemes[t['id']] = m.phonemize(t['text'], 'es')
    for v in VOICES:
        sf.write(RAW / f'kittenref__{v.lower()}__{t["id"]}.wav', m.generate(t['text'], voice=v, language='es'), 24000)
        print(t['id'], v)
(HERE / 'out' / 'r7' / 'fonemas.json').write_text(json.dumps(phonemes, ensure_ascii=False, indent=2) + '\n')
