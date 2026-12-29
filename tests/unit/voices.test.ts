import { describe, expect, it } from 'vitest';
import type { VoiceInfo } from '../../lib/messages';
import { downloadBytes, MODELS, modelForLang, modelOf, NEURAL_DEFAULT, NEURAL_VOICES } from '../../lib/neural/catalog';
import { onlineVoiceName, onlineVoices } from '../../lib/online/catalog';
import { groupVoices, isQuality, pickVoice, textLang, voiceLabel } from '../../lib/voices';

const v = (voiceName: string, lang: string, word = true, remote = false): VoiceInfo => ({
  voiceName, lang, remote, eventTypes: word ? ['start', 'word', 'end'] : ['start', 'end'],
});

const voices = [
  v('Rocko (português (Brasil))', 'pt-BR'),
  v('Luciana', 'pt-BR'),
  v('Luciana (Aprimorada)', 'pt-BR'),
  v('Joana', 'pt-PT'),
  v('Google português do Brasil', 'pt-BR', false, true),
  v('Grandma (espanhol (México))', 'es-MX'),
  v('Paulina', 'es-MX'),
  v('Mónica', 'es-ES'),
  v('Samantha (Enhanced)', 'en-US'),
  v('Zarvox', 'en-US'),
  v('Bad News', 'en-US'),
  v('Amélie', 'fr-CA'),
];
const names = (g: { voices: VoiceInfo[] }[]) => g.map((x) => x.voices.map((y) => y.voiceName));

describe('voiceLabel', () => {
  it.each([
    ['Luciana (Aprimorada)', 'pt-BR', 'Luciana (Aprimorada, Brasil)'],
    ['Paulina', 'es-MX', 'Paulina (México)'],
    ['Joana', 'pt-PT', 'Joana (Portugal)'],
    ['Grandma (inglês (Estados Unidos))', 'en-US', 'Grandma (Estados Unidos)'],
    ['Alex', 'en', 'Alex'],
  ])('%s (%s) → %s', (name, lang, label) => {
    expect(voiceLabel(v(name, lang))).toBe(label);
  });

  it('marca as vozes remotas, que precisam de internet', () => {
    expect(voiceLabel(v('Google português do Brasil', 'pt-BR', false, true))).toBe('Google português do Brasil (Brasil, online)');
    expect(voiceLabel(v('Google español', 'es-ES', false, true), 'es', 'en línea')).toBe('Google español (España, en línea)');
  });
});

describe('isQuality', () => {
  it('só Premium e Aprimorada locais contam como voz de qualidade', () => {
    expect(isQuality(v('Luciana (Aprimorada)', 'pt-BR'))).toBe(true);
    expect(isQuality(v('Zoe (Premium)', 'en-US'))).toBe(true);
    expect(isQuality(v('Luciana', 'pt-BR'))).toBe(false);
    expect(isQuality(v('Remota (Premium)', 'pt-BR', true, true))).toBe(false);
  });
});

describe('groupVoices', () => {
  it('só vozes de qualidade; idioma sem nenhuma fica com a melhor voz disponível; efeitos fora', () => {
    const { primary, more } = groupVoices(voices, 'pt-BR');
    expect(primary.map((g) => g.label)).toEqual(['Português (destaca cada palavra)']);
    expect(names(primary)).toEqual([['Luciana (Aprimorada)']]);
    expect(more.map((g) => g.label)).toEqual(['Espanhol', 'Inglês']);
    expect(names(more)).toEqual([['Mónica'], ['Samantha (Enhanced)']]);
  });

  it('sem voz de qualidade no idioma: só a melhor voz, nunca a remota nem a de personagem', () => {
    const plain = [v('Google US English', 'en-US', true, true), v('Rocko (inglês (EUA))', 'en-US'), v('Samantha', 'en-US'), v('Alex', 'en-US')];
    expect(names(groupVoices(plain, 'en-US').primary)).toEqual([['Alex']]);
    expect(pickVoice(plain, 'en-US', {})).toBe('Alex');
  });

  it('página em idioma fora do produto ainda lista as vozes dele primeiro', () => {
    expect(groupVoices(voices, 'fr').primary).toEqual([{ label: 'Francês (destaca cada palavra)', voices: [voices[11]] }]);
  });

  it('a voz em uso continua no grupo do idioma dela, mesmo sem qualidade; as outras sem qualidade seguem escondidas', () => {
    const all = [...voices, ...NEURAL_VOICES];
    const inUse = (name: string) => groupVoices(all, 'pt-BR', 'pt-BR', undefined, name);
    expect(names(inUse('Luciana').primary)).toEqual([[
      'neural:kt_beatriz', 'neural:kt_camila', 'neural:kt_rafael', 'neural:kt_thiago', 'neural:pf_dora', 'neural:pm_alex',
      'Luciana (Aprimorada)', 'Luciana',
    ]]);
    expect(names(inUse('Paulina').more)[0]).toEqual(['neural:ef_dora', 'Paulina']);
  });

  it('idioma sem voz de qualidade: a voz em uso aparece junto da melhor', () => {
    const plain = [v('Rocko (inglês (EUA))', 'en-US'), v('Samantha', 'en-US'), v('Alex', 'en-US')];
    expect(names(groupVoices(plain, 'en-US', 'pt-BR', undefined, 'Samantha').primary)).toEqual([['Alex', 'Samantha']]);
  });
});

describe('pickVoice', () => {
  it('sem preferência: a melhor voz do idioma da página', () => {
    expect(pickVoice(voices, 'pt-BR', {})).toBe('Luciana (Aprimorada)');
    expect(pickVoice(voices, 'es-MX', {})).toBe('Mónica'); // não a voz de personagem
  });
  it('a escolha do site vence, mesmo de outro idioma', () => {
    expect(pickVoice(voices, 'en', { site: 'Luciana' })).toBe('Luciana');
  });
  it('preferência de idioma só vale para páginas daquele idioma', () => {
    expect(pickVoice(voices, 'pt-BR', { lang: 'Luciana (Aprimorada)' })).toBe('Luciana (Aprimorada)');
    expect(pickVoice(voices, 'en-US', { lang: 'Luciana (Aprimorada)' })).toBe('Samantha (Enhanced)');
  });
  it('ignora voz salva que sumiu ou que é efeito sonoro', () => {
    expect(pickVoice(voices, 'pt-BR', { site: 'Sumiu' })).toBe('Luciana (Aprimorada)');
    expect(pickVoice(voices, 'en-US', { site: 'Zarvox' })).toBe('Samantha (Enhanced)');
  });
  it('sem voz do idioma da página: a melhor de outro idioma do produto', () => {
    expect(pickVoice(voices, 'de', {})).toBe('Luciana (Aprimorada)'); // pt-BR primeiro, pela ordem do produto
  });
});

describe('vozes naturais', () => {
  const withNatural = [...voices, ...NEURAL_VOICES];

  it('rótulo: nome, "Natural" e região', () => {
    expect(NEURAL_VOICES.map((x) => voiceLabel(x))).toEqual([
      'Beatriz (Natural, Brasil)', 'Camila (Natural, Brasil)', 'Rafael (Natural, Brasil)', 'Thiago (Natural, Brasil)',
      'Dora (Natural, Brasil)', 'Alex (Natural, Brasil)', 'Dora (Natural, Espanha)', 'Grace (Natural, Estados Unidos)',
      'Michael (Natural, Estados Unidos)', 'Heart (Natural, Estados Unidos)', 'Vincent (Natural, Estados Unidos)',
    ]);
    expect(isQuality(NEURAL_VOICES[0]!)).toBe(true);
  });

  it('depois do download, vêm acima das Premium e Aprimoradas, no grupo que destaca cada palavra', () => {
    const { primary, more } = groupVoices(withNatural, 'pt-BR');
    expect(names(primary)[0]).toEqual([
      'neural:kt_beatriz', 'neural:kt_camila', 'neural:kt_rafael', 'neural:kt_thiago', 'neural:pf_dora', 'neural:pm_alex', 'Luciana (Aprimorada)',
    ]);
    expect(names(more)).toEqual([
      ['neural:ef_dora'],
      ['neural:kt_grace', 'neural:am_michael', 'neural:af_heart', 'neural:kt_vincent', 'Samantha (Enhanced)'],
    ]);
  });

  it('a padrão de cada idioma é a escolhida; a preferência natural salva sem o download não vale', () => {
    for (const [base, name] of Object.entries(NEURAL_DEFAULT)) {
      expect(pickVoice(withNatural, base, { lang: name })).toBe(name);
    }
    expect(pickVoice(voices, 'pt-BR', { lang: NEURAL_DEFAULT.pt })).toBe('Luciana (Aprimorada)');
    expect(NEURAL_DEFAULT.pt).toBe('neural:kt_beatriz');
    expect(pickVoice(withNatural, 'pt-BR', { lang: NEURAL_DEFAULT.pt })).toBe('neural:kt_beatriz');
    expect(pickVoice(withNatural, 'pt-BR', {})).toBe('neural:kt_beatriz'); // sem preferência: a padrão, não a Camila
  });

  it('cada modelo baixa o modelo e as vozes dele; o padrão do idioma decide qual vem primeiro', () => {
    expect(MODELS.kokoro.files.map((f) => f.path)).toEqual([
      'model_dq8.onnx', 'voices/pf_dora.bin', 'voices/pm_alex.bin', 'voices/ef_dora.bin', 'voices/am_michael.bin',
      'voices/af_heart.bin',
    ]);
    expect(MODELS.kitten.files.map((f) => f.path)).toEqual(['kitten_tts_2_mini_int4.onnx', 'voices_pt.npz', 'voices_en.npz']);
    expect(Math.round(downloadBytes('kokoro') / 1e6)).toBe(86);
    expect(Math.round(downloadBytes('kitten') / 1e6)).toBe(60);
    expect([modelForLang('pt-BR'), modelForLang('es'), modelForLang('en-US'), modelForLang('de')]).toEqual(['kitten', 'kokoro', 'kitten', 'kitten']);
    expect(NEURAL_VOICES.map((v) => modelOf(v.voiceName.slice('neural:'.length)))).toEqual([...Array(4).fill('kitten'), ...Array(3).fill('kokoro'), 'kitten', 'kokoro', 'kokoro', 'kitten']);
  });

});

describe('vozes online', () => {
  const MAI = 'microsoft/mai-voice-2.1';
  const LUANA = onlineVoiceName(MAI, 'pt-BR-Luana:MAI-Voice-2.1');
  const withOnline = [...voices, ...onlineVoices(MAI, 'pt-BR'), ...onlineVoices('google/gemini-3.8-flash-tts', 'pt-BR')];

  it('rótulo: o nome da voz, a região quando ela é de um idioma só, e "online"', () => {
    const [luana] = onlineVoices(MAI, 'pt-BR');
    expect(voiceLabel(luana!, 'pt-BR')).toBe('Luana (Brasil, online)');
    const [zephyr] = onlineVoices('google/gemini-3.8-flash-tts', 'pt-BR');
    expect(voiceLabel(zephyr!, 'pt-BR')).toBe('Zephyr (online)');
  });

  it('grupo próprio no fim do idioma da página, na ordem do catálogo; fora dos outros grupos', () => {
    const { primary, more } = groupVoices(withOnline, 'pt-BR');
    expect(primary.map((g) => g.label)).toEqual(['Português (destaca cada palavra)', 'Online, pelo OpenRouter (destaca só a frase)']);
    expect(primary[1]!.voices.slice(0, 2).map((x) => x.voiceName)).toEqual([LUANA, onlineVoiceName(MAI, 'pt-BR-Caio:MAI-Voice-2.1')]);
    expect(primary[1]!.voices).toHaveLength(6 + 8);
    expect(names(more).flat().some((n) => n.startsWith('online:'))).toBe(false);
  });

  it('nunca é a escolha automática; só a lembrada', () => {
    expect(pickVoice(withOnline, 'pt-BR', {})).toBe('Luciana (Aprimorada)');
    expect(pickVoice(onlineVoices(MAI, 'pt-BR'), 'pt-BR', {})).toBe('');
    expect(pickVoice(withOnline, 'pt-BR', { lang: LUANA })).toBe(LUANA);
  });
});

describe('textLang', () => {
  const det = (language: string, percentage = 97, isReliable = true) => ({ isReliable, languages: [{ language, percentage }] });

  it('texto em português numa página marcada en: português, com a região do navegador', () => {
    expect(textLang('en', 'pt-BR', det('pt'))).toBe('pt-BR');
  });
  it('navegador em outro idioma: o código detectado', () => {
    expect(textLang('en-US', 'en-US', det('es'))).toBe('es');
  });
  it('mesmo idioma do marcado: fica o marcado, com a região', () => {
    expect(textLang('pt-BR', 'en-US', det('pt'))).toBe('pt-BR');
  });
  it('sem confiança, com pouca certeza ou sem detecção: o marcado', () => {
    expect(textLang('en', 'pt-BR', det('pt', 97, false))).toBe('en');
    expect(textLang('en', 'pt-BR', det('pt', 40))).toBe('en');
    expect(textLang('en', 'pt-BR', { isReliable: true, languages: [] })).toBe('en');
    expect(textLang('en', 'pt-BR')).toBe('en');
  });
  it('idioma fora do produto: o marcado', () => {
    expect(textLang('en', 'pt-BR', det('fr'))).toBe('en');
  });
});
