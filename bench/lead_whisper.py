"""Compara o início de cada palavra que o Whisper acha com o instante previsto pelas durações (bench/out/lead/, gerado
por bench/browser/lead.bench.ts). Imprime, por motor, a mediana de (Whisper - previsto) em quadros de 25 ms.
O Kokoro calibra: o deslocamento dele é conhecido (3 quadros)."""
import json, re, statistics, unicodedata
from collections import defaultdict
import numpy as np
import mlx_whisper

OUT = 'bench/out/lead'
FRAME = 600 / 24000
norm = lambda w: re.sub(r'[^\w]', '', unicodedata.normalize('NFC', w.lower()))

deltas = defaultdict(list)
for item in json.load(open(f'{OUT}/index.json')):
    audio = np.fromfile(f"{OUT}/{item['name']}.f32", dtype=np.float32)
    # O Whisper quer 16 kHz.
    audio16 = np.interp(np.arange(0, len(audio), 1.5), np.arange(len(audio)), audio).astype(np.float32)
    r = mlx_whisper.transcribe(audio16, path_or_hf_repo='mlx-community/whisper-large-v3-turbo', language='pt',
                               word_timestamps=True, initial_prompt=item['text'])
    heard = [(norm(w['word']), w['start']) for s in r['segments'] for w in s['words']]
    engine = item['name'].rsplit('_', 1)[0]
    # Casa palavra por palavra em ordem, pelo texto normalizado; ignora a primeira (o Whisper costuma adiantá-la).
    j = 0
    for k, w in enumerate(item['words']):
        target = norm(w['word'])
        for jj in range(j, min(j + 3, len(heard))):
            if heard[jj][0] == target:
                if k > 0:
                    deltas[engine].append((heard[jj][1] - w['at']) / FRAME)
                j = jj + 1
                break
for engine, d in deltas.items():
    q = np.percentile(d, [25, 50, 75])
    print(f'{engine}: {len(d)} palavras, Whisper - previsto em quadros: p25 {q[0]:.2f} mediana {q[1]:.2f} p75 {q[2]:.2f}')
