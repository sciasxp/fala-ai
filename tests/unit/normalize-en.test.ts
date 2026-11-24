import { getPhonemes, initialize, setVoice } from 'espeak-phonemizer';
import { beforeAll, describe, expect, it } from 'vitest';
import { prepare } from '../../lib/neural/kokoro';
import { normalizeEnUS } from '../../lib/neural/normalize-en';

describe('normalizeEnUS', () => {
  it.each([
    ['a $2.5 million plan', 'a 2.5 million dollars plan'],
    ['costs $5.', 'costs 5 dollars.'],
    ['only $1 left', 'only 1 dollar left'],
    ['$1.99 each', '1 dollar and 99 cents each'],
    ['$0.99', '99 cents'],
    ['$2.5', '2 dollars and 50 cents'],
    ['$1,250 total', '1,250 dollars total'],
    ['€30', '30 euros'],
    ['£4.50', '4 pounds and 50 pence'],
    ['$3bn deal', '3 billion dollars deal'],
    ['$40M round', '40 million dollars round'],
    ['US$ 7', '7 dollars'],
  ])('dinheiro: "%s" → "%s"', (from, to) => expect(normalizeEnUS(from)).toBe(to));

  it('o "$" que sobra no fim (a palavra que o motor fonemiza sozinha) fica mudo', () => {
    expect(normalizeEnUS('a $')).toBe('a ');
    expect(normalizeEnUS('a $ ')).toBe('a ');
  });

  it.each([
    ['Dr. Patel said', 'Doctor Patel said'],
    ['Mr. Smith and Mrs. Smith', 'Mister Smith and Missus Smith'],
    ['Ms. Lee', 'Miz Lee'],
    ['Mt. Everest', 'Mount Everest'],
    ['Lt. Dan', 'Lieutenant Dan'],
    ['on Sept. 3', 'on September 3'],
    ['St. Louis', 'Saint Louis'],
    ['on Main St.', 'on Main Street.'],
    ['No. 7', 'number 7'],
    ['#1 hit', 'number 1 hit'],
    ['cats, dogs, etc.', 'cats, dogs, et cetera.'],
    ['fruit, e.g. apples', 'fruit, for example apples'],
    ['i.e., none', 'that is, none'],
    ['Ali vs. Frazier', 'Ali versus Frazier'],
  ])('abreviação: "%s" → "%s"', (from, to) => expect(normalizeEnUS(from)).toBe(to));

  it.each([
    ['the 1990s', 'the 19 nineties'],
    ["the '80s", 'the eighties'],
    ['the 1800s', 'the 18 hundreds'],
    ['the 2000s', 'the 2 thousands'],
    ['in 1999', 'in 19 99'],
    ['since 1905', 'since 19 oh 5'],
    ['by 1900', 'by 19 hundred'],
    ['July 20, 1969', 'July 20, 19 69'],
    ['In 1492 Columbus', 'In 14 92 Columbus'],
  ])('anos: "%s" → "%s"', (from, to) => expect(normalizeEnUS(from)).toBe(to));

  it.each([
    'He is a Dr.', 'the dr. said', 'in 2024', 'in 2008', '1500 people', 'in 1999.5', 'Ms', 'Jan', 'a #hashtag',
    'Dr Who', 'version 1.2', 'St', 'the Stone', 'in 1,999',
  ])('não mexe em "%s"', (text) => expect(normalizeEnUS(text)).toBe(text));
});

describe('normalizeEnUS no caminho do Kokoro', () => {
  beforeAll(async () => {
    await initialize();
    await setVoice('en-us');
  });
  const phonemize = (t: string) => getPhonemes(normalizeEnUS(t));
  const said = (t: string) => phonemize(t).map((c) => c.phonemes).join(' ');

  it('"$2.5 million" sai como "two point five million dollars", e cada palavra tem o seu instante', () => {
    expect(said('a $2.5 million plan')).toMatch(/fˈaɪv mˈɪliən dˈɑːlɚz/);
    const text = 'Dr. Patel unveiled a $2.5 million plan in 1999.';
    const [chunk, ...rest] = prepare(text, 'en-US', phonemize);
    expect(rest).toEqual([]);
    expect(chunk!.words.map((w) => text.slice(w.charIndex, w.charIndex + w.length))).toEqual([
      'Dr', 'Patel', 'unveiled', 'a', '2.5', 'million', 'plan', 'in', '1999',
    ]);
    const starts = chunk!.words.map((w) => w.token);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    expect(new Set(starts).size).toBe(starts.length);
  });

  it('"Dr." não vira fim de frase', () => {
    expect(phonemize('Dr. Patel said').map((c) => c.terminator)).not.toContain('.');
  });
});
