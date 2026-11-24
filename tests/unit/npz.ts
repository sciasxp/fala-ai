// .npz de teste, montado na hora (os de verdade ficam fora do git).

/** Zip sem compressão com um .npy float32 por entrada, como o np.savez. */
export function npz(entries: Record<string, number[]>): Uint8Array {
  const parts: number[] = [];
  const u16 = (n: number) => [n & 255, n >> 8];
  const u32 = (n: number) => [...u16(n & 0xffff), ...u16(n >>> 16)];
  for (const [name, values] of Object.entries(entries)) {
    const header = `{'descr': '<f4', 'fortran_order': False, 'shape': (${values.length},), }`.padEnd(118) + '\n';
    const data = [0x93, ...Buffer.from('NUMPY'), 1, 0, ...u16(header.length), ...Buffer.from(header), ...new Uint8Array(Float32Array.from(values).buffer)];
    const file = Buffer.from(`${name}.npy`);
    parts.push(...u32(0x04034b50), ...u16(20), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...u32(data.length), ...u32(data.length),
      ...u16(file.length), ...u16(0), ...file, ...data);
  }
  return Uint8Array.from(parts);
}
