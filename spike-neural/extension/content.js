// Spike neural, lado da página: mede se o áudio toca aqui sem gesto, extrai o texto, abre o iframe do motor
// (página da extensão) e grava o relatório em <html data-fala-neural="{...}"> para ler com `source of tab`.
(() => {
  // Marca por instalação: no Zigzag o marcador de uma versão anterior aparece para a nova, e a nova desistia.
  const MARK = `__falaNeuralSpike_${chrome.runtime.id}_${chrome.runtime.getManifest().version}`;
  if (window[MARK]) return;
  window[MARK] = true;

  const ENGINE_URL = chrome.runtime.getURL('engine.html');
  const ENGINE_ORIGIN = new URL(ENGINE_URL).origin;
  const report = { at: new Date().toISOString(), url: location.href, sw: null, page: {}, iframe: {}, engine: {} };
  const write = () => { document.documentElement.dataset.falaNeural = JSON.stringify(report); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Áudio na página: criado sem gesto, como acontece quando a leitura começa pelo ícone ou pelo atalho.
  let pageCtx = null;
  let nextStart = 0;
  async function probePageAudio() {
    try {
      pageCtx = new AudioContext();
      await Promise.race([pageCtx.resume(), sleep(500)]);
      await sleep(200);
      report.page.audioState = pageCtx.state;
    } catch (e) {
      report.page.audioState = `erro: ${e}`;
    }
    report.page.userActivation = navigator.userActivation?.isActive ?? null;
  }
  function playInPage(samples, sampleRate) {
    const buf = pageCtx.createBuffer(1, samples.length, sampleRate);
    buf.copyToChannel(samples, 0);
    const src = pageCtx.createBufferSource();
    src.buffer = buf;
    src.connect(pageCtx.destination);
    const now = pageCtx.currentTime;
    if (nextStart && now > nextStart) {
      report.page.gaps = (report.page.gaps ?? 0) + 1;
      report.page.gapS = +((report.page.gapS ?? 0) + now - nextStart).toFixed(2);
    }
    const start = Math.max(now + 0.05, nextStart);
    src.start(start);
    nextStart = start + buf.duration;
  }

  function sentences() {
    const root = document.querySelector('main, article, #content, [role=main]') ?? document.body;
    const lang = (document.documentElement.lang || navigator.language || 'pt-BR').slice(0, 2).toLowerCase();
    const seg = new Intl.Segmenter(lang, { granularity: 'sentence' });
    const out = [];
    for (const block of root.innerText.split(/\n+/)) {
      for (const { segment } of seg.segment(block)) {
        const s = segment.trim();
        if (s.length > 1) out.push(s);
      }
      if (out.length >= 200) break;
    }
    return { lang, sentences: out };
  }

  let frame = null;
  window.addEventListener('message', (e) => {
    // Pela origem, não por `e.source === frame.contentWindow`: no mundo isolado do content script os dois
    // objetos podem não ser o mesmo.
    if (!frame || e.origin !== ENGINE_ORIGIN) return;
    const msg = e.data;
    if (msg?.type === 'hello') report.iframe.loaded = true;
    if (msg?.type === 'report') report.engine = msg.data;
    if (msg?.type === 'pcm') playInPage(msg.samples, msg.sampleRate);
    if (msg?.type === 'stop') {
      void pageCtx?.close();
      frame.remove();
      frame = null;
    }
    write();
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'start' || frame) return;
    void (async () => {
      report.sw = msg.sw;
      await probePageAudio();
      write();
      frame = document.createElement('iframe');
      frame.src = ENGINE_URL;
      frame.allow = 'autoplay';
      frame.style.cssText = 'position:fixed;left:16px;bottom:16px;width:340px;height:190px;z-index:2147483647;'
        + 'border:1px solid #888;border-radius:12px;background:#fff;box-shadow:0 4px 24px rgba(0,0,0,.25)';
      document.documentElement.append(frame);
      const t0 = performance.now();
      while (!report.iframe.loaded && performance.now() - t0 < 6000) await sleep(100);
      report.iframe.loadMs = report.iframe.loaded ? Math.round(performance.now() - t0) : null;
      if (!report.iframe.loaded) report.iframe.loaded = false; // CSP da página ou o navegador bloqueou o iframe
      write();
      if (!report.iframe.loaded) return;
      frame.contentWindow.postMessage({ type: 'read', ...sentences(), pageAudioRunning: report.page.audioState === 'running' },
        ENGINE_ORIGIN);
    })();
  });
})();
