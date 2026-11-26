"""Banca rodada 14: o frase a frase da rodada 13 com a pausa entre as frases encurtada contra o parágrafo agrupado.

Reusa as amostras da rodada 13 (não sintetiza nada). Roda da raiz: python3 bench/build_r14.py
"""

import array
import json
import secrets
import shutil
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
R13, PAGE, OUT = HERE / 'escuta-r13', HERE / 'escuta-r14', HERE / 'out' / 'r14'
HOP = 240  # 10 ms a 24 kHz
QUIET = 32767 * 10 ** (-45 / 20)
# Pausa por emenda, em s: a que o agrupado fez, em média, na rodada 13.
TARGET = {'kitten': 0.15, 'kokoro': 0.30}


def trim(source: Path, dest: Path, target: float) -> None:
    with wave.open(str(source)) as w:
        params, x = w.getparams(), array.array('h', w.readframes(w.getnframes()))
    quiet = [max(map(abs, x[i:i + HOP])) < QUIET for i in range(0, len(x), HOP)]
    runs, start = [], None
    for j, q in enumerate(quiet + [False]):
        if q and start is None:
            start = j
        if not q and start is not None:
            if start > 0 and j < len(quiet):
                runs.append((start * HOP, j * HOP))
            start = None
    # As duas maiores pausas internas são as emendas das três frases; sem folga sobre a terceira, não dá para saber.
    runs.sort(key=lambda r: r[0] - r[1])
    size = [(b - a) / params.framerate for a, b in runs[:3]] + [0, 0, 0]
    if size[1] <= max(size[2] * 1.2, target):
        raise SystemExit(f'{source.name}: emendas ambíguas, pausas de {size[:3]} s')
    keep = int(target * params.framerate) // 2
    for a, b in sorted(runs[:2], reverse=True):
        del x[a + keep:b - keep]
    print(f'{source.stem}: emendas {size[0]:.2f} e {size[1]:.2f} s → {target} s (3ª pausa {size[2]:.2f} s)')
    with wave.open(str(dest), 'wb') as w:
        w.setparams(params)
        w.writeframes(x.tobytes())


key13 = json.loads((HERE / 'out' / 'r13' / 'key.json').read_text())
page13 = json.loads((R13 / 'clips.js').read_text().removeprefix('window.BANCA = ').removesuffix(';\n'))
shutil.rmtree(PAGE / 'clips', ignore_errors=True)
(PAGE / 'clips').mkdir(parents=True)
OUT.mkdir(parents=True, exist_ok=True)
rand = secrets.SystemRandom()
key, page = {}, []
for pair in page13:
    k = key13[pair['id']]
    if k['question'] != 'agrupar':
        continue
    sides = [(k[s], pair[s]) for s in 'ab']
    rand.shuffle(sides)
    pid, ids = secrets.token_hex(3), []
    for label, old in sides:
        cid = secrets.token_hex(3)
        source, dest = R13 / 'clips' / f'{old}.wav', PAGE / 'clips' / f'{cid}.wav'
        if label == 'frase':
            trim(source, dest, TARGET[k['model']])
        else:
            shutil.copyfile(source, dest)
        ids.append(cid)
    names = ['aparado' if label == 'frase' else label for label, _ in sides]
    key[pid] = {**k, 'question': 'aparar', 'a': names[0], 'b': names[1]}
    page.append({'id': pid, 'lang': pair['lang'], 'text': pair['text'], 'a': ids[0], 'b': ids[1]})
rand.shuffle(page)
(PAGE / 'clips.js').write_text(f'window.BANCA = {json.dumps(page, ensure_ascii=False)};\n')
(OUT / 'key.json').write_text(json.dumps(key, indent=2))
print(f'{len(page)} pares em {PAGE.name}/index.html')
