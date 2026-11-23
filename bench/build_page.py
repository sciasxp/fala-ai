"""Banca de escuta (fase 1): monta a página às cegas a partir de out/raw/.

Uso, dentro de bench/:  .venv/bin/python build_page.py   (o apple.sh já roda este passo no fim)
Rodada 2:  .venv/bin/python build_page.py r2   (lê out/r2/raw/ e monta escuta-r2/, só com os textos que têm amostras)
Cada amostra ganha um nome aleatório em escuta/clips/ e o mesmo volume (RMS), para o volume não pesar na nota.
A chave (nome aleatório → motor e voz) fica em out/key.json, fora da página.
"""

import json
import random
import sys
import secrets
import shutil
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
ROUND = sys.argv[1] if len(sys.argv) > 1 else None
OUT = HERE / 'out' / ROUND if ROUND else HERE / 'out'
RAW = OUT / 'raw'
PAGE = HERE / (f'escuta-{ROUND}' if ROUND else 'escuta')
CLIPS = PAGE / 'clips'
TARGET_RMS = 10 ** (-20 / 20)  # -20 dBFS
PEAK = 10 ** (-1 / 20)  # teto de -1 dBFS


def normalize(audio: np.ndarray) -> np.ndarray:
    rms = float(np.sqrt(np.mean(audio**2))) or 1.0
    out = audio * (TARGET_RMS / rms)
    peak = float(np.max(np.abs(out))) or 1.0
    return out * min(1.0, PEAK / peak)


def main():
    texts = json.loads((HERE / 'texts.json').read_text())
    shutil.rmtree(CLIPS, ignore_errors=True)
    CLIPS.mkdir(parents=True)
    key, page = {}, []
    for t in texts:
        files = sorted(RAW.glob(f'*__{t["id"]}.wav'))
        if ROUND and not files:
            continue
        if not ROUND and not any(f.name.startswith('apple__') for f in files):
            print(f'⚠️  {t["id"]}: sem amostra da Apple (rode ./apple.sh num Terminal fora do Claude Code)')
        ids = []
        for f in files:
            engine, voice, _ = f.stem.split('__')
            cid = secrets.token_hex(3)
            audio, sr = sf.read(f, dtype='float32')
            sf.write(CLIPS / f'{cid}.wav', normalize(audio), sr, subtype='PCM_16')
            key[cid] = {'engine': engine, 'voice': voice, 'text': t['id']}
            ids.append(cid)
        random.shuffle(ids)
        page.append({**t, 'clips': ids})
    # Script em vez de JSON: a página abre por file://, onde o fetch é bloqueado.
    (PAGE / 'clips.js').write_text('window.BANCA = ' + json.dumps(page, ensure_ascii=False) + ';\n')
    (OUT / 'key.json').write_text(json.dumps(key, indent=2))
    print(f'{len(key)} amostras em {len(page)} textos → {PAGE.name}/index.html')


if __name__ == '__main__':
    main()
