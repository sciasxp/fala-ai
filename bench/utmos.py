"""Naturalidade estimada de uma rodada da banca sem ouvido humano: o UTMOS22 (SpeechMOS) dá a cada clipe uma nota de 1 a
5 que imita a média de ouvintes. Treinado em inglês; para outra língua, vale como comparação entre vozes, não como nota.

Dentro de bench/:  .venv/bin/python utmos.py r7
Lê out/<rodada>/raw/<motor>__<voz>__<texto>.wav; grava out/<rodada>/utmos.json.
"""
import json
import sys
from collections import defaultdict
from pathlib import Path

import librosa
import torch

HERE = Path(__file__).resolve().parent
OUT = HERE / 'out' / sys.argv[1]
model = torch.hub.load('tarepan/SpeechMOS:v1.2.0', 'utmos22_strong', trust_repo=True).eval()

rows, by_voice = [], defaultdict(list)
for wav in sorted((OUT / 'raw').glob('*.wav')):
    engine, voice, text = wav.stem.split('__')
    audio, sr = librosa.load(wav, sr=16000, mono=True)
    with torch.no_grad():
        mos = float(model(torch.from_numpy(audio).unsqueeze(0), sr))
    rows.append({'engine': engine, 'voice': voice, 'text': text, 'utmos': round(mos, 3)})
    by_voice[(engine, voice)].append(mos)
    print(f'{engine:10} {voice:8} {text}  UTMOS {mos:.2f}', flush=True)
(OUT / 'utmos.json').write_text(json.dumps(rows, ensure_ascii=False, indent=1))
print()
for (engine, voice), v in sorted(by_voice.items(), key=lambda kv: -sum(kv[1]) / len(kv[1])):
    print(f'{engine:10} {voice:8} UTMOS {sum(v) / len(v):.2f}')
