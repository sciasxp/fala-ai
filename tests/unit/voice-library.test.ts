import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoiceInfo } from '../../lib/messages';
import { NEURAL_VOICES, type ModelId } from '../../lib/neural/catalog';
import { createModelKeeper } from '../../lib/neural/downloaded-models';
import { onlineVoiceName } from '../../lib/online/catalog';
import { createVoiceLibrary } from '../../lib/voice-library';

const voice = (voiceName: string, lang: string): VoiceInfo => ({ voiceName, lang, remote: false, eventTypes: ['word'] });
const SYSTEM = [voice('Luciana', 'pt-BR'), voice('Samantha', 'en-US'), voice('Monica', 'es-ES')];

/** Um `storage.local` com o guardião de modelos do background, comuns às abas que o recebem. */
function storageArea(prefs: Record<string, unknown> = {}) {
  const stored: Record<string, unknown> = { ...prefs };
  const keeper = createModelKeeper({
    load: async () => ({ ...stored }),
    save: async (items) => void Object.assign(stored, items),
  });
  return { stored, keeper };
}

/** Deixa o que ficou na fila do guardião ser gravado. */
const flush = () => new Promise<void>((r) => setTimeout(r));

function setup(opts: {
  prefs?: Record<string, unknown>; lang?: string; system?: VoiceInfo[]; voice?: string;
  area?: ReturnType<typeof storageArea>; register?: (model: ModelId) => Promise<unknown>;
} = {}) {
  const area = opts.area ?? storageArea(opts.prefs);
  const { stored } = area;
  const removed: string[] = [];
  const downloads: { model: ModelId; resolve(): void; reject(e: Error): void; progress(p: number): void }[] = [];
  const changes = { n: 0 };
  // Narração falsa: só a voz atual e a troca.
  const switched: [string, boolean][] = [];
  const narration = {
    state: { voiceName: opts.voice ?? 'Luciana' },
    setVoice(voiceName: string, restart: boolean) {
      switched.push([voiceName, restart]);
      narration.state.voiceName = voiceName;
    },
  };
  const page = { lang: opts.lang ?? 'pt-BR' };
  const library = createVoiceLibrary({
    storage: {
      get: async (defaults) => ({ ...defaults, ...stored }),
      set: (items) => void Object.assign(stored, items),
      remove: (key) => {
        removed.push(key);
        delete stored[key];
      },
    },
    systemVoices: async () => opts.system ?? SYSTEM,
    download: (model, _lang, onProgress) => new Promise<void>((resolve, reject) => {
      downloads.push({ model, resolve, reject, progress: onProgress });
    }),
    onChange: () => void changes.n++,
    register: opts.register ?? area.keeper.register,
    narration,
    lang: () => page.lang,
  }, 'exemplo.com');
  return { library, stored, removed, downloads, changes, switched, narration, page };
}

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe('biblioteca: preferências', () => {
  it('sem nada baixado, oferece a voz natural', async () => {
    const { library } = setup();
    await library.loadPrefs();
    expect(library.state).toMatchObject({ models: [], download: 'offer' });
  });

  it('quem baixou antes dos dois modelos (neuralModel: ready) tem só o Kokoro', async () => {
    const { library } = setup({ prefs: { neuralModel: 'ready' } });
    await library.loadPrefs();
    expect(library.state).toMatchObject({ models: ['kokoro'], download: 'ready' });
  });

  it('neuralModels vale mais que a marca antiga', async () => {
    const { library } = setup({ prefs: { neuralModel: 'ready', neuralModels: ['kitten'] } });
    await library.loadPrefs();
    expect(library.state.models).toEqual(['kitten']);
  });
});

describe('biblioteca: vozes', () => {
  it('sem modelo baixado, a lista só tem as do sistema', async () => {
    const { library } = setup();
    await library.loadPrefs();
    expect(await library.loadVoices()).toBe('Luciana');
    expect(library.state.voices).toEqual(SYSTEM);
  });

  it('com um modelo baixado, a lista tem todas as naturais, mas a inicial só vem do baixado', async () => {
    const { library } = setup({ prefs: { neuralModels: ['kokoro'], 'voice:pt': 'neural:kt_beatriz' } });
    await library.loadPrefs();
    const initial = await library.loadVoices();
    expect(library.state.voices).toHaveLength(SYSTEM.length + NEURAL_VOICES.length);
    expect(initial).not.toBe('neural:kt_beatriz');
  });

  it('o idioma é lido no loadPrefs: o Leitor o corrige pelo texto depois de criar a biblioteca', async () => {
    const t = setup({ lang: 'en', prefs: { 'voice:pt': 'Luciana', 'voice:en': 'Samantha' } });
    t.page.lang = 'pt-BR';
    await t.library.loadPrefs();
    expect(await t.library.loadVoices()).toBe('Luciana');
    t.library.remember('Luciana');
    expect(t.stored['voice:pt']).toBe('Luciana');
  });

  it('a escolha do site vale mais que a do idioma', async () => {
    const { library } = setup({ prefs: { 'voice:pt': 'Luciana', 'siteVoice:exemplo.com': 'Samantha' } });
    await library.loadPrefs();
    expect(await library.loadVoices()).toBe('Samantha');
  });

  it('voz do idioma da página fica lembrada por idioma e apaga a do site', async () => {
    const { library, stored, removed } = setup();
    await library.loadPrefs();
    await library.loadVoices();
    library.remember('Luciana');
    expect(stored['voice:pt']).toBe('Luciana');
    expect(removed).toEqual(['siteVoice:exemplo.com']);
  });

  it('voz de outro idioma fica lembrada só para o site', async () => {
    const { library, stored } = setup();
    await library.loadPrefs();
    await library.loadVoices();
    library.remember('Samantha');
    expect(stored).toMatchObject({ 'siteVoice:exemplo.com': 'Samantha' });
    expect(stored['voice:pt']).toBeUndefined();
  });

  it('voz natural de modelo não baixado precisa de download; a do sistema e a do baixado não', async () => {
    const { library } = setup({ prefs: { neuralModels: ['kokoro'] } });
    await library.loadPrefs();
    expect(library.needsDownload('neural:kt_beatriz')).toBe(true);
    expect(library.needsDownload('neural:pf_dora')).toBe(false);
    expect(library.needsDownload('Luciana')).toBe(false);
  });

  it('reserva da voz natural: a melhor do sistema no idioma dela', async () => {
    const { library } = setup({ prefs: { neuralModels: ['kokoro'] }, lang: 'pt-BR' });
    await library.loadPrefs();
    await library.loadVoices();
    expect(library.fallback('neural:am_michael')?.voiceName).toBe('Samantha');
    expect(library.fallback('neural:pf_dora')?.voiceName).toBe('Luciana');
  });
});

describe('biblioteca: vozes online', () => {
  const LUANA = onlineVoiceName('microsoft/mai-voice-2.1', 'pt-BR-Luana:MAI-Voice-2.1');
  const online = (voices: { voiceName: string }[]) => voices.filter((v) => v.voiceName.startsWith('online:')).map((v) => v.voiceName);

  it('sem chave, nenhuma voz online', async () => {
    const { library } = setup({ prefs: { openrouterModel: 'microsoft/mai-voice-2.1' } });
    await library.loadPrefs();
    await library.loadVoices();
    expect(online(library.state.voices)).toEqual([]);
  });

  it('com a chave, as do modelo no idioma da página; sem modelo salvo, o padrão (MAI)', async () => {
    const { library } = setup({ prefs: { openrouterKey: 'sk-or-abc' }, lang: 'pt-BR' });
    await library.loadPrefs();
    expect(await library.loadVoices()).toBe('Luciana'); // a inicial continua a do sistema
    expect(online(library.state.voices)).toHaveLength(6);
    expect(online(library.state.voices)[0]).toBe(LUANA);
  });

  it('a voz online lembrada volta como inicial; a reserva dela é a melhor do sistema', async () => {
    const { library } = setup({ prefs: { openrouterKey: 'sk-or-abc', 'voice:pt': LUANA } });
    await library.loadPrefs();
    expect(await library.loadVoices()).toBe(LUANA);
    expect(library.needsDownload(LUANA)).toBe(false);
    expect(library.fallback(LUANA)?.voiceName).toBe('Luciana');
  });

  it('sem voz do sistema (Safari), a chave sozinha não escolhe uma voz: as online são pagas', async () => {
    const { library } = setup({ prefs: { openrouterKey: 'sk-or-abc' }, system: [] });
    await library.loadPrefs();
    expect(await library.loadVoices()).toBe('');
    expect(online(library.state.voices)).toHaveLength(6);
    expect(library.fallback(LUANA)).toBeUndefined();
  });

  it('sem voz do sistema (Safari), a reserva da online é uma natural já baixada no idioma dela', async () => {
    const { library } = setup({ prefs: { openrouterKey: 'sk-or-abc', 'voice:pt': LUANA, neuralModels: ['kokoro'] }, system: [] });
    await library.loadPrefs();
    await library.loadVoices();
    expect(library.fallback(LUANA)?.voiceName).toBe('neural:pf_dora');
    expect(library.fallback('neural:pf_dora')).toBeUndefined(); // a natural que falhou não cai para ela mesma
  });

  it('loadOnline relê a chave e o modelo: o loadVoices seguinte já os usa', async () => {
    const { library, stored } = setup({ prefs: { 'voice:pt': LUANA } });
    await library.loadPrefs();
    expect(await library.loadVoices()).toBe('Luciana');
    Object.assign(stored, { openrouterKey: 'sk-or-abc', openrouterModel: 'google/gemini-3.8-flash-tts' });
    await library.loadOnline();
    await library.loadVoices();
    expect(online(library.state.voices)).toHaveLength(8);
    delete stored.openrouterKey;
    await library.loadOnline();
    await library.loadVoices();
    expect(online(library.state.voices)).toEqual([]);
  });
});

describe('biblioteca: download', () => {
  it('progresso, depois guarda o modelo nas preferências', async () => {
    const t = setup();
    await t.library.loadPrefs();
    const done = t.library.download('kitten');
    expect(t.library.state).toMatchObject({ download: 'downloading', downloadModel: 'kitten', downloadPct: 0 });
    t.downloads[0]!.progress(0.4);
    expect(t.library.state.downloadPct).toBe(0.4);
    t.downloads[0]!.resolve();
    expect(await done).toBe('ok');
    expect(t.library.state).toMatchObject({ download: 'ready', downloadModel: null, models: ['kitten'] });
    await flush(); // quem grava é o background
    expect(t.stored).toMatchObject({ neuralModel: 'ready', neuralModels: ['kitten'] });
    expect(t.changes.n).toBeGreaterThanOrEqual(2);
  });

  it('um por vez: o segundo fica de fora', async () => {
    const t = setup();
    await t.library.loadPrefs();
    void t.library.download('kitten');
    expect(await t.library.download('kokoro')).toBe('busy');
    expect(t.downloads).toHaveLength(1);
  });

  it('primeira falha: a oferta fica com "tentar de novo"', async () => {
    const t = setup();
    await t.library.loadPrefs();
    const done = t.library.download('kitten');
    t.downloads[0]!.reject(new Error('sem rede'));
    expect(await done).toBe('failed-first');
    expect(t.library.state).toMatchObject({ download: 'failed', models: [] });
  });

  it('falha com outro modelo já baixado: o player volta ao normal', async () => {
    const t = setup({ prefs: { neuralModels: ['kitten'] } });
    await t.library.loadPrefs();
    const done = t.library.download('kokoro');
    t.downloads[0]!.reject(new Error('sem rede'));
    expect(await done).toBe('failed');
    expect(t.library.state).toMatchObject({ download: 'ready', models: ['kitten'] });
  });

  it('adotar o modelo: a voz dele vira a preferida nos idiomas que cobre, e a leitura troca para ela', async () => {
    const t = setup();
    await t.library.loadPrefs();
    await t.library.loadVoices();
    const done = t.library.download('kitten');
    t.downloads[0]!.resolve();
    await done;
    expect(t.library.adopt('kitten', 'Luciana')).toBe('neural:kt_beatriz');
    expect(t.stored['voice:pt']).toBe('neural:kt_beatriz');
    expect(t.stored['voice:es']).toBeUndefined(); // o Kitten só tem pt-BR
    expect(t.library.state.voices.some((v) => v.voiceName === 'neural:kt_beatriz')).toBe(true);
    expect(await t.library.loadVoices()).toBe('neural:kt_beatriz'); // "Tentar de novo" já vê a preferida nova
  });

  it('adotar um modelo sem voz no idioma da leitura não troca a voz', async () => {
    const t = setup({ lang: 'es-ES' });
    await t.library.loadPrefs();
    await t.library.loadVoices();
    const done = t.library.download('kitten');
    t.downloads[0]!.resolve();
    await done;
    expect(t.library.adopt('kitten', 'Monica')).toBeUndefined();
    expect(t.stored['voice:pt']).toBe('neural:kt_beatriz');
  });
});

describe('biblioteca: escolha de voz', () => {
  async function ready(opts: Parameters<typeof setup>[0] = {}) {
    const t = setup(opts);
    await t.library.loadPrefs();
    await t.library.loadVoices();
    return t;
  }

  it('voz já disponível: troca na hora (antes de qualquer espera) e a lembra', async () => {
    const t = await ready({ prefs: { neuralModels: ['kokoro'] } });
    const done = t.library.choose('neural:pf_dora', true);
    expect(t.switched).toEqual([['neural:pf_dora', true]]); // o seletor já pode mostrar a voz nova
    expect(await done).toBe('switched');
    expect(t.stored['voice:pt']).toBe('neural:pf_dora');
    expect(t.downloads).toHaveLength(0);
  });

  it('voz de modelo não baixado: baixa, e só então troca e lembra', async () => {
    // As naturais só entram no seletor com algum modelo baixado.
    const t = await ready({ prefs: { neuralModels: ['kokoro'] } });
    const done = t.library.choose('neural:kt_beatriz', true);
    expect(t.downloads.map((d) => d.model)).toEqual(['kitten']);
    expect(t.switched).toEqual([]);
    t.downloads[0]!.resolve();
    expect(await done).toBe('switched');
    expect(t.switched).toEqual([['neural:kt_beatriz', true]]);
    expect(t.library.state.models).toEqual(['kokoro', 'kitten']);
    expect(t.stored['voice:pt']).toBe('neural:kt_beatriz');
  });

  it('outro download em andamento: ocupado, nada muda', async () => {
    const t = await ready();
    void t.library.adoptOffer('kitten');
    expect(await t.library.choose('neural:pf_dora', true)).toBe('busy');
    expect(t.switched).toEqual([]);
    expect(t.downloads).toHaveLength(1);
  });

  it('falha sem modelo anterior: failed-first, a voz fica', async () => {
    const t = await ready();
    const done = t.library.choose('neural:kt_beatriz', true);
    t.downloads[0]!.reject(new Error('sem rede'));
    expect(await done).toBe('failed-first');
    expect(t.switched).toEqual([]);
    expect(t.stored['voice:pt']).toBeUndefined();
  });

  it('falha com outro modelo baixado: failed, a voz fica', async () => {
    const t = await ready({ prefs: { neuralModels: ['kitten'] } });
    const done = t.library.choose('neural:pf_dora', true);
    t.downloads[0]!.reject(new Error('sem rede'));
    expect(await done).toBe('failed');
    expect(t.switched).toEqual([]);
  });

  it('oferta: baixa, adota e a leitura troca para a voz do modelo na frase seguinte', async () => {
    const t = await ready();
    const done = t.library.adoptOffer('kitten');
    t.downloads[0]!.resolve();
    expect(await done).toBe('switched');
    expect(t.switched).toEqual([['neural:kt_beatriz', false]]);
    expect(t.stored['voice:pt']).toBe('neural:kt_beatriz');
  });

  it('oferta de modelo já baixado: nada a fazer', async () => {
    const t = await ready({ prefs: { neuralModels: ['kitten'] } });
    expect(await t.library.adoptOffer('kitten')).toBe('unchanged');
    expect(t.downloads).toHaveLength(0);
  });

  it('oferta sem voz no idioma da leitura: baixa, mas a voz fica', async () => {
    const t = await ready({ lang: 'es-ES', voice: 'Monica' });
    const done = t.library.adoptOffer('kitten');
    t.downloads[0]!.resolve();
    expect(await done).toBe('unchanged');
    expect(t.switched).toEqual([]);
    expect(t.library.state.models).toEqual(['kitten']);
  });

  it('oferta que falha: failed-first, sem troca', async () => {
    const t = await ready();
    const done = t.library.adoptOffer('kitten');
    t.downloads[0]!.reject(new Error('sem rede'));
    expect(await done).toBe('failed-first');
    expect(t.switched).toEqual([]);
  });
});

describe('biblioteca: modelo baixado em outra aba', () => {
  async function open(opts: Parameters<typeof setup>[0] = {}) {
    const t = setup(opts);
    await t.library.loadPrefs();
    await t.library.loadVoices();
    return t;
  }

  it('o download de uma aba desatualizada não apaga o modelo baixado pela outra', async () => {
    const area = storageArea();
    const a = await open({ area });
    const b = await open({ area });
    const first = a.library.download('kitten');
    a.downloads[0]!.resolve();
    await first;
    await flush();
    const second = b.library.download('kokoro');
    b.downloads[0]!.resolve();
    await second;
    await flush();
    expect(area.stored.neuralModels).toEqual(['kitten', 'kokoro']);
  });

  it('downloads de duas abas que terminam juntos ficam os dois registrados', async () => {
    const area = storageArea();
    const a = await open({ area });
    const b = await open({ area });
    const both = [a.library.download('kitten'), b.library.download('kokoro')];
    a.downloads[0]!.resolve();
    b.downloads[0]!.resolve();
    await Promise.all(both);
    await flush();
    expect(area.stored.neuralModels).toEqual(['kitten', 'kokoro']);
  });

  it('o registro que falha não derruba o download: o modelo já está no cache', async () => {
    const t = await open({ register: async () => { throw new Error('sem background'); } });
    const done = t.library.download('kitten');
    t.downloads[0]!.resolve();
    expect(await done).toBe('ok');
    await flush();
    expect(t.library.state).toMatchObject({ download: 'ready', models: ['kitten'] });
    expect(console.warn).toHaveBeenCalledWith('Fala Aí: registro da voz natural', expect.any(Error));
  });

  it('a chegada libera as vozes e tira a oferta, sem trocar a voz nem gravar preferência', async () => {
    const t = await open();
    expect(t.library.addModels(['kitten'])).toBe(true);
    expect(t.library.state).toMatchObject({ models: ['kitten'], download: 'ready' });
    expect(t.library.state.voices).toEqual([...SYSTEM, ...NEURAL_VOICES]);
    expect(t.library.offers().map((o) => o.model)).toEqual(['kokoro']);
    expect(t.switched).toEqual([]);
    expect(t.stored).toEqual({});
    expect(t.removed).toEqual([]);
    expect(await t.library.choose('neural:kt_beatriz', true)).toBe('switched');
    expect(t.downloads).toHaveLength(0);
  });

  it('o aviso só acrescenta: o que a aba já tem não sai, e o repetido não conta', async () => {
    const t = await open({ prefs: { neuralModels: ['kokoro'] } });
    expect(t.library.addModels(['kitten'])).toBe(true); // o registro do Kokoro ainda não chegou
    expect(t.library.state.models).toEqual(['kokoro', 'kitten']);
    expect(t.library.addModels([])).toBe(false); // a chave removida do storage
    expect(t.library.addModels(['kitten'])).toBe(false);
    expect(t.library.state.models).toEqual(['kokoro', 'kitten']);
  });

  it('na oferta com "tentar de novo", a chegada de um modelo deixa o player pronto', async () => {
    const t = await open();
    const done = t.library.download('kitten');
    t.downloads[0]!.reject(new Error('sem rede'));
    await done;
    t.library.addModels(['kokoro']);
    expect(t.library.state).toMatchObject({ download: 'ready', models: ['kokoro'] });
  });

  it('durante um download, a fase, a fração e o modelo ficam, e ele termina como terminaria', async () => {
    const t = await open();
    const done = t.library.download('kokoro');
    t.downloads[0]!.progress(0.4);
    t.library.addModels(['kitten']);
    expect(t.library.state).toMatchObject({ download: 'downloading', downloadPct: 0.4, downloadModel: 'kokoro', models: ['kitten'] });
    t.downloads[0]!.resolve();
    expect(await done).toBe('ok');
    expect(t.library.state).toMatchObject({ download: 'ready', downloadModel: null, models: ['kitten', 'kokoro'] });
  });

  it('o modelo que esta aba está baixando chega antes de ela terminar: não se repete', async () => {
    const t = await open();
    const done = t.library.download('kitten');
    t.library.addModels(['kitten']);
    t.downloads[0]!.resolve();
    expect(await done).toBe('ok');
    expect(t.library.state.models).toEqual(['kitten']);
  });

  it('falha depois da chegada de outro modelo conta como falha com modelo baixado', async () => {
    const t = await open();
    const done = t.library.download('kokoro');
    t.library.addModels(['kitten']);
    t.downloads[0]!.reject(new Error('sem rede'));
    expect(await done).toBe('failed');
    expect(t.library.state).toMatchObject({ download: 'ready', models: ['kitten'] });
  });

  it('modelo que chega enquanto a aba abre também vale nela', async () => {
    const t = setup();
    const prefs = t.library.loadPrefs();
    t.library.addModels(['kitten']); // antes de a leitura das preferências voltar
    await prefs;
    const voices = t.library.loadVoices();
    t.library.addModels(['kokoro']); // durante a carga das vozes
    await voices;
    expect(t.library.state).toMatchObject({ models: ['kitten', 'kokoro'], download: 'ready' });
    expect(t.library.state.voices).toEqual([...SYSTEM, ...NEURAL_VOICES]);
    expect(t.library.needsDownload('neural:kt_beatriz')).toBe(false);
    expect(t.library.offers()).toEqual([]);
  });
});

// A fase `ready` sozinha não diz como o download acabou: com um modelo na lista, a falha também termina nela.
describe('biblioteca: como terminou o download desta aba', () => {
  async function open(opts: Parameters<typeof setup>[0] = {}) {
    const t = setup(opts);
    await t.library.loadPrefs();
    await t.library.loadVoices();
    return t;
  }
  type Tab = Awaited<ReturnType<typeof open>>;

  async function end(t: Tab, model: ModelId, how: 'ok' | 'falha', meanwhile: ModelId[] = []) {
    const done = t.library.download(model);
    expect(t.library.state.downloadOk).toBe(false); // em andamento, ainda não terminou bem
    t.library.addModels(meanwhile);
    const last = t.downloads.at(-1)!;
    if (how === 'ok') last.resolve();
    else last.reject(new Error('sem rede'));
    await done;
  }

  it.each([
    ['com outro modelo já baixado', ['kitten'], []],
    ['depois de chegar outro modelo', [], ['kitten']],
    ['depois de chegar o mesmo modelo', [], ['kokoro']],
  ] satisfies [string, ModelId[], ModelId[]][])('falha %s: pronta, mas o download não terminou bem', async (_, had, meanwhile) => {
    const t = await open({ prefs: { neuralModels: had } });
    await end(t, 'kokoro', 'falha', meanwhile);
    expect(t.library.state).toMatchObject({ download: 'ready', downloadOk: false });
  });

  it.each([
    ['sem outro modelo', []],
    ['com outro modelo', ['kitten']],
  ] satisfies [string, ModelId[]][])('sucesso %s: terminou bem', async (_, had) => {
    const t = await open({ prefs: { neuralModels: had } });
    await end(t, 'kokoro', 'ok');
    expect(t.library.state).toMatchObject({ download: 'ready', downloadOk: true });
  });

  it('sucesso depois de uma falha, e falha depois de um sucesso', async () => {
    const t = await open({ prefs: { neuralModels: ['kitten'] } });
    await end(t, 'kokoro', 'falha');
    await end(t, 'kokoro', 'ok');
    expect(t.library.state.downloadOk).toBe(true);
    const u = await open();
    await end(u, 'kitten', 'ok');
    await end(u, 'kokoro', 'falha');
    expect(u.library.state).toMatchObject({ download: 'ready', downloadOk: false });
  });

  it('a chegada de um modelo sem download em andamento não é um download que terminou bem', async () => {
    const t = await open();
    t.library.addModels(['kitten']);
    expect(t.library.state).toMatchObject({ download: 'ready', downloadOk: false });
  });
});

describe('biblioteca: ofertas', () => {
  it('o padrão do idioma da página vem primeiro, com o tamanho', async () => {
    const pt = setup({ lang: 'pt-BR' });
    await pt.library.loadPrefs();
    expect(pt.library.offers().map((o) => o.model)).toEqual(['kitten', 'kokoro']);
    const en = setup({ lang: 'en-US' });
    await en.library.loadPrefs();
    expect(en.library.offers().map((o) => o.model)).toEqual(['kitten', 'kokoro']);
    expect(en.library.offers()[0]!.bytes).toBeGreaterThan(0);
    const es = setup({ lang: 'es-ES' });
    await es.library.loadPrefs();
    expect(es.library.offers().map((o) => o.model)).toEqual(['kokoro', 'kitten']);
  });

  it('modelo baixado sai das ofertas', async () => {
    const { library } = setup({ prefs: { neuralModels: ['kitten'] } });
    await library.loadPrefs();
    expect(library.offers().map((o) => o.model)).toEqual(['kokoro']);
  });
});
