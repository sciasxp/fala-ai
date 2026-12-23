// As configurações das vozes online: a chave do OpenRouter que a pessoa salva na página de opções e o modelo escolhido.
// Este módulo é o único que conhece os nomes guardados no storage (fase 16, docs/fase-16-arquitetura.md; o teste de
// arquitetura segura a regra). Quem lê ou grava passa o storage por porta: a página de opções, o background, a
// Biblioteca de vozes e o Leitor.

import { DEFAULT_ONLINE_MODEL, onlineModel } from './catalog';

/** O pedaço do `storage.local` que as configurações usam. */
export interface SettingsStorage {
  get(defaults: Record<string, unknown>): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): unknown;
  remove(key: string): unknown;
}

export interface OnlineSettings {
  /** A chave, sem espaços nas pontas; vazia quando a pessoa não salvou nenhuma ou a removeu. */
  key: string;
  /** O id de um modelo do catálogo: um id antigo ou ausente volta ao padrão. */
  model: string;
}

const KEY = 'openrouterKey';
const MODEL = 'openrouterModel';

/** As configurações a partir do que está guardado; o que faltar ou não tiver a forma esperada vira o padrão. */
export function asOnlineSettings(stored: Record<string, unknown>): OnlineSettings {
  return { key: String(stored[KEY] ?? '').trim(), model: onlineModel(stored[MODEL]).id };
}

/** Alguma das configurações online mudou (as chaves de um `storage.onChanged`)? */
export const onlineSettingsChanged = (changed: Iterable<string>) => [...changed].some((k) => k === KEY || k === MODEL);

export function createOnlineSettings(storage: SettingsStorage) {
  return {
    read: async (): Promise<OnlineSettings> => asOnlineSettings(await storage.get({ [KEY]: '', [MODEL]: DEFAULT_ONLINE_MODEL })),
    /** Guarda a chave (sem espaços nas pontas) junto com o modelo da tela; sem `model`, o guardado fica como está. */
    saveKey: async (key: string, model?: string) => {
      await storage.set({ [KEY]: key.trim(), ...(model !== undefined && { [MODEL]: onlineModel(model).id }) });
    },
    removeKey: async () => {
      await storage.remove(KEY);
    },
    setModel: async (model: string) => {
      await storage.set({ [MODEL]: onlineModel(model).id });
    },
  };
}
