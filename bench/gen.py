"""Banca de escuta (fase 1): gera as amostras dos motores neurais e mede a velocidade de síntese no CPU.

Uso, dentro de bench/:  .venv/bin/python gen.py
Lê texts.json e os modelos de models/. Grava out/raw/<motor>__<voz>__<texto>.wav e out/metrics.json.
O RTF (tempo de síntese ÷ duração do áudio) é medido com o onnxruntime nativo: serve para comparar os motores
entre si, não para prever o desempenho no navegador (WASM/WebGPU), que é medido no spike da fase 2.
"""

import json
import os
import time
from pathlib import Path

import numpy as np
import soundfile as sf

HERE = Path(__file__).resolve().parent
MODELS = HERE / 'models'
RAW = HERE / 'out' / 'raw'

# Por idioma, os candidatos (motor, voz). O Piper não tem voz feminina em pt-BR.
CANDIDATES = {
    'pt': [('piper', 'pt_BR-faber-medium'), ('piper', 'pt_BR-cadu-medium'), ('kokoro', 'pf_dora'),
           ('kokoro', 'pm_alex'), ('supertonic', 'F1'), ('supertonic', 'M1')],
    'es': [('piper', 'es_MX-claude-high'), ('kokoro', 'ef_dora'), ('supertonic', 'F1')],
    'en': [('piper', 'en_US-lessac-high'), ('kokoro', 'af_heart'), ('supertonic', 'F1')],
}


def dir_size(*paths: Path) -> int:
    return sum(f.stat().st_size for p in paths for f in ([p] if p.is_file() else p.rglob('*')) if f.is_file())


class Piper:
    def __init__(self):
        from piper import PiperVoice
        self.load = lambda voice: PiperVoice.load(str(MODELS / 'piper' / f'{voice}.onnx'))
        self.voices = {}

    def size(self, voice):
        return dir_size(MODELS / 'piper' / f'{voice}.onnx')

    def synth(self, text, voice, lang):
        v = self.voices.setdefault(voice, self.load(voice))
        audio = np.concatenate([c.audio_float_array for c in v.synthesize(text)])
        return audio, v.config.sample_rate


class Kokoro:
    LANG = {'pt': 'pt-br', 'es': 'es', 'en': 'en-us'}

    def __init__(self):
        from kokoro_onnx import Kokoro as K
        self.k = K(str(MODELS / 'kokoro' / 'kokoro-v1.0.onnx'), str(MODELS / 'kokoro' / 'voices-v1.0.bin'))

    def size(self, voice):
        return dir_size(MODELS / 'kokoro')

    def synth(self, text, voice, lang):
        return self.k.create(text, voice=voice, speed=1.0, lang=self.LANG[lang])


class Supertonic:
    def __init__(self):
        os.environ['SUPERTONIC_CACHE_DIR'] = str(MODELS / 'supertonic')
        from supertonic import TTS
        self.tts = TTS()  # supertonic-3
        self.styles = {}

    def size(self, voice):
        return dir_size(MODELS / 'supertonic')

    def synth(self, text, voice, lang):
        style = self.styles.setdefault(voice, self.tts.get_voice_style(voice))
        wav, _ = self.tts.synthesize(text, voice_style=style, lang=lang, speed=1.0)
        return np.asarray(wav, dtype=np.float32).squeeze(), self.tts.sample_rate


ENGINES = {'piper': Piper, 'kokoro': Kokoro, 'supertonic': Supertonic}


def main():
    texts = json.loads((HERE / 'texts.json').read_text())
    RAW.mkdir(parents=True, exist_ok=True)
    metrics = []
    for name, cls in ENGINES.items():
        t0 = time.perf_counter()
        engine = cls()
        print(f'{name}: carregado em {time.perf_counter() - t0:.1f}s')
        for lang, cands in CANDIDATES.items():
            for eng, voice in cands:
                if eng != name:
                    continue
                engine.synth('Aquecendo.' if lang == 'pt' else 'Warming up.', voice, lang)  # fora da medição
                for t in (t for t in texts if t['lang'][:2] == lang):
                    t0 = time.perf_counter()
                    audio, sr = engine.synth(t['text'], voice, lang)
                    synth_s = time.perf_counter() - t0
                    audio_s = len(audio) / sr
                    sf.write(RAW / f'{name}__{voice}__{t["id"]}.wav', audio, sr, subtype='PCM_16')
                    metrics.append({'engine': name, 'voice': voice, 'text': t['id'], 'synth_s': round(synth_s, 3),
                                    'audio_s': round(audio_s, 2), 'rtf': round(synth_s / audio_s, 3),
                                    'model_mb': round(engine.size(voice) / 2**20)})
                    print(f'  {voice:22} {t["id"]}  {audio_s:5.1f}s de áudio  RTF {synth_s / audio_s:.3f}')
    (HERE / 'out' / 'metrics.json').write_text(json.dumps(metrics, indent=2, ensure_ascii=False))


if __name__ == '__main__':
    main()
