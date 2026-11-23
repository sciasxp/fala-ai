// Spike neural: o clique no ícone injeta o content script e manda junto o que o service worker enxerga.
// Mesmo padrão do Fala Aí no Zigzag: sempre injeta (o content script se protege de duas injeções) e só depois envia.

async function swProbe() {
  const probe = {
    isServiceWorker: typeof ServiceWorkerGlobalScope !== 'undefined' && self instanceof ServiceWorkerGlobalScope,
    hasDocument: typeof document !== 'undefined',
    offscreen: typeof chrome.offscreen !== 'undefined',
    wasm: typeof WebAssembly === 'object',
    gpu: typeof navigator.gpu !== 'undefined',
    adapter: null,
    audioContext: typeof AudioContext !== 'undefined',
    cores: navigator.hardwareConcurrency,
    ua: navigator.userAgent,
  };
  try {
    const a = probe.gpu ? await navigator.gpu.requestAdapter() : null;
    probe.adapter = a ? (a.info?.vendor || a.info?.architecture || 'sim') : null;
  } catch (e) {
    probe.adapter = `erro: ${e}`;
  }
  return probe;
}

chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
    await chrome.tabs.sendMessage(tab.id, { type: 'start', sw: await swProbe() });
  } catch (e) {
    console.warn('spike neural: não deu para injetar', e);
    void chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
  }
});
