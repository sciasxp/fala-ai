"""Fase 7, passo 2: referência do fonemizador do Kitten em espanhol para o teste em JS (dentro de bench/):
.venv/bin/python kitten_g2p_es.py

Como o kitten_g2p_ref.py (pt), com a voz es: grava em models/kitten-mini/espeak-es/ um pacote com os dados do espeak
do treino (espeakng_loader 0.2.4) para o espanhol, no formato do manifest.json do espeak-phonemizer, e em
models/kitten-mini/g2p_es.json os trechos que o kittenml gera para os textos es da banca e para frases de verbetes da
Wikipédia em espanhol (baixados uma vez para out/g2p-es/raw/).
"""
import importlib.metadata
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import espeakng_loader
from kittenml import KittenTTS

HERE = Path(__file__).resolve().parent
OUT = HERE / 'models' / 'kitten-mini'
RAW = HERE / 'out' / 'g2p-es' / 'raw'
# A voz es, as tabelas que toda voz usa e o en_dict, que o espeak tenta abrir mesmo em outra língua.
ESPEAK_FILES = ['phontab', 'phondata', 'phonindex', 'intonations', 'es_dict', 'en_dict', 'lang/roa/es']
WIKI = ['Café', 'Apolo 11', 'Jazz', 'Fotosíntesis', 'Marie Curie', 'Ciudad de México', 'Baloncesto', 'Volcán',
        'Miguel de Cervantes', 'Internet']
PER_ARTICLE = 30
SENT = re.compile(r'(?<=[.!?])\s+(?=[¿¡«"“]?[A-ZÁÉÍÓÚÑ])')


def wiki(title):
    f = RAW / f'{title}.json'
    q = urllib.parse.urlencode({'action': 'query', 'prop': 'extracts', 'explaintext': 1, 'titles': title,
                                'format': 'json', 'formatversion': 2})
    for wait in (5, 15, 30, 60, 0):
        if f.exists():
            break
        try:
            req = urllib.request.Request(f'https://es.wikipedia.org/w/api.php?{q}', headers={'User-Agent': 'g2p-bench/0.1'})
            with urllib.request.urlopen(req, timeout=60) as r:
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_bytes(r.read())
        except urllib.error.HTTPError as e:
            if e.code != 429 or not wait:
                raise
            time.sleep(int(e.headers.get('Retry-After') or wait))
    out = []
    for para in json.loads(f.read_text())['query']['pages'][0]['extract'].split('\n'):
        para = para.strip()
        if para and not para.startswith('='):
            out += [s.strip() for s in SENT.split(para) if 6 <= len(s.split()) <= 40]
    return out[:PER_ARTICLE]


assert importlib.metadata.version('espeakng_loader') == '0.2.4', importlib.metadata.version('espeakng_loader')
src = Path(espeakng_loader.get_data_path())
(OUT / 'espeak-es').mkdir(parents=True, exist_ok=True)
files, data = {}, bytearray()
for f in ESPEAK_FILES:
    b = (src / f).read_bytes()
    files[f] = {'offset': len(data), 'length': len(b)}
    data += b
(OUT / 'espeak-es' / 'data.data').write_bytes(data)
(OUT / 'espeak-es' / 'manifest.json').write_text(json.dumps({'files': files}, indent=1))

m = KittenTTS('KittenML/kitten-tts-2-mini')
texts = [t['text'] for t in json.loads((HERE / 'texts.json').read_text()) if t['lang'] == 'es']
for title in WIKI:
    texts += wiki(title)
ref = [{'text': t, 'phonemes': (ps := m.phonemize(t, 'es')), 'tokens': [m._tokens(p) for p in ps]} for t in texts]
(OUT / 'g2p_es.json').write_text(json.dumps(ref, ensure_ascii=False, indent=1))
print(len(ref), 'textos;', sum(len(r['tokens']) for r in ref), 'trechos;', len(data), 'bytes de dados do espeak',
      f'(es_dict: {files["es_dict"]["length"]})')
