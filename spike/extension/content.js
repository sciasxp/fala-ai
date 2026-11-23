(() => {
  if (window.__falaAi) return; // já injetado: o listener existente trata o 'toggle'
  window.__falaAi = true;

  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'NAV', 'ASIDE', 'FOOTER', 'BUTTON', 'FORM', 'SVG',
    'TEMPLATE', 'IFRAME', 'SELECT', 'TEXTAREA', 'CANVAS', 'VIDEO', 'AUDIO']);
  const lang = document.documentElement.lang || navigator.language || 'pt-BR';
  const wordSeg = new Intl.Segmenter(lang, { granularity: 'word' });
  const sentenceSeg = new Intl.Segmenter(lang, { granularity: 'sentence' });

  // ---------- extração: percorre o DOM vivo para manter offsets ligados aos nós ----------

  function pickRoot() {
    const textLen = (el) => el.innerText?.length || 0;
    const articles = [...document.querySelectorAll('article')];
    if (articles.length) return articles.reduce((a, b) => (textLen(b) > textLen(a) ? b : a));
    const main = document.querySelector('main, [role=main]');
    if (main) return main;
    // Heurística estilo Readability: o pai (e meio ponto ao avô) acumula o texto dos <p>.
    const scores = new Map();
    for (const p of document.querySelectorAll('p')) {
      const n = p.textContent.trim().length;
      if (n < 25 || !p.parentElement) continue;
      scores.set(p.parentElement, (scores.get(p.parentElement) || 0) + n);
      const gp = p.parentElement.parentElement;
      if (gp) scores.set(gp, (scores.get(gp) || 0) + n / 2);
    }
    let best = document.body, bestScore = 0;
    for (const [el, s] of scores) if (s > bestScore) { best = el; bestScore = s; }
    return best;
  }

  function buildDoc(root) {
    const nodes = []; // { node, start } em ordem de documento
    const blockCache = new Map();
    const blockOf = (el) => {
      const start = el;
      if (blockCache.has(start)) return blockCache.get(start);
      while (el && el !== root && getComputedStyle(el).display.startsWith('inline')) el = el.parentElement;
      blockCache.set(start, el);
      return el;
    };
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.nodeType === Node.ELEMENT_NODE) {
          if (SKIP.has(n.tagName.toUpperCase()) || n.getAttribute('aria-hidden') === 'true' ||
              n.id === 'fala-ai-host') return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_SKIP;
        }
        if (!n.data.trim() || !n.parentElement.checkVisibility()) return NodeFilter.FILTER_SKIP;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let text = '', lastBlock = null, n;
    while ((n = walker.nextNode())) {
      const block = blockOf(n.parentElement);
      if (text && block !== lastBlock) text += '\n'; // separador virtual entre blocos (quebra frase)
      lastBlock = block;
      nodes.push({ node: n, start: text.length });
      text += n.data.replace(/[\r\n\t\f]/g, ' '); // troca 1:1 para não deslocar offsets
    }
    const sentences = [];
    for (const s of sentenceSeg.segment(text)) {
      const t = s.segment;
      const start = s.index + (t.length - t.trimStart().length);
      const end = s.index + t.trimEnd().length;
      if (end > start && /[\p{L}\p{N}]/u.test(t)) sentences.push({ start, end });
    }
    return { text, nodes, sentences };
  }

  function nodeIndexAt(nodes, off) { // último nó com start <= off
    let lo = 0, hi = nodes.length - 1, ans = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (nodes[m].start <= off) { ans = m; lo = m + 1; } else hi = m - 1;
    }
    return ans;
  }

  function rangeFor(doc, start, end) {
    const { nodes } = doc;
    let i = nodeIndexAt(nodes, start);
    if (i < 0 || start >= nodes[i].start + nodes[i].node.length) i++; // caiu num separador
    let j = nodeIndexAt(nodes, end);
    if (j > 0 && nodes[j].start >= end) j--; // fim exclusivo no início de um nó
    if (i < 0 || i >= nodes.length || j < i) return null;
    const clamp = (k, off) => Math.max(0, Math.min(off - nodes[k].start, nodes[k].node.length));
    const r = document.createRange();
    r.setStart(nodes[i].node, clamp(i, start));
    r.setEnd(nodes[j].node, clamp(j, end));
    return r;
  }

  function wordLength(text, idx) {
    const seg = wordSeg.segment(text).containing(idx);
    return seg ? seg.index + seg.segment.length - idx : 0;
  }

  // ---------- reprodução ----------

  const st = {
    doc: null, i: 0, playing: false, paused: false, uttId: 0,
    rate: 1, volume: 1, voiceName: '', voiceList: [], engine: 'chrome-tts', webVoices: [], utt: null,
    wordEvents: 0, startedAt: 0, latencyMs: null, stalls: 0, extractMs: 0, lastError: null, swBoots: null,
  };
  let watchdog = null;

  const hlSentence = new Highlight(), hlWord = new Highlight();
  CSS.highlights.set('fala-sentence', hlSentence);
  CSS.highlights.set('fala-word', hlWord);

  const currentText = () => {
    const s = st.doc.sentences[st.i];
    return s ? st.doc.text.slice(s.start, s.end) : '';
  };

  // Se o SW morrer no meio da frase, os eventos somem e a leitura trava; isto mede e recupera.
  function armWatchdog() {
    clearTimeout(watchdog);
    const ms = (currentText().length / (12 * st.rate)) * 2000 + 5000;
    watchdog = setTimeout(() => { st.stalls++; speakCurrent(); }, ms);
  }

  function scrollToRange(r) {
    const rect = r.getBoundingClientRect();
    if (rect.top < 60 || rect.bottom > innerHeight - 140) {
      window.scrollBy({ top: rect.top - innerHeight / 3, behavior: 'smooth' });
    }
  }

  function speakCurrent() {
    clearTimeout(watchdog);
    hlSentence.clear(); hlWord.clear();
    const s = st.doc.sentences[st.i];
    if (!s) { st.playing = false; st.paused = false; render(); return; }
    const r = rangeFor(st.doc, s.start, s.end);
    if (r) { hlSentence.add(r); scrollToRange(r); }
    const id = ++st.uttId;
    st.startedAt = performance.now();
    engineSpeak(id, currentText());
    armWatchdog();
    // Consulta só junto com a fala: um polling manteria o SW vivo e esconderia o risco.
    refreshSwBoots().then(render);
  }

  // ---------- motores de fala ----------
  // chrome.tts no Chromium. speechSynthesis quando chrome.tts não tem vozes: no Zigzag (WebKit) ele é
  // só uma fachada — speak() não faz nada e getVoices() devolve [].
  function engineSpeak(id, text) {
    if (st.engine === 'chrome-tts') {
      chrome.runtime.sendMessage({
        type: 'speak', id, text, rate: st.rate, volume: st.volume, voiceName: st.voiceName, lang,
      });
      return;
    }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.voice = st.webVoices.find((v) => v.name === st.voiceName) || null;
    u.lang = u.voice?.lang || lang;
    u.rate = st.rate;
    u.volume = st.volume;
    u.onstart = () => onTtsEvent(id, { type: 'start' });
    u.onboundary = (e) => {
      if (e.name === 'word') onTtsEvent(id, { type: 'word', charIndex: e.charIndex, length: e.charLength });
    };
    u.onend = () => onTtsEvent(id, { type: 'end' });
    u.onerror = (e) => onTtsEvent(id, { type: 'error', errorMessage: e.error });
    st.utt = u; // manter a referência: sem ela o Chrome pode descartar a fala e nunca disparar onend
    speechSynthesis.speak(u);
  }

  function engineCmd(cmd) {
    if (st.engine === 'chrome-tts') return chrome.runtime.sendMessage({ type: cmd });
    if (cmd === 'pause') speechSynthesis.pause();
    else if (cmd === 'resume') speechSynthesis.resume();
    else speechSynthesis.cancel();
  }

  async function loadWebVoices() {
    let voices = speechSynthesis.getVoices();
    if (!voices.length) {
      await new Promise((r) => {
        speechSynthesis.addEventListener('voiceschanged', r, { once: true });
        setTimeout(r, 2000);
      });
      voices = speechSynthesis.getVoices();
    }
    return voices;
  }

  function play() {
    if (st.i >= st.doc.sentences.length) st.i = 0;
    st.playing = true; st.paused = false; st.lastError = null;
    speakCurrent();
  }
  function pause() {
    st.paused = true; clearTimeout(watchdog);
    engineCmd('pause'); render();
  }
  function resume() {
    st.paused = false; armWatchdog();
    engineCmd('resume'); render();
  }
  function stop() {
    st.playing = false; st.paused = false; st.uttId++; clearTimeout(watchdog);
    engineCmd('stop');
    hlSentence.clear(); hlWord.clear(); render();
  }
  function jump(delta) {
    st.i = Math.max(0, Math.min(st.doc.sentences.length - 1, st.i + delta));
    if (st.playing) { st.paused = false; speakCurrent(); } else render();
  }

  async function init() {
    const t0 = performance.now();
    st.doc = buildDoc(pickRoot());
    st.extractMs = Math.round(performance.now() - t0);
    const pref = await chrome.storage.local.get({ rate: 1, volume: 1, voiceName: '', engine: '' });
    Object.assign(st, { rate: pref.rate, volume: pref.volume, voiceName: pref.voiceName });
    let voices = pref.engine === 'webspeech' ? [] : await chrome.runtime.sendMessage({ type: 'voices' });
    if (voices?.length) {
      st.engine = 'chrome-tts';
    } else {
      st.engine = 'webspeech';
      st.webVoices = await loadWebVoices();
      voices = st.webVoices.map((v) => ({ voiceName: v.name, lang: v.lang, remote: !v.localService, eventTypes: null }));
    }
    const base = lang.slice(0, 2).toLowerCase();
    const sameLang = voices.filter((v) => (v.lang || '').toLowerCase().startsWith(base));
    st.voiceList = sameLang.length ? sameLang : voices;
    if (!st.voiceList.some((v) => v.voiceName === st.voiceName)) {
      const preferred = st.voiceList.find((v) => v.eventTypes?.includes('word')) || st.voiceList[0];
      st.voiceName = preferred?.voiceName || '';
    }
    mountPlayer();
  }

  async function toggle() {
    if (!st.doc) { await init(); return play(); }
    host.hidden = false;
    if (!st.playing) return play();
    st.paused ? resume() : pause();
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'toggle') { toggle(); return; }
    if (msg.type === 'tts-event') onTtsEvent(msg.id, msg.event);
  });

  function onTtsEvent(id, e) {
    if (id !== st.uttId) return; // ignora frases interrompidas
    const s = st.doc.sentences[st.i];
    switch (e.type) {
      case 'start':
        if (st.latencyMs === null) st.latencyMs = Math.round(performance.now() - st.startedAt);
        break;
      case 'word': {
        st.wordEvents++;
        const len = e.length || wordLength(currentText(), e.charIndex);
        const r = rangeFor(st.doc, s.start + e.charIndex, s.start + e.charIndex + len);
        hlWord.clear();
        if (r) hlWord.add(r);
        armWatchdog();
        break;
      }
      case 'end':
        st.i++; speakCurrent(); return;
      case 'error':
        if (e.errorMessage === 'not-allowed') { // speechSynthesis exige um gesto do usuário na página
          st.lastError = 'clique em ▶ no player para começar';
          st.playing = false; clearTimeout(watchdog);
          break;
        }
        st.lastError = e.errorMessage || 'erro'; st.i++; speakCurrent(); return;
    }
    render();
  }

  // ---------- player (Shadow DOM isola o CSS da página) ----------

  let host, ui;
  const h = (tag, props = {}, ...children) => {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
  };

  function mountPlayer() {
    host = h('div', { id: 'fala-ai-host' });
    const root = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
      :host { all: initial; }
      .p { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; display: flex;
           flex-direction: column; gap: 6px; padding: 10px 12px; border-radius: 12px; max-width: 340px;
           background: #1d1d1f; color: #f5f5f7; font: 13px/1.3 -apple-system, system-ui, sans-serif;
           box-shadow: 0 6px 24px rgba(0,0,0,.3); }
      .row { display: flex; gap: 6px; align-items: center; }
      button { all: unset; cursor: pointer; padding: 4px 8px; border-radius: 6px; background: #3a3a3c; }
      button:hover { background: #48484a; }
      select { font: inherit; max-width: 170px; }
      .s { opacity: .75; font-size: 11px; }
    `);
    root.adoptedStyleSheets = [sheet];

    ui = {
      prev: h('button', { title: 'Frase anterior', textContent: '⏮', onclick: () => jump(-1) }),
      play: h('button', { title: 'Play/pause', onclick: () => (!st.playing ? play() : st.paused ? resume() : pause()) }),
      next: h('button', { title: 'Próxima frase', textContent: '⏭', onclick: () => jump(1) }),
      close: h('button', { title: 'Fechar', textContent: '✕', onclick: () => { stop(); host.hidden = true; } }),
      rate: h('select', { title: 'Velocidade' },
        ...[0.75, 1, 1.25, 1.5, 2, 2.5, 3].map((r) => h('option', { value: r, textContent: `${r}×` }))),
      voice: h('select', { title: 'Voz' },
        ...st.voiceList.map((v) => h('option', {
          value: v.voiceName,
          textContent: `${v.voiceName} (${v.lang})${v.eventTypes?.includes('word') ? ' ✓palavra' : ''}${v.remote ? ' ☁' : ''}`,
        }))),
      status: h('div', { className: 's' }),
    };
    ui.rate.value = String(st.rate);
    ui.voice.value = st.voiceName;
    ui.rate.onchange = () => setPref({ rate: Number(ui.rate.value) });
    ui.voice.onchange = () => { st.wordEvents = 0; setPref({ voiceName: ui.voice.value }); };

    root.append(h('div', { className: 'p' },
      h('div', { className: 'row' }, ui.prev, ui.play, ui.next, ui.rate, ui.close),
      h('div', { className: 'row' }, ui.voice),
      ui.status));
    document.documentElement.append(host);
    render();
  }

  function setPref(pref) {
    Object.assign(st, pref);
    chrome.storage.local.set(pref);
    if (st.playing && !st.paused) speakCurrent(); // reinicia a frase com o novo ajuste
  }

  async function refreshSwBoots() {
    st.swBoots = (await chrome.runtime.sendMessage({ type: 'diag' }))?.swBoots ?? null;
  }

  function render() {
    if (!ui) return;
    ui.play.textContent = st.playing && !st.paused ? '⏸' : '▶';
    const n = st.doc.sentences.length;
    const voice = st.voiceList.find((v) => v.voiceName === st.voiceName);
    ui.status.textContent =
      `${st.engine} · Frase ${Math.min(st.i + 1, n)}/${n} · eventos de palavra: ${st.wordEvents}` +
      ` (voz ${voice?.eventTypes?.includes('word') ? 'suporta' : 'não declara'})` +
      ` · latência: ${st.latencyMs ?? '–'} ms · travamentos: ${st.stalls} · SW iniciou: ${st.swBoots ?? '–'}×` +
      (st.lastError ? ` · erro: ${st.lastError}` : '');
    host.dataset.diag = JSON.stringify({
      i: st.i, n, playing: st.playing, paused: st.paused, wordEvents: st.wordEvents, latencyMs: st.latencyMs,
      stalls: st.stalls, extractMs: st.extractMs, voiceName: st.voiceName, lastError: st.lastError, engine: st.engine,
    });
    host.dataset.text = st.doc.text; // só para o spike/testes
  }
})();
