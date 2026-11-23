// Leitor mínimo de .npz (o voices_pt.npz do Kitten): um zip sem compressão (np.savez) de arrays .npy float32. Cada
// entrada vira um Float32Array com o nome do arquivo sem ".npy". Não lê zip comprimido nem outros tipos de array.

const LOCAL_HEADER = 0x04034b50;
const NPY_MAGIC = '\x93NUMPY';

/** Dados de um .npy float32 little-endian, em C order (a forma não é conferida aqui). */
function npy(bytes: Uint8Array, name: string): Float32Array {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 6)) !== NPY_MAGIC) throw new Error(`${name}: não é .npy`);
  const major = bytes[6]!;
  const headerLength = major === 1 ? dv.getUint16(8, true) : dv.getUint32(8, true);
  const start = (major === 1 ? 10 : 12) + headerLength;
  const header = new TextDecoder().decode(bytes.subarray(start - headerLength, start));
  if (!header.includes("'<f4'") || header.includes("'fortran_order': True")) throw new Error(`${name}: esperado float32 em C order`);
  if ((bytes.length - start) % 4) throw new Error(`${name}: tamanho não é múltiplo de 4`);
  // Cópia: o início dos dados quase nunca cai num múltiplo de 4 do arquivo.
  return new Float32Array(bytes.slice(start).buffer);
}

export function readNpz(bytes: Uint8Array): Record<string, Float32Array> {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Record<string, Float32Array> = {};
  for (let at = 0; at + 30 <= bytes.length && dv.getUint32(at, true) === LOCAL_HEADER;) {
    const method = dv.getUint16(at + 8, true);
    const size = dv.getUint32(at + 18, true);
    const nameLength = dv.getUint16(at + 26, true);
    const extraLength = dv.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = at + 30 + nameLength + extraLength;
    if (method !== 0) throw new Error(`${name}: o .npz está comprimido`);
    if (data + size > bytes.length) throw new Error(`${name}: arquivo cortado`);
    out[name.replace(/\.npy$/, '')] = npy(bytes.subarray(data, data + size), name);
    at = data + size;
  }
  if (!Object.keys(out).length) throw new Error('.npz vazio ou inválido');
  return out;
}
