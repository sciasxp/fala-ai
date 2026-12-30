// Estado da leitura na página: frase atual, destaque e comunicação com o motor de fala (chrome.tts, ou o Motor para as
// vozes naturais e online).

import { browser } from 'wxt/browser';
import { detectLang } from './detect-lang';
import { buildDoc, offsetAt, pickRoot, rangeFor, spanOfRange, type ReadableDoc } from './extract';
import type { BackgroundMessage, ContentMessage, SelectionMode, SpeechEvent, VoiceInfo } from './messages';
import { createNarration } from './narration';
import { browserLink, macPageLink } from './engine-link';
import { createCard } from './card';
import { createNeuralEngine } from './neural-engine';
import { storedModels } from './neural/downloaded-models';
import { isOnlineVoice } from './online/catalog';
import { onlineProblem } from './online/openrouter';
import { onlineSettingsChanged } from './online/settings';
import type { OnlineCharge } from './online/spend';
import { createTtsEngine, type SpeechEngine } from './speech-engine';
import { t, uiLang } from './i18n';
import { createVoiceLibrary, type ChooseResult } from './voice-library';
import { groupVoices, textLang, voiceLabel } from './voices';
import { createFollow } from './follow';
import { scrollsPage } from './viewport';
import { createPlayer, READING_DEFAULTS, type PlayerLayout, type PlayerView, type ReadingPrefs } from './player';
import { clipSpans, lastAtOrBefore, paragraphEnds } from './text';
import { toneOfText, type Tone } from './tone';
import { createWebSpeechEngine, webVoices } from './web-speech';

const send = (msg: BackgroundMessage) => browser.runtime.sendMessage(msg);

/**
 * As vozes do sistema: o chrome.tts, o app da extensão no Safari (que sintetiza para a página tocar) ou, onde o
 * background diz não ter chrome.tts (Orion), o speechSynthesis da página. A lista de vozes é pedida antes da 1ª fala.
 */
function systemSpeech(onEvent: (id: number, e: SpeechEvent) => void): { engine: SpeechEngine; voices(): Promise<VoiceInfo[]> } {
  if (import.meta.env.BROWSER === 'safari') {
    // Sem modelo para abrir: responde em menos de 1 s.
    return { engine: { ...createNeuralEngine(onEvent, macPageLink()), slowStart: false }, voices: () => send({ type: 'voices' }) };
  }
  let current = createTtsEngine(onEvent);
  let web = false;
  return {
    engine: {
      slowStart: false,
      speak: (req) => current.speak(req),
      pause: () => current.pause(),
      resume: () => current.resume(),
      stop: () => current.stop(),
    },
    async voices() {
      const listed: VoiceInfo[] | null = await send({ type: 'voices' });
      if (listed !== null) return listed;
      if (!web) current = createWebSpeechEngine(onEvent);
      web = true;
      return webVoices();
    },
  };
}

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
  let reading: ReadingPrefs = { ...READING_DEFAULTS };
  const neural = createNeuralEngine((id, e) => narration.speechEvent(id, e), browserLink(), (c) => void charged(c));
  /** Esta página nesta aba: cada carregamento (e cada rota de uma SPA) é uma leitura no histórico de gastos. */
  const instance = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`; // randomUUID falta em http://
  /** Uma frase online custou isto: vai para o histórico, e o player mostra o gasto da leitura até aqui. */
  async function charged(charge: OnlineCharge) {
    const url = location.href.split('#')[0]!;
    const reading = { id: `${instance}|${url}`, title: document.title.trim() || url, site: location.hostname };
    const usd: unknown = await send({ type: 'online-charge', reading, charge }).catch(() => null);
    if (typeof usd !== 'number') return;
    st.cost = usd;
    render();
  }
  const system = systemSpeech((id, e) => narration.speechEvent(id, e));
  const narration = createNarration({
    tts: system.engine,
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
      if (r && reading.wordHighlight) hlWord.add(r);
    },
    onChange: () => render(),
    // A voz natural ou online falhou: a Narração aplica a reserva (library.fallback) e o cartão avisa (com o motivo, se online).
    useSystemVoice(reason) {
      const failed = narration.state.voiceName;
      const fallback = library.fallback(failed);
      if (!fallback) return undefined;
      card.fellBack(voiceLabel(fallback, uiLang(), t('voiceOnline')), isOnlineVoice(failed) ? onlineProblem(reason) ?? 'other' : undefined);
      showVoices(fallback.voiceName);
      return fallback.voiceName;
    },
  });
  /** Vozes e modelos naturais; o idioma é lido no `loadPrefs`, depois que o init o corrige pelo texto. */
  const library = createVoiceLibrary({
    storage: {
      get: (defaults) => browser.storage.local.get(defaults),
      set: (items) => void browser.storage.local.set(items),
      remove: (key) => void browser.storage.local.remove(key),
    },
    systemVoices: system.voices,
    download: (model, l, onProgress) => neural.download(model, l, onProgress),
    onChange: () => render(),
    register: (model) => send({ type: 'model-downloaded', model }),
    narration,
    lang: () => lang,
  }, location.hostname);
  const st = { loading: true, noVoices: false, cost: 0 };
  const card = createCard({ narration, total: () => doc?.sentences.length ?? 0, loading: () => st.loading });

  const sentence = () => doc?.sentences[narration.state.i];

  function showVoices(selected = narration.state.voiceName) {
    const groups = groupVoices(library.state.voices, lang, uiLang(), {
      word: (name) => t('voiceGroupWord', name),
      sentence: (name) => t('voiceGroupSentence', name),
      online: () => t('voiceGroupOnline'),
    }, selected);
    player?.setVoices(groups, selected);
  }

  let redownload: (() => void) | null = null;

  /** Leva ao Cartão o resultado de uma escolha de voz (seletor ou oferta) e redesenha. */
  async function chosen(pick: () => Promise<ChooseResult>) {
    card.downloadStarted();
    const pending = pick();
    showVoices(); // sem download a voz já trocou; com download, o seletor volta para a atual até ele terminar
    const result = await pending;
    // Sem voz do sistema (Safari), a primeira voz natural baixada é a que destrava a leitura.
    // Só vale com a voz escolhida: com a chave do OpenRouter, a lista já tem as online antes disso.
    if (st.noVoices && narration.state.voiceName) {
      st.noVoices = false;
      card.voicesFound();
      startQueued();
    }
    if (result === 'switched') card.voiceChosen(); // a pessoa já escolheu: o aviso de troca de voz perdeu o sentido
    else if (result === 'failed' || result === 'failed-first') {
      redownload = () => void chosen(pick); // "Tentar de novo" repete a mesma escolha
      card.downloadFailed(result === 'failed-first');
    }
    showVoices();
    render();
  }

  // A página segue a frase lida até a pessoa rolar por conta própria (a regra está em follow.ts). Aqui ficam as medidas
  // da página, de quem é o gesto e a rolagem em si.
  const follow = createFollow();
  function gesture(e: Event) {
    if (player && !player.host.hidden && !e.composedPath().includes(player.host)) follow.gesture();
  }

  function scrollToRange(r: Range) {
    const move = follow.move({
      autoScroll: reading.autoScroll,
      lines: Array.from(r.getClientRects()),
      top: r.getBoundingClientRect().top,
      dock: player?.dockRect() ?? null,
      settingsOpen: !!player?.settingsOpen(),
      viewportH: innerHeight,
      room: { up: scrollY, down: document.documentElement.scrollHeight - innerHeight - scrollY },
    });
    if (!move) return;
    if (move.scroll) {
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollBy({ top: move.scroll, behavior: reduce ? 'auto' : 'smooth' });
    }
    if (move.kind === 'fit') player?.fitSettings(move.bottom);
  }

  function scrollToSentence() {
    const s = sentence();
    const r = s && doc ? rangeFor(doc, s.start, s.end) : null;
    if (r) scrollToRange(r);
  }

  function togglePlay() {
    const resuming = narration.state.playing && narration.state.paused;
    if (!narration.state.playing || resuming) follow.resume();
    if (doc && !narration.state.playing) card.played();
    narration.toggle();
    if (resuming) scrollToSentence(); // retomar não troca de frase: a rolagem não viria sozinha
  }
  function setPref(pref: { rate: number }) {
    void browser.storage.local.set(pref);
    narration.setRate(pref.rate);
  }
  /** Aplica e guarda ajustes da leitura (pausas, volume, rolagem, realce da palavra). */
  function setReading(change: Partial<ReadingPrefs>) {
    void browser.storage.local.set(change);
    applyReading({ ...reading, ...change }, change.volume !== undefined);
  }
  function applyReading(next: ReadingPrefs, restart = false) {
    reading = next;
    narration.setPauses({ sentence: next.pauseSentence, paragraph: next.pauseParagraph });
    narration.setVolume(next.volume, restart); // o volume novo se ouve na hora: a frase recomeça
    if (!next.wordHighlight) hlWord.clear();
    if (next.autoScroll) follow.resume();
  }

  /** O trecho pedido enquanto não havia voz: é lido quando a primeira aparece. */
  let queued: [ReadableDoc, number] | null = null;
  function startQueued() {
    if (queued) readDoc(...queued);
    else if (!doc) readDoc(pageDoc());
  }

  /** Troca o texto em leitura e começa da frase `index`. Sem voz nenhuma, o texto espera por uma. */
  function readDoc(next: ReadableDoc, index = 0) {
    if (st.noVoices) {
      queued = [next, index];
      player!.host.hidden = false;
      render();
      return;
    }
    queued = null;
    follow.resume();
    card.textLoaded();
    doc = next;
    if (import.meta.env.MODE === 'e2e') player!.host.dataset.text = next.text;
    player!.host.hidden = false;
    const sentences = next.sentences.map((x) => next.text.slice(x.start, x.end));
    narration.load(sentences, lang, index, paragraphEnds(next.text, next.sentences));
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
      card.nothingSelected();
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
    const [prefs] = await Promise.all([
      browser.storage.local.get({ rate: 1, ...READING_DEFAULTS, [layoutKey]: { side: 'right' }, hintAltClick: false }),
      library.loadPrefs(),
    ]);
    narration.setRate(Number(prefs.rate));
    applyReading({
      pauseSentence: Number(prefs.pauseSentence), pauseParagraph: Number(prefs.pauseParagraph), volume: Number(prefs.volume),
      autoScroll: Boolean(prefs.autoScroll), wordHighlight: Boolean(prefs.wordHighlight),
    });
    // O player aparece antes das vozes: no Zigzag a lista pode levar alguns segundos.
    player = createPlayer({
      rate: Number(prefs.rate), layout: prefs[layoutKey] as PlayerLayout, hintSeen: Boolean(prefs.hintAltClick), reading,
    }, {
      togglePlay,
      prev: () => {
        follow.resume();
        narration.skip(-1);
      },
      next: () => {
        follow.resume();
        narration.skip(1);
      },
      close: () => {
        card.closed();
        narration.stop();
        player!.host.hidden = true;
      },
      setRate: (rate) => setPref({ rate }),
      setVoice: (voiceName) => void chosen(() => library.choose(voiceName, true)),
      setReading,
      layoutChanged: (layout) => void browser.storage.local.set({ [layoutKey]: layout }),
      hintSeen: () => void browser.storage.local.set({ hintAltClick: true }),
      settingsOpened: scrollToSentence, // tira a frase lida de baixo do painel
      retry: () => (card.message()?.kind === 'downloadFailed' ? redownload?.() : void retryVoices()),
      readPage: () => readDoc(pageDoc()),
      downloadNeural: (model) => void chosen(() => library.adoptOffer(model)),
      openOptions: () => void send({ type: 'open-options' }),
      dismissNotice: () => {
        // O erro de fala vem por cima dos avisos: o "Entendi" dispensa só o que está à vista.
        if (card.message()?.kind === 'speechError') narration.dismissError();
        else card.dismissed();
        render();
      },
    });
    document.addEventListener('click', onAltClick, true);
    document.addEventListener('keydown', syncAltCursor, true);
    document.addEventListener('keyup', syncAltCursor, true);
    document.addEventListener('mousemove', syncAltCursor, true);
    window.addEventListener('blur', clearAltCursor);
    for (const type of ['wheel', 'touchmove', 'pointerdown'] as const) {
      document.addEventListener(type, gesture, { capture: true, passive: true });
    }
    document.addEventListener('keydown', (e) => scrollsPage(e.key, e.target as Element | null) && gesture(e), true);
    window.addEventListener('scroll', follow.scrolled, { passive: true }); // só a da janela: a de outros elementos não sobe
    render();
    await loadVoices();
    // A chave ou o modelo online mudaram na página de opções: a lista se refaz sem recarregar a página.
    browser.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && onlineSettingsChanged(Object.keys(changes))) {
        void library.loadOnline().then(loadVoices);
      }
    });

    async function loadVoices() {
      narration.setVoice(await library.loadVoices(), false);
      showVoices();
      st.loading = false;
      // Sem voz inicial, mesmo com as online na lista: elas são pagas, e só a pessoa as escolhe.
      st.noVoices = !narration.state.voiceName;
      if (st.noVoices) {
        card.noVoices();
        if (import.meta.env.BROWSER === 'safari') neural.warm(); // o próximo clique é o de baixar uma voz
      } else card.voicesFound();
      render();
    }

    /** "Tentar de novo" no erro de "sem vozes": a pessoa instalou vozes e quer começar sem recarregar. */
    async function retryVoices() {
      st.loading = true;
      render();
      await loadVoices();
      if (!st.noVoices) startQueued();
    }
  }

  /** Atalho global: foca o player; se ele ainda não existe, começa a ler. */
  async function focusPlayer() {
    if (!player) await toggle();
    player?.focus();
  }

  async function toggle() {
    if (!player) return readPage();
    player.host.hidden = false;
    togglePlay();
  }

  /** Lê a página do começo, haja ou não um player aberto com outro texto (a seleção, a rota anterior de uma SPA). */
  async function readPage() {
    if (!player) await init();
    player!.host.hidden = false;
    if (!st.noVoices) readDoc(pageDoc());
  }

  function render() {
    if (!player) return;
    const n = narration.state;
    const total = doc?.sentences.length ?? 0;
    const message = card.message();
    player.update({
      index: n.i, total, playing: n.playing, paused: n.paused, loading: st.loading, card: message,
      waiting: n.playing && !n.paused && !n.started,
      remainingMs: narration.remainingMs(),
      // O gasto só aparece com a voz online, e quando ela custa: as grátis não mostram US$ 0,00.
      costUsd: isOnlineVoice(n.voiceName) && st.cost > 0 ? st.cost : null,
      download: { phase: library.state.download, pct: library.state.downloadPct, ok: library.state.downloadOk, offers: library.offers() },
    });
    if (import.meta.env.MODE === 'e2e') {
      const { i, playing, paused, wordEvents, latencyMs, stalls, uttId, voiceName } = n;
      const error = message?.tone === 'error' ? message.kind : null;
      const notice = message?.tone === 'warning' ? message.kind : null;
      player.host.dataset.state = JSON.stringify({
        i, n: total, uttId, playing, paused, wordEvents, latencyMs, stalls, error, loading: st.loading, voiceName, tone,
        download: library.state.download, notice, cost: st.cost,
      });
    }
  }

  // Um modelo baixado em outra aba vale nesta sem recarregar, sem trocar a voz nem mexer na leitura. O aviso é ligado
  // já na injeção, porque o modelo pode chegar com as vozes ainda carregando.
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !library.addModels(storedModels({ neuralModels: changes.neuralModels?.newValue }))) return;
    if (st.loading) return; // o fim da carga das vozes desenha
    showVoices();
    render();
  });

  browser.runtime.onMessage.addListener((msg: ContentMessage) => {
    if (msg.type === 'toggle') void toggle();
    else if (msg.type === 'read-page') void readPage();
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
