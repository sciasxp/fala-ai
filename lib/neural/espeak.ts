// espeak-ng em WASM (o do espeak-phonemizer) sem o wrapper do pacote, que guarda o módulo numa variável global (uma
// instância, um conjunto de dados) e fixa o modo IPA sem tie. O Kitten precisa das duas coisas: dados de outra revisão
// do espeak, ao lado dos do Kokoro, e o tie que marca os ditongos e as africadas (a͡ɪ, t͡ʃ).

import createEspeakModule from 'espeak-phonemizer/dist/wasm/espeak-ng.mjs';

/** Arquivos do espeak-ng-data num bloco só: `files` diz onde cada um está em `data`. */
export interface EspeakData {
  files: Record<string, { offset: number; length: number }>;
  data: Uint8Array;
}

const ROOT = '/espeak-ng-data';
const AUDIO_OUTPUT_SYNCHRONOUS = 2;
const CHARS_UTF8 = 1;
/** IPA com o tie U+0361 entre os símbolos de um fonema só, como o `phonemizer` do Python pede com `tie`. */
const IPA_TIE = 0x02 | 0x80 | (0x361 << 8);

/**
 * Abre uma instância do espeak com os dados dados e a voz escolhida. Devolve a fonemização com tie, as cláusulas
 * juntas por espaço, como o `text_to_phonemes` do `phonemizer`.
 */
export async function createEspeakTie(wasm: string, { files, data }: EspeakData, voice: string): Promise<(text: string) => string> {
  const m = await createEspeakModule({ locateFile: () => wasm });
  for (const [path, { offset, length }] of Object.entries(files)) {
    const full = `${ROOT}/${path}`;
    m.FS.mkdirTree(full.slice(0, full.lastIndexOf('/')));
    m.FS.writeFile(full, data.subarray(offset, offset + length));
  }
  if ((m.cwrap('espeak_Initialize', 'number', ['number', 'number', 'string', 'number'])(AUDIO_OUTPUT_SYNCHRONOUS, 0, ROOT, 0) as number) < 0) {
    throw new Error('espeak: falha ao iniciar');
  }
  if (m.cwrap('espeak_SetVoiceByName', 'number', ['string'])(voice) !== 0) throw new Error(`espeak: voz ${voice} indisponível`);
  const toPhonemes = m.cwrap('espeak_TextToPhonemesWithTerminator', 'string', ['number', 'number', 'number', 'number']);

  return (text) => {
    const bytes = m.lengthBytesUTF8(text) + 1;
    const textPtr = m._malloc(bytes);
    const cell = m._malloc(4);
    const terminator = m._malloc(4);
    m.stringToUTF8(text, textPtr, bytes);
    m.setValue(cell, textPtr, 'i32');
    const out: string[] = [];
    try {
      while (m.getValue(cell, 'i32') !== 0) {
        const ps = toPhonemes(cell, CHARS_UTF8, IPA_TIE, terminator) as string | null;
        if (ps) out.push(ps);
      }
    } finally {
      m._free(textPtr);
      m._free(cell);
      m._free(terminator);
    }
    return out.join(' ');
  };
}
