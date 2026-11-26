// O WebGPU do ONNX Runtime não tem DOUBLE: o Kitten faz um Cast para DOUBLE antes do CumSum das durações e a sessão não
// abre (fase 13). Aqui o arquivo ONNX é percorrido (protobuf) e o `to` desses Cast vira FLOAT, assim como os tipos
// DOUBLE declarados no `value_info` (sem isso o ORT acusa a divergência), um byte por troca. Sem DOUBLE vindo de um
// Cast, não sobra DOUBLE no grafo do Kitten. Só o grafo principal: ele não tem subgrafos. Campos: os do onnx.proto.

const FLOAT = 1;
const DOUBLE = 11;
const MODEL_GRAPH = 7;
const GRAPH_NODE = 1;
const NODE_OP_TYPE = 4;
const NODE_ATTRIBUTE = 5;
const ATTRIBUTE_NAME = 1;
const ATTRIBUTE_I = 3;
const GRAPH_VALUE_INFO = 13;
const VALUE_INFO_TYPE = 2;
const TYPE_TENSOR = 1;
const TENSOR_ELEM_TYPE = 1;

/** Um campo: o número e onde está o valor (num varint, os bytes dele; num campo com tamanho, o conteúdo). */
interface Field { id: number; start: number; end: number }

/** Os campos de uma mensagem protobuf entre `from` e `to`. */
function* fields(b: Uint8Array, from: number, to: number): Generator<Field> {
  let at = from;
  const varint = () => {
    let value = 0;
    let scale = 1;
    let byte: number;
    do {
      if (at >= to) throw new Error('ONNX truncado');
      byte = b[at++]!;
      value += (byte & 0x7f) * scale;
      scale *= 128;
    } while (byte & 0x80);
    return value;
  };
  while (at < to) {
    const key = varint();
    const wire = key % 8;
    let start = at;
    if (wire === 0) varint();
    else if (wire === 1) at += 8;
    else if (wire === 5) at += 4;
    else if (wire === 2) {
      const length = varint();
      start = at;
      at += length;
    } else throw new Error(`ONNX: tipo de campo ${wire}`);
    if (at > to) throw new Error('ONNX truncado');
    yield { id: Math.floor(key / 8), start, end: at };
  }
}

const text = new TextDecoder();

/** Cópia do modelo com todo `Cast` para DOUBLE, e todo `value_info` DOUBLE, trocados por FLOAT. */
export function castDoubleToFloat(model: Uint8Array): Uint8Array {
  const out = new Uint8Array(model);
  const is = (f: Field, value: string) => f.end - f.start === value.length && text.decode(out.subarray(f.start, f.end)) === value;
  /** Os campos de número `id` dentro da mensagem. */
  const inside = (message: Field, id: number) => [...fields(out, message.start, message.end)].filter((f) => f.id === id);
  /** Um tipo (varint de um byte) que é DOUBLE vira FLOAT. */
  const retype = (f: Field) => {
    if (f.end - f.start === 1 && out[f.start] === DOUBLE) out[f.start] = FLOAT;
  };
  for (const graph of fields(out, 0, out.length)) {
    if (graph.id !== MODEL_GRAPH) continue;
    for (const entry of fields(out, graph.start, graph.end)) {
      if (entry.id === GRAPH_VALUE_INFO) {
        for (const type of inside(entry, VALUE_INFO_TYPE)) {
          for (const tensor of inside(type, TYPE_TENSOR)) inside(tensor, TENSOR_ELEM_TYPE).forEach(retype);
        }
      } else if (entry.id === GRAPH_NODE && inside(entry, NODE_OP_TYPE).some((f) => is(f, 'Cast'))) {
        for (const attribute of inside(entry, NODE_ATTRIBUTE)) {
          if (inside(attribute, ATTRIBUTE_NAME).some((f) => is(f, 'to'))) inside(attribute, ATTRIBUTE_I).forEach(retype);
        }
      }
    }
  }
  return out;
}
