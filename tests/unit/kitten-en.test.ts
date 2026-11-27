// O inglês do Kitten com o espeak de verdade e os dados que vão na extensão: os mesmos fonemas ouvidos na banca 15.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createEspeakTie } from '../../lib/neural/espeak';
import { americanEspeak } from '../../lib/neural/kitten-en';
import { phonemize } from '../../lib/neural/kitten';

describe('Kitten em inglês', () => {
  it('o espeak en-us do pacote sai nos símbolos do misaki, com a pontuação', async () => {
    const { files } = JSON.parse(readFileSync('lib/neural/kitten-espeak/manifest.json', 'utf8'));
    const data = new Uint8Array(readFileSync('lib/neural/kitten-espeak/data.data'));
    const tie = await createEspeakTie('node_modules/espeak-phonemizer/dist/wasm/espeak-ng.wasm', { files, data }, 'en-us');
    expect(phonemize('Before you deploy, run the test suite and check the CI logs.', americanEspeak(tie))).toEqual([
      'bᵻfˌɔɹ ju dᵻplˈY, ɹˈʌn ðə tˈɛst swˈit ænd ʧˈɛk ðə sˌiˈI lˈɔɡz.',
    ]);
  });
});
