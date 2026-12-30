// Biblioteca de vozes: que vozes valem agora (do sistema, naturais e online), quais modelos naturais estão baixados, o
// que oferecer, qual voz lembrar e o que gravar depois de um download. Também faz a escolha de voz inteira (baixa se
// faltar o modelo, troca pela Narração e lembra). Não desenha nada: o Leitor lê `state` e redesenha quando `onChange`
// avisa.

import type { VoiceInfo } from './messages';
import { downloadBytes, isNeuralVoice, modelForLang, modelOfVoice, MODELS, NEURAL_VOICES, voicesOf, type ModelId } from './neural/catalog';
import { storedModels } from './neural/downloaded-models';
import { isOnlineVoice, onlineVoices } from './online/catalog';
import { createOnlineSettings, type OnlineSettings } from './online/settings';
import { langBase, pickVoice, PRODUCT_LANGS } from './voices';

/**
 * Download da voz natural: oferta nos Ajustes (um botão por modelo ainda não baixado), progresso, falha (os botões
 * voltam) ou pronta (some dos Ajustes quando não resta modelo para baixar).
 */
export interface DownloadState {
  phase: 'offer' | 'downloading' | 'failed' | 'ready';
  /** Fração baixada, de 0 a 1. */
  pct: number;
  /** O último download desta aba terminou bem. A fase não diz: com um modelo na lista, a falha também é `ready`. */
  ok: boolean;
  /** Modelos que ainda podem ser baixados, com o tamanho; o padrão do idioma da página vem primeiro. */
  offers: { model: ModelId; bytes: number }[];
}

/** O pedaço do `storage.local` que a biblioteca usa. */
export interface VoiceStorage {
  get(defaults: Record<string, unknown>): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): void;
  remove(key: string): void;
}

export interface VoiceLibraryDeps {
  storage: VoiceStorage;
  /** Vozes do sistema (as do navegador). */
  systemVoices(): Promise<VoiceInfo[]>;
  /** Baixa um modelo natural; `onProgress` recebe a fração (0 a 1). */
  download(model: ModelId, lang: string, onProgress: (pct: number) => void): Promise<void>;
  /** O estado mudou (progresso, fase do download). */
  onChange(): void;
  /** Guarda um modelo recém-baixado em `neuralModels`. Quem grava é o background (neural/downloaded-models.ts). */
  register(model: ModelId): Promise<unknown>;
  /** A Narração: a voz atual e a troca. */
  narration: { readonly state: { readonly voiceName: string }; setVoice(voiceName: string, restart: boolean): void };
  /** Idioma do texto; o Leitor o corrige pela detecção depois de criar a biblioteca, antes do `loadPrefs`. */
  lang(): string;
}

/** Resultado de um download: `failed-first` é a falha sem nenhum modelo baixado antes. */
export type DownloadResult = 'ok' | 'busy' | 'failed' | 'failed-first';

/** Resultado de uma escolha de voz: trocou, não havia o que trocar, outro download em andamento ou o download falhou. */
export type ChooseResult = 'switched' | 'unchanged' | Exclude<DownloadResult, 'ok'>;

export interface VoiceLibraryState {
  /** Vozes da lista: as do sistema, com algum modelo baixado todas as naturais e, com a chave, as online do idioma. */
  readonly voices: VoiceInfo[];
  readonly models: ModelId[];
  readonly download: DownloadState['phase'];
  readonly downloadPct: number;
  /** O último download desta aba terminou bem (`false` enquanto baixa e antes do primeiro). */
  readonly downloadOk: boolean;
  /** Modelo baixando agora. */
  readonly downloadModel: ModelId | null;
}

export interface VoiceLibrary {
  readonly state: VoiceLibraryState;
  /** Lê as vozes lembradas, os modelos baixados (com a migração de quem só tinha o Kokoro) e as vozes online. */
  loadPrefs(): Promise<void>;
  /** Relê a chave e o modelo online, que mudam na página de opções; o `loadVoices` seguinte já os usa. */
  loadOnline(): Promise<void>;
  /** Busca as vozes do sistema e devolve a voz inicial (nunca de um modelo ainda não baixado). */
  loadVoices(): Promise<string>;
  /** A voz é de um modelo ainda não baixado? */
  needsDownload(voiceName: string): boolean;
  /** Lembra a voz escolhida: por idioma ou, se ela é de outro idioma (página marcada errado), só para o site. */
  remember(voiceName: string): void;
  /** Baixa um modelo e o guarda nas preferências. */
  download(model: ModelId): Promise<DownloadResult>;
  /**
   * Modelos já baixados de que a aba soube (outra aba os registrou): só acrescenta, sem trocar a voz nem gravar nada.
   * Diz se algum era novo.
   */
  addModels(models: ModelId[]): boolean;
  /**
   * Depois de baixar o modelo pedido na oferta. Baixar já é pedir por ele: a primeira voz dele em cada idioma que cobre
   * vira a preferida. Devolve a voz dele para o idioma da voz atual, se houver, para a leitura trocar.
   */
  adopt(model: ModelId, current: string): string | undefined;
  /**
   * Escolha no seletor: baixa o modelo se faltar, troca a voz pela Narração e a lembra. Sem download, a troca acontece
   * antes de qualquer espera, e o seletor já pode mostrar a voz nova.
   */
  choose(voiceName: string, restart: boolean): Promise<ChooseResult>;
  /** Oferta dos Ajustes: baixa o modelo, o adota e a leitura troca para a voz dele na frase seguinte. */
  adoptOffer(model: ModelId): Promise<ChooseResult>;
  /**
   * A melhor voz do sistema no idioma da voz natural ou online que falhou. Sem voz do sistema (Safari), a online cai para
   * uma natural já baixada no mesmo idioma.
   */
  fallback(current: string): VoiceInfo | undefined;
  /** Modelos que ainda podem ser baixados, o padrão do idioma da página primeiro. */
  offers(): { model: ModelId; bytes: number }[];
}

export function createVoiceLibrary(deps: VoiceLibraryDeps, hostname: string): VoiceLibrary {
  const { lang } = deps;
  // Voz: preferida por idioma (`voice:pt`) e, para páginas com o idioma marcado errado, escolhida por site.
  // Calculadas no loadPrefs, quando o idioma do texto já está decidido.
  let langVoiceKey = '';
  let siteVoiceKey = '';
  const saved = { lang: '', site: '' };
  const st = {
    voices: [] as VoiceInfo[], models: [] as ModelId[],
    download: 'offer' as DownloadState['phase'], downloadPct: 0, downloadOk: false, downloadModel: null as ModelId | null,
  };
  /** O modelo online, com a chave salva nas opções; `null` sem chave. A chave em si não fica aqui. */
  let online: string | null = null;
  const settings = createOnlineSettings(deps.storage);
  const readOnline = ({ key, model }: OnlineSettings) => {
    online = key ? model : null;
  };

  const hasModel = (voiceName: string) => st.models.includes(modelOfVoice(voiceName));
  const withNatural = () => {
    if (!st.voices.some((v) => isNeuralVoice(v.voiceName))) st.voices = [...st.voices, ...NEURAL_VOICES];
  };

  function addModels(models: ModelId[]) {
    const added = models.filter((m) => !st.models.includes(m));
    if (!added.length) return false;
    st.models = [...st.models, ...added];
    if (st.download !== 'downloading') st.download = 'ready';
    withNatural();
    return true;
  }

  async function download(model: ModelId): Promise<DownloadResult> {
    if (st.download === 'downloading') return 'busy';
    st.download = 'downloading';
    st.downloadPct = 0;
    st.downloadOk = false; // a falha não mexe mais nisto
    st.downloadModel = model;
    deps.onChange();
    try {
      await deps.download(model, lang(), (pct) => {
        st.downloadPct = pct;
        deps.onChange();
      });
    } catch (e) {
      console.warn('Fala Aí: download da voz natural', e);
      // Na primeira vez, a oferta fica com "tentar de novo"; com outro modelo já baixado, o player volta ao normal.
      // Olha a lista agora: outra aba pode ter registrado um modelo durante este download.
      const first = !st.models.length;
      st.download = first ? 'failed' : 'ready';
      st.downloadModel = null;
      return first ? 'failed-first' : 'failed';
    }
    addModels([model]);
    // Sem esperar: o modelo já está no cache, e a aba o usa mesmo se o registro falhar.
    void deps.register(model).catch((e: unknown) => console.warn('Fala Aí: registro da voz natural', e));
    st.download = 'ready';
    st.downloadOk = true;
    st.downloadModel = null;
    return 'ok';
  }

  function remember(voiceName: string) {
    const chosen = st.voices.find((v) => v.voiceName === voiceName);
    if (chosen && langBase(chosen.lang) === langBase(lang())) {
      deps.storage.set({ [langVoiceKey]: voiceName });
      deps.storage.remove(siteVoiceKey);
    } else {
      deps.storage.set({ [siteVoiceKey]: voiceName });
    }
  }

  function adopt(model: ModelId, current: string) {
    const own = voicesOf(model);
    const firstIn = (base: string) => own.find((v) => langBase(v.lang) === base)?.voiceName;
    const defaults = Object.fromEntries(PRODUCT_LANGS.flatMap((base) => {
      const name = firstIn(base);
      return name ? [[`voice:${base}`, name]] : [];
    }));
    if (langVoiceKey in defaults) saved.lang = String(defaults[langVoiceKey]);
    deps.storage.set(defaults);
    withNatural();
    const voice = st.voices.find((v) => v.voiceName === current);
    const natural = firstIn(langBase(voice?.lang ?? lang()));
    return natural && natural !== current ? natural : undefined;
  }

  /** Lembra a voz e a passa à Narração. */
  function switchTo(voiceName: string, restart: boolean): ChooseResult {
    remember(voiceName);
    deps.narration.setVoice(voiceName, restart);
    return 'switched';
  }

  return {
    get state() {
      return st;
    },
    async loadPrefs() {
      langVoiceKey = `voice:${langBase(lang())}`;
      siteVoiceKey = `siteVoice:${hostname}`;
      const [prefs, onlineSettings] = await Promise.all([
        deps.storage.get({ [langVoiceKey]: '', [siteVoiceKey]: '', neuralModel: '', neuralModels: [] }),
        settings.read(),
      ]);
      readOnline(onlineSettings);
      saved.lang = String(prefs[langVoiceKey]);
      saved.site = String(prefs[siteVoiceKey]);
      // Soma ao que já chegou: outra aba pode ter registrado um modelo antes de esta leitura voltar.
      st.models = [...new Set([...storedModels(prefs), ...st.models])];
      st.download = st.models.length ? 'ready' : 'offer';
    },
    async loadOnline() {
      readOnline(await settings.read());
    },
    async loadVoices() {
      const system = (await deps.systemVoices()) ?? [];
      st.voices = [...system, ...(st.models.length ? NEURAL_VOICES : []), ...(online ? onlineVoices(online, lang()) : [])];
      // A voz inicial só vem de um modelo já baixado; as dos outros ficam na lista, para a pessoa escolher.
      const usable = st.voices.filter((v) => !isNeuralVoice(v.voiceName) || hasModel(v.voiceName));
      return pickVoice(usable, lang(), saved);
    },
    needsDownload: (voiceName) => isNeuralVoice(voiceName) && !hasModel(voiceName),
    remember,
    download,
    addModels,
    adopt,
    async choose(voiceName, restart) {
      if (isNeuralVoice(voiceName) && !hasModel(voiceName)) {
        const result = await download(modelOfVoice(voiceName));
        if (result !== 'ok') return result;
      }
      return switchTo(voiceName, restart);
    },
    async adoptOffer(model) {
      if (st.models.includes(model)) return 'unchanged';
      const result = await download(model);
      if (result !== 'ok') return result;
      const natural = adopt(model, deps.narration.state.voiceName);
      return natural ? switchTo(natural, false) : 'unchanged';
    },
    fallback(current) {
      const natural = st.voices.find((v) => v.voiceName === current);
      const system = st.voices.filter((v) => !isNeuralVoice(v.voiceName));
      const name = pickVoice(system, natural?.lang ?? lang(), {});
      if (name || !isOnlineVoice(current)) return system.find((v) => v.voiceName === name);
      const base = langBase(natural?.lang ?? lang());
      return st.voices.find((v) => isNeuralVoice(v.voiceName) && hasModel(v.voiceName) && langBase(v.lang) === base);
    },
    offers() {
      const first = modelForLang(lang());
      return (Object.keys(MODELS) as ModelId[])
        .filter((m) => !st.models.includes(m) && voicesOf(m).length > 0) // o gepard só tem voz no build de desenvolvimento
        .sort((a, b) => Number(b === first) - Number(a === first))
        .map((model) => ({ model, bytes: downloadBytes(model) }));
    },
  };
}
