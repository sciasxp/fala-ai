"""Corpus en para medir fonemizadores contra o do kittenml (dentro de bench/): .venv/bin/python g2p_en_corpus.py

Prosa de verbetes da Wikipédia (nomes, números, termos técnicos) e diálogo de um conto do Sherlock Holmes (Projeto
Gutenberg; contrações, fala), mais os textos en da banca. Grava out/g2p-en/corpus.json: uma frase por item.
"""
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'out' / 'g2p-en'
UA = {'User-Agent': 'g2p-bench/0.1'}
WIKI = ['Coffee', 'Apollo 11', 'Jazz', 'Photosynthesis', 'Marie Curie', 'Tokyo', 'Basketball', 'Volcano',
        'William Shakespeare', 'Internet']
PER_ARTICLE = 50
HOLMES = 120
SENT = re.compile(r'(?<=[.!?])["”]?\s+(?=["“]?[A-Z])')


def get(url, name):
    """Baixa uma vez e guarda em out/g2p-en/raw/<name> (a Wikipédia limita as requisições: 429)."""
    f = OUT / 'raw' / name
    for wait in (5, 15, 30, 60, 0):
        if f.exists():
            break
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_bytes(r.read())
        except urllib.error.HTTPError as e:
            if e.code != 429 or not wait:
                raise
            time.sleep(int(e.headers.get('Retry-After') or wait))
    return f.read_text('utf-8')


def sentences(text):
    out = []
    for para in text.split('\n'):
        para = para.strip()
        if not para or para.startswith('='):
            continue
        out += [s.strip() for s in SENT.split(para) if 6 <= len(s.split()) <= 40]
    return out


corpus = [{'src': f'banca:{t["id"]}', 'text': t['text']}
          for t in json.loads((HERE / 'texts.json').read_text()) if t['lang'].startswith('en')]
for title in WIKI:
    q = urllib.parse.urlencode({'action': 'query', 'prop': 'extracts', 'explaintext': 1, 'titles': title,
                                'format': 'json', 'formatversion': 2})
    extract = json.loads(get(f'https://en.wikipedia.org/w/api.php?{q}', f'{title}.json'))['query']['pages'][0]['extract']
    corpus += [{'src': f'wiki:{title}', 'text': s} for s in sentences(extract)[:PER_ARTICLE]]
try:
    book = get('https://gutenberg.pglaf.org/1/6/6/1661/1661-0.txt', 'holmes.txt').replace('\r', '')
    # O www.gutenberg.org recusa com 503; o espelho do pglaf serve o mesmo arquivo. O primeiro conto ("A Scandal in
    # Bohemia"), sem o cabeçalho do Gutenberg; parágrafos em linhas quebradas.
    body = book[book.index('I. A SCANDAL IN BOHEMIA'):book.index('II. THE RED-HEADED LEAGUE')]
    body = '\n'.join(p.replace('\n', ' ') for p in body.split('\n\n'))
    corpus += [{'src': 'holmes', 'text': s} for s in sentences(body)[:HOLMES]]
except OSError as e:  # o Gutenberg recusa às vezes (503): o corpus sai sem o diálogo, e o aviso diz isso
    print('AVISO: sem o Holmes (diálogo):', e)
(OUT / 'corpus.json').write_text(json.dumps(corpus, ensure_ascii=False, indent=1))
print(len(corpus), 'frases;', sum(len(c['text'].split()) for c in corpus), 'palavras')
