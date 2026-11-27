"""Referência do fonemizador do Kitten mini para o teste em JS (dentro de bench/): .venv/bin/python kitten_g2p_ref.py

O Kitten foi treinado com o espeak-ng do espeakng_loader 0.2.4, cujos dados (pt_dict, phontab...) são de outra
revisão que os do espeak-phonemizer: com eles, "muito" sai mwˈiŋtʊ, e não mˈũɪ̃tʊ. Este script grava em
models/kitten-mini/espeak/ um pacote com esses dados, no formato do manifest.json do espeak-phonemizer
({"files": {caminho: {"offset", "length"}}} + data.data), e em models/kitten-mini/g2p.json os trechos de tokens que o
kittenml gera para os textos pt da banca, para kitten_frases.json e para as linhas dos .md do repositório (texto
técnico, com código e marcação: só serve para conferir que o JS faz o mesmo que o Python com qualquer entrada).
"""
import importlib.metadata
import json
import re
from pathlib import Path

import espeakng_loader
from kittenml import KittenTTS

HERE = Path(__file__).resolve().parent
OUT = HERE / 'models' / 'kitten-mini'
# As vozes pt-br e en-US, as tabelas que toda voz usa e o en_dict, que o espeak tenta abrir mesmo em pt.
ESPEAK_FILES = ['phontab', 'phondata', 'phonindex', 'intonations', 'pt_dict', 'en_dict', 'lang/roa/pt-BR', 'lang/gmw/en-US']

assert importlib.metadata.version('espeakng_loader') == '0.2.4', importlib.metadata.version('espeakng_loader')
src = Path(espeakng_loader.get_data_path())
(OUT / 'espeak').mkdir(parents=True, exist_ok=True)
files, data = {}, bytearray()
for f in ESPEAK_FILES:
    b = (src / f).read_bytes()
    files[f] = {'offset': len(data), 'length': len(b)}
    data += b
(OUT / 'espeak' / 'data.data').write_bytes(data)
(OUT / 'espeak' / 'manifest.json').write_text(json.dumps({'files': files}, indent=1))

m = KittenTTS('KittenML/kitten-tts-2-mini')
assert m.vocab == json.loads((OUT / 'vocab.json').read_text())
texts = [t['text'] for t in json.loads((HERE / 'texts.json').read_text()) if t['lang'] == 'pt-BR']
texts += json.loads((HERE / 'kitten_frases.json').read_text())
for md in sorted([*HERE.parent.glob('*.md'), *HERE.parent.glob('docs/*.md')]):
    for line in md.read_text().splitlines():
        line = re.sub(r'^\s*([-*>]|#+|\d+\.)\s*', '', line)
        if len(line) > 20 and not line.startswith(('```', '|')):
            texts.append(line)
ref = [{'text': t, 'phonemes': (ps := m.phonemize(t, 'pt')), 'tokens': [m._tokens(p) for p in ps]} for t in texts]
(OUT / 'g2p.json').write_text(json.dumps(ref, ensure_ascii=False, indent=1))
print(len(ref), 'textos;', sum(len(r['tokens']) for r in ref), 'trechos;', len(data), 'bytes de dados do espeak')
