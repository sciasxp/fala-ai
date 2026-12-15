import { describe, expect, it } from 'vitest';
import { DEFAULT_ONLINE_MODEL } from '../../lib/online/catalog';
import { asOnlineSettings, createOnlineSettings, onlineSettingsChanged } from '../../lib/online/settings';

/** Um storage.local em memória, com o `get(defaults)` do navegador. */
function memoryStorage(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = { ...initial };
  return {
    data,
    get: async (defaults: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, k in data ? data[k] : v])),
    set: (items: Record<string, unknown>) => void Object.assign(data, items),
    remove: (key: string) => void delete data[key],
  };
}

const GEMINI = 'google/gemini-3.8-flash-tts';

describe('configurações das vozes online', () => {
  it('sem nada guardado: sem chave e o modelo padrão', async () => {
    expect(await createOnlineSettings(memoryStorage()).read()).toEqual({ key: '', model: DEFAULT_ONLINE_MODEL });
  });

  it('a chave sai sem espaços nas pontas; um modelo fora do catálogo volta ao padrão', () => {
    expect(asOnlineSettings({ openrouterKey: '  sk-or-1 \n', openrouterModel: 'antigo/sumiu' }))
      .toEqual({ key: 'sk-or-1', model: DEFAULT_ONLINE_MODEL });
    expect(asOnlineSettings({ openrouterKey: 42, openrouterModel: GEMINI })).toEqual({ key: '42', model: GEMINI });
  });

  it('guarda a chave com o modelo, troca o modelo e remove só a chave', async () => {
    const storage = memoryStorage();
    const settings = createOnlineSettings(storage);
    await settings.saveKey(' sk-or-2 ', GEMINI);
    expect(await settings.read()).toEqual({ key: 'sk-or-2', model: GEMINI });
    await settings.setModel('não existe');
    expect((await settings.read()).model).toBe(DEFAULT_ONLINE_MODEL);
    await settings.setModel(GEMINI);
    await settings.removeKey();
    expect(await settings.read()).toEqual({ key: '', model: GEMINI });
  });

  it('reconhece a mudança das configurações num storage.onChanged', () => {
    expect(onlineSettingsChanged(['volume', 'openrouterKey'])).toBe(true);
    expect(onlineSettingsChanged(new Set(['openrouterModel']))).toBe(true);
    expect(onlineSettingsChanged(['volume', 'onlineSpend'])).toBe(false);
  });
});
