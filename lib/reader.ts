// Estado da leitura na página: frase atual, destaque e comunicação com o motor de fala (chrome.tts ou neural).

import { browser } from 'wxt/browser';
import { detectLang } from './detect-lang';
import { buildDoc, offsetAt, pickRoot, rangeFor, spanOfRange, type ReadableDoc } from './extract';
import type { BackgroundMessage, ContentMessage, SelectionMode, VoiceInfo } from './messages';
import { createNarration } from './narration';
import { browserLink } from './engine-link';
import { createNeuralEngine } from './neural-engine';
import { createTtsEngine } from './speech-engine';
import { t, uiLang } from './i18n';
import { downloadBytes, isNeuralVoice, modelForLang, modelOf, MODELS, NEURAL_PREFIX, NEURAL_VOICES, voicesOf, type ModelId } from './neural/catalog';
import { groupVoices, langBase, pickVoice, PRODUCT_LANGS, textLang, voiceLabel } from './voices';
import { needsScroll } from './viewport';
import { createPlayer, type DownloadState, type PlayerLayout, type PlayerView } from './player';
import { clipSpans, lastAtOrBefore } from './text';
import { toneOfText, type Tone } from './tone';

const send = (msg: BackgroundMessage) => browser.runtime.sendMessage(msg);

export function startReader(): void {
  // Nome próprio: no Zigzag o marcador `__falaAi` do spike apareceu para esta extensão.
  const w = window as Window & { __falaAiReader?: boolean };
  if (w.__falaAiReader) return; // já injetado: o listener existente atende as mensagens
  w.__falaAiReader = true;

  // O marcado na página; `init` troca pelo do texto quando a detecção discorda (veja `textLang`).
  let lang = document.documentElement.lang || navigator.language || 'pt-BR';
  const hlSentence = new Highlight();
  const hlWord = new Highlight();
  hlWord.priority = 1; // o sublinhado da palavra cobre o da frase
  // Cada tom de fundo tem seu par de estilos em highlight.css; o registro troca de nome quando a frase muda de tom.
  let tone: Tone = 'light';
  const register = (on: boolean) => {
    const suffix = tone === 'dark' ? '-dark' : '';
    if (on) {
      CSS.highlights.set(`fala-sentence${suffix}`, hlSentence);
      CSS.highlights.set(`fala-word${suffix}`, hlWord);
    } else {
      CSS.highlights.delete(`fala-sentence${suffix}`);
      CSS.highlights.delete(`fala-word${suffix}`);
    }
  };
  register(true);
  function applyTone(r: Range) {
    const node = r.startContainer;
    const el = node instanceof Element ? node : node.parentElement;
    const next = el ? toneOfText(getComputedStyle(el).color) : 'light';
    if (next === tone) return;
    register(false);
    tone = next;
    register(true);
  }

  let doc: ReadableDoc | null = null;
  let player: PlayerView | null = null;
  const neural = createNeuralEngine((id, e) => narration.speechEvent(id, e), browserLink());
  /** Troca a voz natural que falhou pela melhor do sistema e avisa no cartão (definida no init, que tem a lista). */
  let useSystemVoice: () => string | undefined = () => undefined;
  const narration = createNarration({
    tts: createTtsEngine((id, e) => narration.speechEvent(id, e)),
    neural,
    onSentence(i) {
      hlSentence.clear();
      const s = i === null ? undefined : doc?.sentences[i];
      const r = s && doc ? rangeFor(doc, s.start, s.end) : null;
      if (!r) return;
      applyTone(r);
      hlSentence.add(r);
      scrollToRange(r);
    },
    onWord(word) {
      hlWord.clear();
      const s = doc?.sentences[narration.state.i];
      const r = word && s && doc ? rangeFor(doc, s.start + word.at, s.start + word.at + word.length) : null;
      if (r) hlWord.add(r);
    },
    onChange() {
      // A fala voltou: um erro da página (download da voz natural, por exemplo) não fica preso na tela.
      if (st.error && narration.state.started && narration.state.playing) st.error = null;
      render();
    },
    useSystemVoice: () => useSystemVoice(),
  });
  const st = {
    error: null as string | null, loading: true,
    noVoices: false,
    // Voz natural: oferecida até ser baixada; `downloadPct` vai de 0 a 1.
    download: 'offer' as DownloadState['phase'], downloadPct: 0,
    /** Modelos já baixados e o que está baixando agora (a oferta e o progresso mostram o tamanho dele). */
    models: [] as ModelId[], downloadModel: null as ModelId | null,
    // Aviso no cartão até ser dispensado (a voz natural falhou e a leitura seguiu com a do sistema).
    notice: null as string | null,
  };

  const sentence = () => doc?.sentences[narration.state.i];

  function scrollToRange(r: Range) {
    const rect = r.getBoundingClientRect();
    if (needsScroll(Array.from(r.getClientRects()), player?.dockRect() ?? null, innerHeight)) {
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollBy({ top: rect.top - innerHeight / 3, behavior: reduce ? 'auto' : 'smooth' });
    }
  }

  function togglePlay() {
    if (doc && !narration.state.playing) st.error = null;
    narration.toggle();
  }
  function setPref(pref: { rate: number }) {
    void browser.storage.local.set(pref);
    narration.setRate(pref.rate);
  }

  /** Troca o texto em leitura e começa da frase `index`. */
  function readDoc(next: ReadableDoc, index = 0) {
    st.notice = null;
    st.error = null;
    doc = next;
    if (import.meta.env.MODE === 'e2e') player!.host.dataset.text = next.text;
    player!.host.hidden = false;
    narration.load(next.sentences.map((x) => next.text.slice(x.start, x.end)), lang, index);
  }

  const pageDoc = () => buildDoc(pickRoot(), lang, player!.host);

  /** Texto para ler a partir de uma seleção; procura no conteúdo principal e, se não achar, no entorno dela. */
  function selectionDoc(range: Range, mode: SelectionMode): ReadableDoc | null {
    const anc = range.commonAncestorContainer;
    const ancEl = anc.nodeType === Node.ELEMENT_NODE ? (anc as Element) : anc.parentElement;
    const main = pickRoot();
    for (const root of main.contains(anc) ? [main, ancEl] : [ancEl]) {
      if (!root) continue;
      const full = buildDoc(root, lang, player!.host);
      const span = spanOfRange(full, range);
      if (!span) continue;
      const limit = mode === 'only' ? span : { start: span.start, end: full.text.length };
      return { ...full, sentences: clipSpans(full.sentences, limit) };
    }
    return null;
  }

  async function readSelection(mode: SelectionMode) {
    if (!player) await init();
    const sel = window.getSelection();
    const range = sel && sel.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0) : null;
    const next = range ? selectionDoc(range, mode) : null;
    if (!next || !next.sentences.length) {
      st.error = t('selectText');
      player!.host.hidden = false;
      render();
      return;
    }
    readDoc(next);
  }

  // ⌥-clique (Alt-clique) num trecho: lê a partir da frase clicada.
  function onAltClick(e: MouseEvent) {
    if (!e.altKey || !player || player.host.hidden || e.composedPath().includes(player.host)) return;
    const pos = caretAt(e.clientX, e.clientY);
    if (!pos) return;
    const next = pageDoc();
    const off = offsetAt(next, pos.node, pos.offset);
    if (off === null) return;
    e.preventDefault();
    e.stopPropagation();
    player.hideHint(); // quem usa o ⌥-clique não precisa mais da dica
    readDoc(next, Math.max(0, lastAtOrBefore(next.sentences, off)));
  }

  // Com o player aberto, segurar ⌥ vira o cursor num dedo: a página avisa que um clique pula a leitura para ali.
  // O estilo está em highlight.css; o mousemove cobre o ⌥ pressionado com a janela sem foco e o keyup perdido.
  function syncAltCursor(e: KeyboardEvent | MouseEvent) {
    const on = e.altKey && !!player && !player.host.hidden;
    document.documentElement.classList.toggle('fala-ai-alt', on);
  }
  const clearAltCursor = () => document.documentElement.classList.remove('fala-ai-alt');

  async function init() {
    lang = textLang(lang, navigator.language, detectLang((pickRoot() as HTMLElement).innerText.slice(0, 5000)));
    // O lado é lembrado por site: cada site tem widgets em cantos diferentes.
    const layoutKey = `layout:${location.hostname}`;
    // Voz: preferida por idioma (`voice:pt`) e, para páginas com o idioma marcado errado, escolhida por site.
    const langVoiceKey = `voice:${langBase(lang)}`;
    const siteVoiceKey = `siteVoice:${location.hostname}`;
    const prefs = await browser.storage.local.get({
      rate: 1, volume: 1, [layoutKey]: { side: 'right' }, [langVoiceKey]: '', [siteVoiceKey]: '', hintAltClick: false,
      neuralModel: '', neuralModels: [] as ModelId[],
    });
    let voices: VoiceInfo[] = [];
    // Quem baixou antes dos dois modelos só tem o Kokoro.
    const saved = prefs.neuralModels as ModelId[];
    st.models = saved.length ? saved : prefs.neuralModel === 'ready' ? ['kokoro'] : [];
    st.download = st.models.length ? 'ready' : 'offer';
    narration.setRate(Number(prefs.rate));
    narration.setVolume(Number(prefs.volume));
    // O player aparece antes das vozes: no Zigzag a lista pode levar alguns segundos.
    player = createPlayer({ rate: Number(prefs.rate), layout: prefs[layoutKey] as PlayerLayout, hintSeen: Boolean(prefs.hintAltClick) }, {
      togglePlay,
      prev: () => narration.skip(-1),
      next: () => narration.skip(1),
      close: () => {
        st.notice = null;
        narration.stop();
        player!.host.hidden = true;
      },
      setRate: (rate) => setPref({ rate }),
      setVoice: (voiceName) => chooseVoice(voiceName, true),
      layoutChanged: (layout) => void browser.storage.local.set({ [layoutKey]: layout }),
      hintSeen: () => void browser.storage.local.set({ hintAltClick: true }),
      settingsOpened: () => {
        const s = sentence();
        const r = s && doc ? rangeFor(doc, s.start, s.end) : null;
        if (r) scrollToRange(r); // tira a frase lida de baixo do painel
      },
      retry: () => void retryVoices(),
      readPage: () => readDoc(pageDoc()),
      downloadNeural: (model) => void downloadNeural(model),
      dismissNotice: () => {
        st.notice = null;
        render();
      },
    });
    document.addEventListener('click', onAltClick, true);
    document.addEventListener('keydown', syncAltCursor, true);
    document.addEventListener('keyup', syncAltCursor, true);
    document.addEventListener('mousemove', syncAltCursor, true);
    window.addEventListener('blur', clearAltCursor);
    render();
    await loadVoices();

    function showVoices() {
      const groups = groupVoices(voices, lang, uiLang(), {
        word: (name) => t('voiceGroupWord', name),
        sentence: (name) => t('voiceGroupSentence', name),
      });
      player!.setVoices(groups, narration.state.voiceName);
      return groups;
    }

    /** Escolhe a voz e a lembra: por idioma ou, se ela é de outro idioma (página marcada errado), só para o site. */
    function chooseVoice(voiceName: string, restart: boolean) {
      // Voz de um modelo ainda não baixado: baixa com o progresso de sempre e só então troca; até lá, a voz atual segue.
      if (isNeuralVoice(voiceName) && !hasModel(voiceName)) {
        const model = modelOf(voiceName.slice(NEURAL_PREFIX.length));
        if (st.download !== 'downloading') {
          void downloadModel(model).then((ok) => {
            if (!ok) return;
            chooseVoice(voiceName, restart);
            showVoices();
            render();
          });
        }
        showVoices(); // o seletor volta para a voz atual
        return;
      }
      const chosen = voices.find((v) => v.voiceName === voiceName);
      if (chosen && langBase(chosen.lang) === langBase(lang)) {
        void browser.storage.local.set({ [langVoiceKey]: voiceName });
        void browser.storage.local.remove(siteVoiceKey);
      } else {
        void browser.storage.local.set({ [siteVoiceKey]: voiceName });
      }
      st.notice = null; // a pessoa já escolheu: o aviso de troca de voz perdeu o sentido
      narration.setVoice(voiceName, restart);
    }

    useSystemVoice = () => {
      const natural = voices.find((v) => v.voiceName === narration.state.voiceName);
      const system = voices.filter((v) => !isNeuralVoice(v.voiceName));
      const name = pickVoice(system, natural?.lang ?? lang, {});
      const fallback = system.find((v) => v.voiceName === name);
      if (!fallback) return undefined;
      narration.setVoice(fallback.voiceName, false);
      st.notice = t('naturalFallback', voiceLabel(fallback, uiLang(), t('voiceOnline')));
      showVoices();
      return fallback.voiceName;
    };

    async function loadVoices() {
      const system: VoiceInfo[] = (await send({ type: 'voices' })) ?? [];
      voices = st.models.length ? [...system, ...NEURAL_VOICES] : system;
      // A voz inicial só vem de um modelo já baixado; as dos outros ficam na lista, para a pessoa escolher.
      narration.setVoice(pickVoice(voices.filter((v) => !isNeuralVoice(v.voiceName) || hasModel(v.voiceName)), lang, { site: String(prefs[siteVoiceKey]), lang: String(prefs[langVoiceKey]) }), false);
      const groups = showVoices();
      st.loading = false;
      st.noVoices = !groups.primary.length && !groups.more.length;
      st.error = st.noVoices ? t('noVoices') : null;
      render();
    }

    /**
     * Baixa a voz natural pedida nos Ajustes. Enquanto baixa, a leitura segue com a voz do sistema. No fim, a natural
     * vira a preferida em pt, es e en, por cima de uma escolha anterior (baixar já é pedir por ela), e a leitura em
     * andamento troca na próxima frase.
     */
    /**
     * Baixa o modelo escolhido na oferta dos Ajustes. Enquanto baixa, a leitura segue com a voz atual. Baixar já é pedir
     * pelo modelo: a primeira voz dele em cada idioma que ele cobre vira a preferida, e a leitura em andamento troca na
     * próxima frase se ele tem voz no idioma dela.
     */
    async function downloadNeural(model: ModelId) {
      if (st.download === 'downloading' || st.models.includes(model)) return;
      if (!(await downloadModel(model))) return;
      const own = voicesOf(model);
      const firstIn = (base: string) => own.find((v) => langBase(v.lang) === base)?.voiceName;
      const defaults = Object.fromEntries(PRODUCT_LANGS.flatMap((base) => {
        const name = firstIn(base);
        return name ? [[`voice:${base}`, name]] : [];
      }));
      Object.assign(prefs, defaults);
      void browser.storage.local.set(defaults);
      if (!voices.some((v) => isNeuralVoice(v.voiceName))) voices = [...voices, ...NEURAL_VOICES];
      const current = voices.find((v) => v.voiceName === narration.state.voiceName);
      const natural = firstIn(langBase(current?.lang ?? lang));
      if (natural && natural !== narration.state.voiceName) chooseVoice(natural, false);
      showVoices();
      render();
    }

    /** O modelo da voz (ou da voz `neural:...`) já está baixado? */
    function hasModel(voiceName: string) {
      return st.models.includes(modelOf(voiceName.slice(NEURAL_PREFIX.length)));
    }

    /**
     * Baixa um modelo com o progresso no player e o guarda nas preferências. Na primeira vez, a falha deixa a oferta
     * com "tentar de novo"; com outro modelo já baixado, o player volta ao normal e o cartão avisa.
     */
    async function downloadModel(model: ModelId): Promise<boolean> {
      const first = !st.models.length;
      st.download = 'downloading';
      st.downloadPct = 0;
      st.downloadModel = model;
      render();
      try {
        await neural.download(model, lang, (pct) => {
          st.downloadPct = pct;
          render();
        });
      } catch (e) {
        console.warn('Fala Aí: download da voz natural', e);
        st.download = first ? 'failed' : 'ready';
        st.downloadModel = null;
        if (first) st.error = t('naturalFailed');
        else st.notice = t('naturalFailed');
        render();
        return false;
      }
      st.models = [...st.models, model];
      void browser.storage.local.set({ neuralModel: 'ready', neuralModels: st.models });
      st.download = 'ready';
      st.downloadModel = null;
      render();
      return true;
    }

    /** "Tentar de novo" no erro de "sem vozes": a pessoa instalou vozes e quer começar sem recarregar. */
    async function retryVoices() {
      st.loading = true;
      st.error = null;
      render();
      await loadVoices();
      if (!st.noVoices && !doc) readDoc(pageDoc());
    }
  }

  /** Atalho global: foca o player; se ele ainda não existe, começa a ler. */
  async function focusPlayer() {
    if (!player) await toggle();
    player?.focus();
  }

  async function toggle() {
    if (!player) {
      await init();
      if (!st.error) readDoc(pageDoc());
      return;
    }
    player.host.hidden = false;
    togglePlay();
  }

  /** Modelos da voz natural que ainda podem ser baixados, o padrão do idioma da página primeiro. */
  function offers() {
    const first = modelForLang(lang);
    return (Object.keys(MODELS) as ModelId[])
      .filter((m) => !st.models.includes(m))
      .sort((a, b) => Number(b === first) - Number(a === first))
      .map((model) => ({ model, bytes: downloadBytes(model) }));
  }

  function render() {
    if (!player) return;
    const n = narration.state;
    const total = doc?.sentences.length ?? 0;
    const finished = !n.playing && total > 0 && n.i >= total;
    const error = st.error ?? (n.error ? t('speechError') : null);
    player.update({
      index: n.i, total, playing: n.playing, paused: n.paused, error, loading: st.loading,
      summary: finished ? { sentences: n.heard, ms: n.heardMs } : null,
      remainingMs: narration.remainingMs(),
      canRetry: st.noVoices,
      // Sem texto carregado e sem ser falta de vozes, o único erro possível é "nada selecionado".
      canReadPage: st.error !== null && !doc && !st.noVoices,
      download: { phase: st.download, pct: st.downloadPct, offers: offers() },
      notice: st.notice,
    });
    if (import.meta.env.MODE === 'e2e') {
      const { i, playing, paused, wordEvents, latencyMs, stalls, uttId, voiceName } = n;
      player.host.dataset.state = JSON.stringify({
        i, n: total, uttId, playing, paused, wordEvents, latencyMs, stalls, error, loading: st.loading, voiceName, tone,
        download: st.download, notice: st.notice,
      });
    }
  }

  browser.runtime.onMessage.addListener((msg: ContentMessage) => {
    if (msg.type === 'toggle') void toggle();
    else if (msg.type === 'read-selection') void readSelection(msg.mode);
    else if (msg.type === 'focus') void focusPlayer();
  });
}

/** Nó e offset do texto sob o ponto (x, y) da janela. */
function caretAt(x: number, y: number): { node: Node; offset: number } | null {
  if (typeof document.caretPositionFromPoint === 'function') {
    const p = document.caretPositionFromPoint(x, y);
    return p ? { node: p.offsetNode, offset: p.offset } : null;
  }
  const r = document.caretRangeFromPoint?.(x, y); // WebKit antigo
  return r ? { node: r.startContainer, offset: r.startOffset } : null;
}
