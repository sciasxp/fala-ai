import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { castDoubleToFloat } from '../../lib/neural/onnx-cast';

// Protobuf mínimo: varint, campo varint e campo com tamanho.
const varint = (n: number): number[] => (n < 128 ? [n] : [(n % 128) | 128, ...varint(Math.floor(n / 128))]);
const int = (id: number, v: number) => [...varint(id * 8), ...varint(v)];
const msg = (id: number, body: number[]) => [...varint(id * 8 + 2), ...varint(body.length), ...body];
const str = (id: number, s: string) => msg(id, [...new TextEncoder().encode(s)]);
const node = (op: string, attr: string, value: number) =>
  msg(1, [...str(1, 'x'.repeat(200)), ...str(4, op), ...msg(5, [...str(1, attr), ...int(3, value), ...int(20, 2)])]);
/** `value_info`: nome e tipo de tensor com `elem_type`. */
const info = (elem: number) => msg(13, [...str(1, 'v'), ...msg(2, msg(1, [...int(1, elem), ...msg(2, [])]))]);
const model = (...nodes: number[][]) => new Uint8Array([...int(1, 8), ...msg(7, nodes.flat())]);

describe('castDoubleToFloat', () => {
  it('troca só o `to` DOUBLE dos Cast, numa cópia', () => {
    const before = model(node('Cast', 'to', 11), node('Cast', 'to', 7), node('Other', 'to', 11), node('Cast', 'saturate', 11));
    const original = [...before];
    expect([...castDoubleToFloat(before)]).toEqual([...model(node('Cast', 'to', 1), node('Cast', 'to', 7), node('Other', 'to', 11), node('Cast', 'saturate', 11))]);
    expect([...before]).toEqual(original);
  });

  it('troca o tipo DOUBLE declarado no value_info', () => {
    expect([...castDoubleToFloat(model(info(11), info(7)))]).toEqual([...model(info(1), info(7))]);
  });

  it('recusa um arquivo cortado', () => {
    expect(() => castDoubleToFloat(model(node('Cast', 'to', 11)).subarray(0, 40))).toThrow('ONNX');
  });

  const KITTEN = 'bench/models/kitten-mini/kitten_tts_2_mini_int4.onnx';
  it.skipIf(!existsSync(KITTEN))('no Kitten int4, só troca DOUBLE por FLOAT: o Cast antes do CumSum e os tipos dele', () => {
    const before = readFileSync(KITTEN);
    const after = castDoubleToFloat(before);
    expect(after.length).toBe(before.length);
    const changed: [number, number][] = [];
    for (let i = 0; i < after.length; i++) if (after[i] !== before[i]) changed.push([before[i]!, after[i]!]);
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.length).toBeLessThan(5);
    expect(changed).toEqual(changed.map(() => [11, 1]));
  });
});
