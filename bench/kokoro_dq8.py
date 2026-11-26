# Fase 13: o Kokoro int8 só nos pesos (DequantizeLinear por canal), que o WebGPU roda; o q8 publicado não (ConvInteger).
# Parte do onnx/model.onnx (fp32) do repositório onnx-community do catálogo. Precisa de numpy e onnx:
# python kokoro_dq8.py model.onnx models/kokoro-web/model_dq8.onnx
import sys, numpy as np, onnx
from onnx import numpy_helper, helper
m = onnx.load(sys.argv[1]); g = m.graph
inits = {t.name: t for t in g.initializer}
new_nodes, done = [], 0
for name, t in list(inits.items()):
    a = numpy_helper.to_array(t)
    if t.data_type != onnx.TensorProto.FLOAT or a.size < 4096 or a.ndim < 2: continue
    users = [n for n in g.node if name in n.input]
    if not users: continue
    # eixo dos canais de saída: 0 em Conv/Gemm/LSTM-like; o último em MatMul
    axis = a.ndim - 1 if users[0].op_type == 'MatMul' else (1 if users[0].op_type in ('LSTM','ConvTranspose') else 0)
    red = tuple(i for i in range(a.ndim) if i != axis)
    scale = np.abs(a).max(axis=red) / 127.0; scale[scale == 0] = 1.0
    shape = [1]*a.ndim; shape[axis] = -1
    q = np.clip(np.round(a / scale.reshape(shape)), -127, 127).astype(np.int8)
    g.initializer.remove(t)
    g.initializer.extend([numpy_helper.from_array(q, name+'_q'),
        numpy_helper.from_array(scale.astype(np.float32), name+'_s'),
        numpy_helper.from_array(np.zeros(scale.shape, np.int8), name+'_z')])
    new_nodes.append(helper.make_node('DequantizeLinear', [name+'_q', name+'_s', name+'_z'], [name], axis=axis, name=name+'_dq'))
    done += 1
nodes = list(g.node); del g.node[:]; g.node.extend(new_nodes + nodes)
for op in m.opset_import:
    if op.domain in ('', 'ai.onnx') and op.version < 13: raise SystemExit(f'opset {op.version}')
onnx.save(m, sys.argv[2]); import os; print(done, 'tensores;', round(os.path.getsize(sys.argv[2])/1e6,1), 'MB')
