"""Referência do Kitten mini para o teste de runtime no navegador (dentro de bench/): .venv/bin/python kitten_ref.py

Exporta o modelo e as vozes pt-BR para models/kitten-mini/ e grava, por voz e trecho, os tokens que o frontend do
kittenml gera e a saída bruta do ONNX (float32) em out/browser/ref/. O teste em JS alimenta o ORT WASM com os mesmos
tokens e compara com esta saída: confere o runtime, não o fonemizador.
"""
import json
import shutil
from pathlib import Path

import numpy as np
from kittenml import KittenTTS

HERE = Path(__file__).resolve().parent
OUT = HERE / 'models' / 'kitten-mini'
REF = HERE / 'out' / 'browser' / 'ref'
VOICES = ['Beatriz', 'Rafael']

m = KittenTTS('KittenML/kitten-tts-2-mini')
root = Path(m._fetch('config.json')).parent
shutil.copyfile((root / 'kitten_tts_2_mini.onnx').resolve(), OUT / 'kitten_tts_2_mini.onnx')
shutil.copyfile(root / 'vocab.json', OUT / 'vocab.json')
texts = [t for t in json.loads((HERE / 'texts.json').read_text()) if t['lang'] == 'pt-BR']
ref = []
for voice in VOICES:
    lang, key = m.resolve_voice(voice, 'pt')
    pack = m._pack(lang, key)
    assert pack.shape == (510, 256) and pack.dtype == np.float32, (pack.shape, pack.dtype)
    (OUT / f'{voice.lower()}.bin').write_bytes(pack.tobytes())
    for t in texts:
        for i, ps in enumerate(m.phonemize(t['text'], 'pt')):
            tok = m._tokens(ps)
            style = pack[min(len(tok) - 1, pack.shape[0] - 1)][None]
            wav, dur = m._run(lang, tok, style, 1.0)
            name = f'{voice.lower()}__{t["id"]}_{i}'
            np.asarray(wav, dtype=np.float32).tofile(REF / f'{name}.f32')
            ref.append({'name': name, 'voice': voice.lower(), 'text': t['id'], 'tokens': tok, 'samples': int(len(wav)),
                        'durations': [int(x) for x in dur]})
(OUT / 'ref.json').write_text(json.dumps(ref))
print(len(ref), 'trechos;', {r['text'] for r in ref})
