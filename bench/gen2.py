"""Banca de escuta, rodada 2: modelos novos em pt-BR, com o Kokoro da rodada 1 como âncora.

Cada motor roda no venv que tem as dependências dele (dentro de bench/):
  .venv/bin/python gen2.py kitten-pico kitten-mini
  .venv-torch/bin/python gen2.py nano
  .venv-mlx/bin/python gen2.py qwen chatterbox voxcpm omnivoice
  .venv/bin/python gen2.py ancoras            # copia o Kokoro pf_dora e pm_alex de out/raw
Grava out/r2/raw/<motor>__<voz>__<texto>.wav e atualiza out/r2/metrics.json. O RTF é medido no Mac (ONNX e PyTorch no
CPU, MLX na GPU): serve para comparar os motores entre si, não para prever o desempenho no navegador.
"""

import json
import shutil
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
MODELS = HERE / 'models'
OUT = HERE / 'out' / 'r2'
RAW = OUT / 'raw'

# Tamanho em disco de cada motor (MB), medido no cache do Hugging Face. O nano conta só o lado de texto do Kokoro em
# fp32 (28,5M parâmetros) mais o decoder dele; o Chatterbox inclui o S3TokenizerV2.
SIZE_MB = {'kitten-pico': 16, 'kitten-mini': 92, 'nano': 115 + 7, 'qwen': 2970, 'chatterbox': 2930, 'voxcpm': 3070,
           'omnivoice': 1540, 'kokoro': 337}


class Kitten:
    def __init__(self, repo):
        from kittenml import KittenTTS
        self.m = KittenTTS(repo)

    def synth(self, text, voice):
        return np.asarray(self.m.generate(text, voice=voice), dtype=np.float32).squeeze(), 24000


class Nano:
    """Kokoro-82M com o decoder trocado pelo do nano-edge-tts (models/nano-edge-tts, baixado do HF)."""

    def __init__(self):
        sys.path.insert(0, str(MODELS / 'nano-edge-tts'))
        from kokoro import KPipeline
        from nano_edge_tts import load
        self.p = KPipeline(lang_code='p', model=load())

    def synth(self, text, voice):
        return np.concatenate([r.audio.numpy() for r in self.p(text, voice=voice)]), 24000


class Mlx:
    def __init__(self, repo, **kw):
        from mlx_audio.tts.utils import load_model
        self.m, self.kw = load_model(repo), kw

    def synth(self, text, voice):
        rs = list(self.m.generate(text=text, voice=voice, **self.kw))
        return np.concatenate([np.asarray(r.audio, dtype=np.float32).squeeze() for r in rs]), rs[0].sample_rate


ENGINES = {
    'kitten-pico': (lambda: Kitten('KittenML/kitten-tts-2-pico'), ['Juliana']),
    'kitten-mini': (lambda: Kitten('KittenML/kitten-tts-2-mini'), ['Beatriz', 'Rafael']),
    'nano': (Nano, ['pf_dora']),
    'qwen': (lambda: Mlx('mlx-community/Qwen3-TTS-12Hz-1.7B-CustomVoice-8bit', lang_code='portuguese'),
             ['serena', 'aiden']),
    'chatterbox': (lambda: Mlx('mlx-community/chatterbox-fp16', lang_code='pt'), [None]),
    'voxcpm': (lambda: Mlx('mlx-community/VoxCPM2-8bit'), [None]),
    'omnivoice': (lambda: Mlx('mlx-community/OmniVoice-bf16', lang_code='pt'), [None]),
}


def ancoras(texts, metrics):
    old = {(m['voice'], m['text']): m for m in json.loads((HERE / 'out' / 'metrics.json').read_text())
           if m['engine'] == 'kokoro'}
    for voice in ('pf_dora', 'pm_alex'):
        for t in texts:
            shutil.copy(HERE / 'out' / 'raw' / f'kokoro__{voice}__{t["id"]}.wav', RAW)
            metrics.append(old[(voice, t['id'])])


def main():
    texts = [t for t in json.loads((HERE / 'texts.json').read_text()) if t['lang'] == 'pt-BR']
    RAW.mkdir(parents=True, exist_ok=True)
    path = OUT / 'metrics.json'
    names = sys.argv[1:]
    metrics = [m for m in (json.loads(path.read_text()) if path.exists() else []) if m['engine'] not in names]
    for name in names:
        if name == 'ancoras':
            ancoras(texts, metrics)
            continue
        make, voices = ENGINES[name]
        t0 = time.perf_counter()
        engine = make()
        print(f'{name}: carregado em {time.perf_counter() - t0:.1f}s', flush=True)
        for voice in voices:
            engine.synth('Aquecendo o motor.', voice)  # fora da medição
            for t in texts:
                t0 = time.perf_counter()
                audio, sr = engine.synth(t['text'], voice)
                synth_s = time.perf_counter() - t0
                audio_s = len(audio) / sr
                sf.write(RAW / f'{name}__{voice or "padrao"}__{t["id"]}.wav', audio, sr, subtype='PCM_16')
                metrics.append({'engine': name, 'voice': voice or 'padrao', 'text': t['id'],
                                'synth_s': round(synth_s, 3), 'audio_s': round(audio_s, 2),
                                'rtf': round(synth_s / audio_s, 3), 'model_mb': SIZE_MB[name]})
                print(f'  {voice or "padrao":10} {t["id"]}  {audio_s:5.1f}s de áudio  RTF {synth_s / audio_s:.3f}',
                      flush=True)
        path.write_text(json.dumps(metrics, indent=2, ensure_ascii=False))
    path.write_text(json.dumps(metrics, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
