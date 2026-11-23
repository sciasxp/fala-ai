import { t } from '@/lib/i18n';
import type { BackgroundMessage, ContentMessage, OffscreenRequest, SelectionMode, VoiceInfo } from '@/lib/messages';

// Sem "/" inicial, como no spike que funcionou no Zigzag; o tipo do WXT exige a barra.
const READER_SCRIPT = 'reader.js' as '/reader.js';

const MENU: Record<string, SelectionMode> = { 'read-selection': 'only', 'read-from-selection': 'from' };

/**
 * O motor neural roda num offscreen document onde a API existe (Chrome): o iframe na página só toca depois de um
 * clique, e o offscreen toca sem gesto. O Zigzag não tem a API e fica com o iframe.
 */
const hasOffscreen = () => typeof chrome !== 'undefined' && typeof chrome.offscreen?.createDocument === 'function';
let creatingOffscreen: Promise<void> | null = null;

async function ensureOffscreen() {
  const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType] });
  if (open.length) return;
  creatingOffscreen ??= (async () => {
    let url = 'offscreen.html';
    // No e2e, o modelo vem do servidor local: o Playwright não intercepta os pedidos do offscreen.
    if (import.meta.env.MODE === 'e2e') {
      const { e2eHf } = await chrome.storage.local.get('e2eHf');
      if (e2eHf) url += `?hf=${encodeURIComponent(String(e2eHf))}`;
    }
    await chrome.offscreen.createDocument({
      url,
      // WORKERS junto: só com AUDIO_PLAYBACK, o documento fecha depois de 30 s sem som, no meio de um download.
      reasons: ['AUDIO_PLAYBACK' as chrome.offscreen.Reason, 'WORKERS' as chrome.offscreen.Reason],
      justification: 'Voz natural: sintetiza a fala com o modelo local e toca o áudio da leitura.',
    });
  })().finally(() => (creatingOffscreen = null));
  await creatingOffscreen;
}

/** Manda ao offscreen, se ele existir (sem ele, não há o que avisar). */
const toOffscreen = (msg: OffscreenRequest) => browser.runtime.sendMessage(msg);

export default defineBackground(() => {
  let speakingTabId: number | null = null;

  const toTab = (tabId: number, msg: ContentMessage) => browser.tabs.sendMessage(tabId, msg);

  /** Garante o leitor na aba e entrega a mensagem. */
  async function run(tabId: number, msg: ContentMessage) {
    try {
      // Sempre injeta; o leitor ignora uma segunda injeção. Não dá para depender de outra forma de saber se
      // ele já está na página: no Zigzag uma mensagem sem receptor nunca é respondida, e uma checagem de
      // variável global achou o marcador de outra extensão (o spike).
      // insertCSS não é bloqueado pelo CSP da página, ao contrário de um <style> injetado.
      await browser.scripting.insertCSS({ target: { tabId }, files: ['highlight.css'] });
      await browser.scripting.executeScript({ target: { tabId }, files: [READER_SCRIPT] });
      await toTab(tabId, msg);
      void browser.action.setBadgeText({ tabId, text: '' });
    } catch (e) {
      // Ex.: chrome://, loja de extensões, PDF nativo. Sinaliza no ícone em vez de falhar em silêncio.
      console.warn('Fala Aí: não foi possível ler esta página', e);
      void browser.action.setBadgeBackgroundColor({ tabId, color: '#C2410C' });
      void browser.action.setBadgeText({ tabId, text: '!' });
      void browser.action.setTitle({ tabId, title: t('badgeCannotRead') });
    }
  }

  browser.action.onClicked.addListener((tab) => {
    if (tab.id !== undefined) void run(tab.id, { type: 'toggle' });
  });

  browser.commands.onCommand.addListener((command, tab) => {
    if (command === 'focus-player' && tab?.id !== undefined) void run(tab.id, { type: 'focus' });
  });

  browser.runtime.onInstalled.addListener(() => {
    // Com mais de um item, o navegador agrupa tudo num submenu "Fala Aí".
    browser.contextMenus.create({ id: 'read-page', title: t('menuReadPage'), contexts: ['page'] });
    browser.contextMenus.create({ id: 'read-selection', title: t('menuReadSelection'), contexts: ['selection'] });
    browser.contextMenus.create({ id: 'read-from-selection', title: t('menuReadFrom'), contexts: ['selection'] });
  });
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (tab?.id === undefined) return;
    const mode = MENU[String(info.menuItemId)];
    if (mode) void run(tab.id, { type: 'read-selection', mode });
    else if (info.menuItemId === 'read-page') void run(tab.id, { type: 'toggle' });
  });

  if (import.meta.env.MODE === 'e2e') {
    const falaTrace = () => toOffscreen({ target: 'offscreen', type: 'trace' }).catch(() => ['sem offscreen']);
    Object.assign(globalThis, { falaRun: run, falaTrace });
  }

  function stopIfTab(tabId: number) {
    if (hasOffscreen()) void toOffscreen({ target: 'offscreen', type: 'drop', tabId }).catch(() => {});
    if (tabId !== speakingTabId) return;
    browser.tts.stop();
    speakingTabId = null;
  }
  browser.tabs.onRemoved.addListener(stopIfTab);
  browser.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status === 'loading') stopIfTab(tabId); // navegar descarta o content script
  });

  let ttsPaused = false;
  browser.runtime.onMessage.addListener((msg: BackgroundMessage, sender, sendResponse) => {
    const tabId = sender.tab?.id;
    switch (msg.type) {
      case 'voices':
        void getVoicesReady().then(sendResponse);
        return true; // resposta assíncrona
      case 'speak':
        if (tabId === undefined) return;
        speakingTabId = tabId;
        // O Chromium continua pausado ao receber uma fala nova e só a põe na fila: depois de uma pausa, para antes.
        if (ttsPaused) browser.tts.stop();
        ttsPaused = false;
        browser.tts.speak(msg.text, {
          voiceName: msg.voiceName || undefined,
          lang: msg.voiceName ? undefined : msg.lang,
          rate: msg.rate,
          volume: msg.volume,
          enqueue: false,
          onEvent: (e) => {
            const event = { type: e.type, charIndex: e.charIndex, length: e.length, errorMessage: e.errorMessage };
            toTab(tabId, { type: 'speech-event', id: msg.id, event }).catch(() => stopIfTab(tabId));
          },
        });
        return;
      case 'pause':
        browser.tts.pause();
        ttsPaused = true;
        return;
      case 'resume':
        browser.tts.resume();
        ttsPaused = false;
        return;
      case 'stop':
        browser.tts.stop();
        ttsPaused = false;
        speakingTabId = null;
        return;
      case 'engine-kind':
        sendResponse(hasOffscreen() ? 'offscreen' : 'iframe');
        return;
      case 'engine':
        if (tabId === undefined) return;
        ensureOffscreen()
          .then(() => toOffscreen({ target: 'offscreen', type: 'request', tabId, req: msg.req }))
          .then(() => sendResponse({}), (e: unknown) => sendResponse({ error: String((e as Error)?.message ?? e) }));
        return true;
      case 'engine-reset':
        if (tabId !== undefined) void toOffscreen({ target: 'offscreen', type: 'drop', tabId }).catch(() => {});
        return;
      case 'offscreen-out':
        // A aba fechou ou navegou: o offscreen esquece a reprodução dela.
        toTab(msg.tabId, { type: 'engine', msg: msg.msg }).catch(
          () => void toOffscreen({ target: 'offscreen', type: 'drop', tabId: msg.tabId }).catch(() => {}),
        );
        return;
    }
  });
});

// No macOS a lista chega vazia logo após o service worker iniciar: as vozes carregam de forma assíncrona.
async function getVoicesReady(timeoutMs = 3000): Promise<VoiceInfo[]> {
  const end = Date.now() + timeoutMs;
  let voices = await browser.tts.getVoices();
  while (!voices.length && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 100));
    voices = await browser.tts.getVoices();
  }
  return voices.map((v) => ({
    voiceName: v.voiceName ?? '',
    lang: v.lang ?? '',
    remote: v.remote ?? false,
    eventTypes: (v.eventTypes ?? []) as string[],
  }));
}
