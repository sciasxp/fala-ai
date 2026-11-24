"""Fase 5, passo 2: fonemizadores en candidatos contra o do kittenml (dentro de bench/): .venv/bin/python g2p_en_medida.py

Corpus: out/g2p-en/corpus.json (g2p_en_corpus.py). Todos recebem o mesmo texto, já passado pelo tts_norm (o
normalizador é o passo 3), e a mesma saída: o FOLD do v1, o filtro do vocab v1 e o fold_extra do v2, como o
Frontend do kittenml faz para o inglês.

  ref  EnglishG2P do kittenml: misaki + spaCy (classe gramatical) + CMUdict + BART. O que o Kitten fala no Python.
  t    o G2P do treino (phonemize_v1.get_g2p('en')): misaki + spaCy + EspeakFallback. Difere do ref só no fallback.
  b    o t sem o tagger do spaCy: o tokenizador dele (spacy.blank('en'), só regras, portável) e um etiquetador de
       regras que um porte em JS faria (pontuação, "a" artigo, "I" pronome, siglas, números); as outras palavras ficam
       sem tag, e as do léxico com mais de uma pronúncia ficam na DEFAULT ("read", "lead", "record"). É o candidato
       (b) do plano: léxico do misaki com o espeak.
  c    CMUdict do repositório (cmu_misaki_us.json) palavra a palavra, com o EspeakFallback para o resto.
  a    espeak en-us na frase inteira, com tie, e o mapa E2M do EspeakFallback (o caminho do Kitten com o espeak).

O espeak aqui é o do espeakng_loader 0.2.4 (o do treino); no navegador seria o WASM com os dados dessa revisão.
Medidas por candidato: frases idênticas, palavras idênticas (as palavras de fonemas alinhadas com as do ref) e erro
de fonemas (distância de edição nas palavras que diferem, sobre o total de fonemas do ref). Grava
out/g2p-en/medida.json com as frases e as diferenças mais comuns de cada candidato.
"""
import collections
import difflib
import json
import re
import time
from pathlib import Path

import spacy
from kittenml import KittenTTS
from kittenml.kittentts2_tiny.frontend import phonemize_v1 as v1, phonemize_v2 as v2
from kittenml.kittentts2_tiny.frontend.espeak import EspeakFallback
from kittenml.kittentts2_tiny.frontend.tts_norm import normalize
from misaki import en

HERE = Path(__file__).resolve().parent
OUT = HERE / 'out' / 'g2p-en'
PUNCT = set(';:,.!?¡¿—…"«»“”()-\'')
WORD = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)*")

m = KittenTTS('KittenML/kitten-tts-2-mini')
fe = m.frontend
ref_g2p = fe.g2p('en')                                    # EnglishG2P, vocab v1
VOCAB = ref_g2p.vocab
cmu = ref_g2p.fallback.cmu
espeak_fb = EspeakFallback(british=False)


class Tok:
    """O que o EspeakFallback lê de um token do misaki: só o texto."""
    def __init__(self, text):
        self.text = text


def post(ps):
    """O que o Frontend faz depois do G2P em inglês: FOLD do v1, filtro do vocab v1, fold_extra do v2."""
    ps = (ps or '').strip()
    for src, dst in v1.FOLD.items():
        ps = ps.replace(src, dst)
    return v2.fold_extra(''.join(c for c in ps if c in VOCAB))


def cand_c(text):
    """CMUdict palavra a palavra (com o -'s do kittenml), espeak no resto; o que não é palavra fica como está."""
    def word(mt):
        w = mt.group(0).replace('’', "'")
        ps = ref_g2p.fallback._cmu(w)
        return ps if ps is not None else (espeak_fb(Tok(w))[0] or '')
    return WORD.sub(word, text)


t_g2p = v1.get_g2p('en')                                  # o do treino: misaki + spaCy + EspeakFallback
b_g2p = en.G2P(trf=False, british=False, fallback=EspeakFallback(british=False))
b_g2p.nlp = spacy.blank('en')                             # tokenizador do spaCy sem o tagger: tag vazia
# As tags do Penn Treebank que o misaki lê e que dá para pôr sem o modelo: a pontuação (sem tag, o misaki a perde), o
# artigo "a" (sem DT, vira a letra ˈA), o pronome "I", a preposição "in" (sem IN, leva acento), o hífen dentro
# da palavra (HYPH: "twenty-three" fica uma palavra só), as siglas (NNP) e os números.
PTB = {'.': '.', '!': '.', '?': '.', ',': ',', ':': ':', ';': ':', '-': 'HYPH', '–': ':', '—': ':', '--': ':',
       '...': ':', '…': ':', '(': '-LRB-', ')': '-RRB-', '"': '``', '“': '``', '”': "''", "'": "''", '’': "''",
       '$': '$', '£': '$', '€': '$', '#': '#'}


def retag(tokens):
    for tk in tokens:
        t = tk.text
        tk.tag = (PTB.get(t) or ('DT' if t in ('a', 'A', 'an', 'An', 'the', 'The') else 'PRP' if t == 'I' else 'IN' if t in ('in', 'In') else
                  'CD' if t.replace('.', '').replace(',', '').isdigit() else
                  'NNP' if len(t) > 1 and t.isalpha() and t == t.upper() else ''))
    return tokens


_tokenize = b_g2p.tokenize
b_g2p.tokenize = lambda text, tokens, features: retag(_tokenize(text, tokens, features))

CANDS = {
    't': lambda s: t_g2p(s)[0],
    'b': lambda s: b_g2p(s)[0],
    'c': cand_c,
    'a': lambda s: espeak_fb(Tok(s))[0],
}


def words(ps):
    return [w for w in (''.join(' ' if c in PUNCT else c for c in ps)).split() if w]


def edit(x, y):
    row = list(range(len(y) + 1))
    for i, cx in enumerate(x, 1):
        prev, row[0] = row[0], i
        for j, cy in enumerate(y, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (cx != cy))
    return row[-1]


def compare(rw, cw):
    """-> (palavras iguais, fonemas errados, pares que diferem). Alinha as palavras de fonemas com o difflib."""
    same, err, diffs = 0, 0, []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, rw, cw, autojunk=False).get_opcodes():
        if op == 'equal':
            same += i2 - i1
            continue
        a, b = rw[i1:i2], cw[j1:j2]
        if len(a) == len(b):
            for x, y in zip(a, b):
                err += edit(x, y)
                diffs.append((x, y))
        else:
            err += edit(' '.join(a), ' '.join(b))
            diffs.append((' '.join(a), ' '.join(b)))
    return same, err, diffs


corpus = json.loads((OUT / 'corpus.json').read_text())
rows, t0 = [], time.time()
stats = {k: collections.Counter() for k in CANDS}
diffs = {k: collections.Counter() for k in CANDS}
spoken = collections.defaultdict(collections.Counter)      # palavra de fonemas do ref -> palavras do texto
fallback_words = 0
for item in corpus:
    text = normalize(item['text'])
    r = ref_g2p(text, normalise=False)
    fallback_words += len(r.fallback)
    ref = v2.fold_extra(r.phonemes)
    for tk in ref_g2p.g2p(text)[1]:
        if tk.phonemes:
            spoken[post(tk.phonemes)][tk.text] += 1
    rw = words(ref)
    row = {'src': item['src'], 'text': text, 'ref': ref}
    for k, f in CANDS.items():
        ps = post(f(text))
        same, err, d = compare(rw, words(ps))
        st = stats[k]
        st['frases'] += 1
        st['frases_iguais'] += ps == ref
        st['palavras'] += len(rw)
        st['palavras_iguais'] += same
        st['fonemas'] += sum(len(w) for w in rw)
        st['fonemas_errados'] += err
        diffs[k].update(d)
        row[k] = ps
    rows.append(row)


def label(x):
    said = spoken.get(x)
    return f'{x} ({said.most_common(1)[0][0]})' if said else x


report = {}
print(f'{len(corpus)} frases, {stats["t"]["palavras"]} palavras de fonemas no ref, {fallback_words} palavras no '
      f'fallback do ref (CMUdict/BART), {time.time() - t0:.0f} s\n')
print('cand  frases iguais  palavras iguais  erro de fonemas')
for k, st in stats.items():
    report[k] = {
        'frases_iguais': st['frases_iguais'] / st['frases'],
        'palavras_iguais': st['palavras_iguais'] / st['palavras'],
        'erro_fonemas': st['fonemas_errados'] / st['fonemas'],
        'diferencas': [[label(x), y, n] for (x, y), n in diffs[k].most_common(40)],
    }
    rp = report[k]
    print(f'{k:4}  {rp["frases_iguais"]:12.1%}  {rp["palavras_iguais"]:15.2%}  {rp["erro_fonemas"]:15.2%}')
for k in CANDS:
    print(f'\n{k}: diferenças mais comuns (ref → {k}, vezes)')
    for x, y, n in report[k]['diferencas'][:15]:
        print(f'  {x} → {y}  ×{n}')
(OUT / 'medida.json').write_text(json.dumps({'resumo': report, 'frases': rows}, ensure_ascii=False, indent=1))
