"""Exporta o gepard 1.0 para ONNX e confere contra o PyTorch.

Grafos (em models/gepard-onnx/):
  step.onnx        backbone Qwen3.5 com cache KV: inputs_embeds [1,S,1024] + past_k/past_v [14,1,2,P,256]
                   → logits das 32 cabeças [1,216], stop [1], present_k/present_v [14,1,2,P+S,256]
  text_embed.onnx  ids de texto → embeddings (a tabela de 248k tokens fica fora do passo)
  audio_embed.onnx quadro [1,32] → embedding [1,1,1024]
  codec_decode.onnx códigos [1,32,T] → áudio 22,05 kHz
  prefix.npy       os 8 tokens de voz da referência (out/r10/ref.wav): a voz vira um arquivo, sem o compressor
Uso, dentro de bench/:
  PYTHONPATH=models/gepard-inference .venv-gepard/bin/python gepard_onnx.py export
  PYTHONPATH=models/gepard-inference .venv-gepard/bin/python gepard_onnx.py check [fp16]
  .venv-gepard/bin/python gepard_onnx.py fp16    # <grafo>.fp16.onnx, entradas e saídas continuam fp32
  PYTHONPATH=models/gepard-inference .venv-gepard/bin/python gepard_onnx.py pack
      monta models/gepard-hf/, a pasta do repositório do Hugging Face que a extensão baixa
  PYTHONPATH=models/gepard-inference .venv-gepard/bin/python gepard_onnx.py voice <gravação.wav> <nome>
      a voz da gravação (8 a 15 s de fala) em models/gepard-hf/voices/<nome>.bin: 8 × 1024 float32
"""

import sys
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn as nn

HERE = Path(__file__).resolve().parent
DST = HERE / 'models' / 'gepard-onnx'
REF_WAV = HERE / 'out' / 'r10' / 'ref.wav'
GEPARD_DIR = HERE / 'models' / 'gepard-inference'
TEMPERATURE, STOP = 0.3, 0.5  # os padrões do config.yaml (sem CFG, sem top-k, sem penalidade)
CHUNK = 64  # quadros por pedaço do codec de T fixo (3 s)
HF = HERE / 'models' / 'gepard-hf'
CHECKPOINT = 'nineninesix/gepard-1.0'


def load():
    from gepard_inference.session import GepardSession
    s = GepardSession.from_config(GEPARD_DIR / 'config.yaml', device='cpu')
    s.runner.model.float()
    return s


def _norm_fp16_safe(self, x):
    # Mesma conta do Qwen3_5RMSNorm, com x dividido pelo próprio máximo: em fp16 o x² estoura (inf) a partir de
    # |x| = 256 e uma variância pequena vira subnormal, que o WebGPU zera (rsqrt(0) = inf). Com x/max a média fica em
    # [1/1024, 1]. A CPU sobe para fp32 no ReduceMean e esconde os dois problemas.
    m = x.abs().amax(-1, keepdim=True).clamp(min=1e-4)
    return x * torch.rsqrt((x / m).pow(2).mean(-1, keepdim=True) + self.eps / (m * m)) / m


class Step(nn.Module):
    def __init__(self, gm):
        super().__init__()
        self.gm = gm
        from transformers.models.qwen3_5.modeling_qwen3_5 import Qwen3_5RMSNorm
        Qwen3_5RMSNorm._norm = _norm_fp16_safe

    def forward(self, inputs_embeds, past_k, past_v):
        from gepard_inference.runner import FullAttnCache
        cfg = self.gm.model.config
        cache = FullAttnCache(cfg)
        for i in range(cfg.num_hidden_layers):
            cache.key_cache[i], cache.value_cache[i] = past_k[i], past_v[i]
        P, S = past_k.shape[3], inputs_embeds.shape[1]
        pos = torch.arange(S).unsqueeze(0) + P
        # Máscara causal 4D explícita: sem ela o export fixa o is_causal do exemplo (S>1) e o passo com cache (S=1)
        # só enxerga a primeira posição. A máscara de atenção linear não se aplica (só há full_attention) e o teste
        # dela depende de dados, o que trava o torch.export.
        self.gm.model._update_linear_attn_mask = lambda *a: None
        keys = torch.arange(P + S)[None, :]
        mask = torch.where(keys <= pos[0][:, None], 0.0, float('-inf'))[None, None]
        out = self.gm.model(inputs_embeds=inputs_embeds, attention_mask=mask, position_ids=pos,
                            cache_position=pos[0], past_key_values=cache, use_cache=True)
        h = out.last_hidden_state[:, -1]
        logits = torch.cat([head(h) for head in self.gm.codebook_heads], dim=-1)
        stop = self.gm.stop_head(h)[:, 0]
        c = out.past_key_values
        return logits, stop, torch.stack(c.key_cache), torch.stack(c.value_cache)


class TextEmbed(nn.Module):
    def __init__(self, gm):
        super().__init__()
        self.emb = gm.model.embed_tokens

    def forward(self, ids):
        return self.emb(ids)


class AudioEmbed(nn.Module):
    def __init__(self, gm):
        super().__init__()
        self.gm = gm

    def forward(self, frame):
        return self.gm._embed_audio([frame[:, i] for i in range(frame.shape[1])]).unsqueeze(1)


class PolyConvT(nn.Module):
    """ConvTranspose1d (kernel = m × stride, sem padding) refeito como Conv1d agrupado + intercalação das fases.
    O ConvTranspose agrupado sai errado no WebGPU do ORT; o Conv agrupado não.
    y[j·s + r] = Σ_q x[j − q] · w[r + q·s], q < m."""

    def __init__(self, ct):
        super().__init__()
        s, K, G = ct.stride[0], ct.kernel_size[0], ct.groups
        assert K % s == 0 and ct.padding[0] == 0 and ct.output_padding[0] == 0 and ct.dilation[0] == 1
        m = K // s
        w = ct.weight.detach()                      # [Cin, Cout/G, K]
        cin, cout_g = w.shape[0], w.shape[1]
        cin_g = cin // G
        cout = cout_g * G
        wc = torch.empty(cout * s, cin_g, m)
        for g in range(G):
            for ol in range(cout_g):
                o = g * cout_g + ol
                for r in range(s):
                    for p in range(m):
                        wc[o * s + r, :, p] = w[g * cin_g:(g + 1) * cin_g, ol, r + (m - 1 - p) * s]
        self.conv = nn.Conv1d(cin, cout * s, m, groups=G, padding=m - 1,
                              bias=ct.bias is not None)
        self.conv.weight.data = wc
        if ct.bias is not None:
            self.conv.bias.data = ct.bias.detach().repeat_interleave(s)
        self.s, self.cout = s, cout

    def forward(self, x):
        y = self.conv(x)                            # [B, Cout·s, L + m − 1]
        B, _, J = y.shape
        return y.view(B, self.cout, self.s, J).transpose(2, 3).reshape(B, self.cout, J * self.s)


def replace_convt(module):
    for name, child in module.named_children():
        if isinstance(child, nn.ConvTranspose1d):
            setattr(module, name, PolyConvT(child))
        else:
            replace_convt(child)


class CodecDecode(nn.Module):
    def __init__(self, codec):
        super().__init__()
        self.codec = codec
        # Weight norm vira peso fixo: senão o grafo recalcula a norma (ReduceL2) a cada execução.
        from torch.nn.utils import parametrize
        for m in codec.modules():
            if parametrize.is_parametrized(m, 'weight'):
                parametrize.remove_parametrizations(m, 'weight')
            elif hasattr(m, 'weight_g'):
                torch.nn.utils.remove_weight_norm(m)
        replace_convt(codec)

    def forward(self, codes):
        return self.codec.decode_from_codes(codes, torch.tensor([codes.shape[-1]]))[0]


def export(s):
    DST.mkdir(parents=True, exist_ok=True)
    gm = s.runner.model
    L, H, D = 14, 2, 256
    past_k, past_v = torch.randn(L, 1, H, 5, D), torch.randn(L, 1, H, 5, D)  # distintos: o export funde entradas iguais
    P, S = torch.export.Dim('P', min=0, max=4096), torch.export.Dim('S', min=1, max=1024)
    jobs = [
        ('step', Step(gm), (torch.randn(1, 3, 1024), past_k, past_v),
         ['inputs_embeds', 'past_k', 'past_v'], ['logits', 'stop', 'present_k', 'present_v'],
         {'inputs_embeds': {1: S}, 'past_k': {3: P}, 'past_v': {3: P}}),
        ('text_embed', TextEmbed(gm), (torch.tensor([[1, 2, 3]]),), ['ids'], ['embeds'],
         {'ids': {1: torch.export.Dim('N', min=1, max=4096)}}),
        ('audio_embed', AudioEmbed(gm), (torch.zeros(1, 32, dtype=torch.long),), ['frame'], ['embed'], None),
        ('codec_decode', CodecDecode(s.player.codec.float()), (torch.zeros(1, 32, 20, dtype=torch.long),),
         ['codes'], ['audio'], {'codes': {2: torch.export.Dim('T', min=2, max=4096)}}),
    ]
    # Codec com T fixo: com T dinâmico as contas de shape em int64 estouram no WebGPU (Expand com shape INT64_MAX).
    # Pedaços de CHUNK quadros também servem para decodificar em paralelo, em outros workers.
    jobs.append((f'codec_decode_t{CHUNK}', CodecDecode(s.player.codec.float()),
                 (torch.zeros(1, 32, CHUNK, dtype=torch.long),), ['codes'], ['audio'], None))
    for name, mod, args, ins, outs, dyn in jobs:
        if len(sys.argv) > 2 and name not in sys.argv[2:]:
            continue
        t0 = time.perf_counter()
        mod.eval()
        with torch.no_grad():
            torch.onnx.export(mod, args, DST / f'{name}.onnx', input_names=ins, output_names=outs,
                              dynamic_shapes=dyn and tuple(dyn.get(n) for n in ins), dynamo=True,
                              external_data=True, opset_version=18)
        print(f'{name}: exportado em {time.perf_counter() - t0:.0f}s', flush=True)
    ref = s._reference(str(REF_WAV))
    prefix = gm.ref_compressor(ref, torch.ones(ref.shape[:2], dtype=torch.bool))[0]
    np.save(DST / 'prefix.npy', prefix.detach().numpy().astype(np.float32))
    print('prefix.npy', tuple(prefix.shape))


GRAPHS = ('step', 'text_embed', 'audio_embed', 'codec_decode', f'codec_decode_t{CHUNK}')


def fp16():
    """Mesmo método do omnivoice_fp16.py: inferência de shapes pelo arquivo, tudo em fp16 com os Cast para float
    (o RMSNorm) trocados por fp16, entradas e saídas mantidas em fp32."""
    import onnx
    from onnxconverter_common import float16
    for name in [g for g in GRAPHS if len(sys.argv) < 3 or g in sys.argv[2:]]:
        src, dst = DST / f'{name}.onnx', DST / f'{name}.fp16.onnx'
        inferred = DST / f'{name}.shapes.onnx'
        onnx.shape_inference.infer_shapes_path(str(src), str(inferred))
        m = float16.convert_float_to_float16(onnx.load(inferred), keep_io_types=True, disable_shape_infer=True)
        inferred.unlink()
        io = {v.name for v in [*m.graph.input, *m.graph.output]}
        for n in m.graph.node:
            if n.op_type == 'Cast' and not (set(n.output) & io):
                for a in n.attribute:
                    if a.name == 'to' and a.i == onnx.TensorProto.FLOAT:
                        a.i = onnx.TensorProto.FLOAT16
        m.graph.ClearField('value_info')
        for f in (dst, DST / f'{dst.name}.data'):  # o onnx.save acrescenta a um .data que já existe
            f.unlink(missing_ok=True)
        onnx.save(m, dst, save_as_external_data=True, all_tensors_to_one_file=True, location=dst.name + '.data')
        print(f'{dst.name}: {sum(f.stat().st_size for f in DST.glob(dst.name + "*")) / 2**20:.0f} MB', flush=True)


def int8():
    """Passo com quantização dinâmica int8 dos MatMul (como os q8 do transformers.js), para o WASM do WebKit: no
    WebGPU do WebKit o passo fp16 leva ~40 ms/quadro, perto do limite do tempo real."""
    from onnxruntime.quantization import QuantType, quantize_dynamic
    src, dst = DST / 'step.onnx', DST / 'step.int8.onnx'
    for f in (dst, DST / f'{dst.name}.data'):
        f.unlink(missing_ok=True)
    quantize_dynamic(src, dst, weight_type=QuantType.QInt8, per_channel=True, op_types_to_quantize=['MatMul'],
                     use_external_data_format=True, extra_options={'MatMulConstBOnly': True})
    print(f'{dst.name}: {sum(f.stat().st_size for f in DST.glob(dst.name + "*")) / 2**20:.0f} MB', flush=True)


def nbits(bits=8):
    """Passo com pesos de `bits` bits só nos MatMul (MatMulNBits, conta em fp32): o int8 dinâmico ficou mais lento que o
    fp32 no WASM do WebKit (36 contra 18,7 ms/quadro)."""
    import onnx
    from onnxruntime.quantization.matmul_nbits_quantizer import DefaultWeightOnlyQuantConfig, MatMulNBitsQuantizer
    src, dst = DST / 'step.onnx', DST / f'step.q{bits}.onnx'
    for f in (dst, DST / f'{dst.name}.data'):
        f.unlink(missing_ok=True)
    cfg = DefaultWeightOnlyQuantConfig(block_size=32, is_symmetric=True, bits=bits)
    q = MatMulNBitsQuantizer(onnx.load(src), algo_config=cfg)
    q.process()
    q.model.save_model_to_file(str(dst), use_external_data_format=True)
    print(f'{dst.name}: {sum(f.stat().st_size for f in DST.glob(dst.name + "*")) / 2**20:.0f} MB', flush=True)


class OrtGepard:
    """O laço do GepardRunner (sem CFG) em numpy sobre os grafos ONNX."""

    def __init__(self, s, suffix=''):
        import onnxruntime as ort
        o = ort.SessionOptions()
        # O int8 só existe para o passo: os outros grafos ficam em fp32.
        has = lambda n: (DST / f'{n}{suffix}.onnx').exists()
        sess = lambda n: ort.InferenceSession(DST / f'{n}{suffix if has(n) else ""}.onnx', o, providers=['CPUExecutionProvider'])
        self.step, self.text, self.audio = sess('step'), sess('text_embed'), sess('audio_embed')
        self.dec = sess('codec_decode')
        self.prefix = np.load(DST / 'prefix.npy')
        self.s = s
        self.vocab = s.runner.model.vocab_sizes

    def synth(self, text, rng, max_frames=2000):
        r = self.s.runner
        ids = r.repeater.expand(r.tokenizer.encode(text, add_special_tokens=False))
        x = np.concatenate([self.prefix, self.text.run(None, {'ids': np.array([ids], np.int64)})[0]], axis=1)
        k = v = np.zeros((14, 1, 2, 0, 256), np.float32)
        frames = []
        for _ in range(max_frames):
            logits, stop, k, v = self.step.run(None, {'inputs_embeds': x, 'past_k': k, 'past_v': v})
            if frames and 1 / (1 + np.exp(-stop[0])) > STOP:
                break
            frame, o = [], 0
            for n in self.vocab:
                z = logits[0, o:o + n] / TEMPERATURE
                p = np.exp(z - z.max())
                frame.append(rng.choice(n, p=p / p.sum()))
                o += n
            frames.append(frame)
            x = self.audio.run(None, {'frame': np.array([frame], np.int64)})[0]
        codes = np.array(frames, np.int64).T[None]
        return self.dec.run(None, {'codes': codes})[0].reshape(-1), len(frames)


def check(s):
    import onnxruntime as ort
    import soundfile as sf
    gm = s.runner.model
    suffix = next((f'.{t}' for t in ('fp16', 'int8', 'q8', 'q4') if t in sys.argv[2:]), '')
    sess = ort.InferenceSession(DST / f'step{suffix}.onnx', providers=['CPUExecutionProvider'])
    x = torch.randn(1, 12, 1024) * 0.05
    z = torch.zeros(14, 1, 2, 0, 256)
    with torch.no_grad():
        ref = Step(gm)(x, z, z)
        ref2 = Step(gm)(x[:, :1], ref[2], ref[3])
    got = sess.run(None, {'inputs_embeds': x.numpy(), 'past_k': z.numpy(), 'past_v': z.numpy()})
    got2 = sess.run(None, {'inputs_embeds': x[:, :1].numpy(), 'past_k': got[2], 'past_v': got[3]})
    for tag, a, b in [('prefill', got, ref), ('passo com cache', got2, ref2)]:
        print(f'{tag}: logits Δmax {np.abs(a[0] - b[0].numpy()).max():.2e}, kv Δmax {np.abs(a[2] - b[2].numpy()).max():.2e}')
    g = OrtGepard(s, suffix)
    text = 'O Banco Central manteve a taxa de juros em dez vírgula setenta e cinco por cento.'
    t0 = time.perf_counter()
    audio, n = g.synth(text, np.random.default_rng(0))
    dt = time.perf_counter() - t0
    out = HERE / 'out' / 'r10' / f'gepard_onnx_check{suffix}.wav'
    sf.write(out, audio, 22050)
    print(f'ONNX ponta a ponta: {n} quadros, {len(audio) / 22050:.1f}s de áudio, RTF (CPU) {dt / (len(audio) / 22050):.2f} → {out}')


def pack(s):
    """A pasta do repositório: os grafos fp16 que a extensão usa, a tabela de embeddings de texto em fp16 cru (a
    extensão lê as linhas direto, sem sessão ONNX), o tokenizador, a configuração e as licenças."""
    import json
    import shutil
    from huggingface_hub import hf_hub_download
    from gepard_inference.configuration import load_gepard_config
    HF.mkdir(parents=True, exist_ok=True)
    for name in ('step', 'audio_embed', f'codec_decode_t{CHUNK}'):
        for f in (f'{name}.fp16.onnx', f'{name}.fp16.onnx.data'):
            shutil.copyfile(DST / f, HF / f)
    emb = s.runner.model.model.embed_tokens.weight.detach().to(torch.float16).numpy()
    emb.tofile(HF / 'embed_tokens.f16.bin')
    for f in ('tokenizer.json', 'tokenizer_config.json', 'LICENSE'):
        shutil.copyfile(hf_hub_download(CHECKPOINT, f), HF / f)
    shutil.copyfile(GEPARD_DIR / 'NOTICE', HF / 'NOTICE.gepard')
    cfg = load_gepard_config(CHECKPOINT)
    rep = dict(cfg.text_repetition)
    (HF / 'gepard.json').write_text(json.dumps({
        'special_tokens': dict(cfg.special_tokens),
        'vocab_sizes': list(dict(cfg.audio_heads).values()),
        'text_repetition': {k: rep[k] for k in ('enabled', 'target_text_tokens', 'apply_below', 'max_repeats')},
        'hidden_size': emb.shape[1], 'vocab_size': emb.shape[0], 'layers': 14, 'kv_heads': 2, 'head_dim': 256,
        'sample_rate': 22050, 'hop': 1024, 'codec_chunk': CHUNK, 'codec_context': 24,
        'temperature': TEMPERATURE, 'stop_threshold': STOP, 'voice_tokens': 8,
    }, indent=2))
    (HF / 'NOTICE').write_text(
        'Licensed by NVIDIA Corporation under the NVIDIA Open Model License\n'
        '(codec_decode_t64.fp16.onnx: decoder of nvidia/nemo-nano-codec-22khz-1.89kbps-21.5fps, converted to ONNX;\n'
        'see NVIDIA-Open-Model-License.pdf)\n')
    print('pack:', HF)
    for f in sorted(HF.rglob('*')):
        if f.is_file():
            print(f'  {f.relative_to(HF)}  {f.stat().st_size}')


def voice(s, wav, name):
    """Os 8 vetores de voz do compressor de referência para uma gravação (a mesma conta de prefix.npy)."""
    gm = s.runner.model
    ref = s._reference(str(Path(wav).resolve()))
    with torch.no_grad():
        prefix = gm.ref_compressor(ref, torch.ones(ref.shape[:2], dtype=torch.bool))[0]
    out = HF / 'voices' / f'{name}.bin'
    out.parent.mkdir(parents=True, exist_ok=True)
    prefix.numpy().astype('<f4').tofile(out)
    print(f'voz {name}: {tuple(prefix.shape)} → {out} ({out.stat().st_size} bytes)')


def main():
    if sys.argv[1] == 'int8':
        return int8()
    if sys.argv[1] == 'nbits':
        return nbits(int(sys.argv[2]) if len(sys.argv) > 2 else 8)
    if sys.argv[1] == 'fp16':
        return fp16()
    s = load()
    if sys.argv[1] == 'voice':
        return voice(s, sys.argv[2], sys.argv[3])
    {'export': export, 'check': check, 'pack': pack}[sys.argv[1]](s)


if __name__ == '__main__':
    main()
