import { browserBus } from '@/lib/browser-bus';
import { t } from '@/lib/i18n';
import type { BackgroundMessage, ContentMessage, SelectionMode } from '@/lib/messages';
import { relayInBackground } from '@/lib/offscreen-relay';
import { createSpendKeeper, isCharge, SPEND_KEY } from '@/lib/online/spend';
import { chromeTts, createSystemVoice } from './system-voice';

// Sem "/" inicial, como no spike que funcionou no Zigzag; o tipo do WXT exige a barra.
const READER_SCRIPT = 'reader.js' as '/reader.js';

const MENU: Record<string, SelectionMode> = { 'read-selection': 'only', 'read-from-selection': 'from' };

/**
 * O motor neural roda num offscreen document onde a API existe (Chrome e Zigzag): o iframe na página só toca depois
 * de um clique, e o offscreen toca sem gesto. O Safari não tem a API e fica com o iframe.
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

export default defineBackground(() => {
  const relay = relayInBackground(browserBus, ensureOffscreen);
  const toTab = (tabId: number, msg: ContentMessage) => browser.tabs.sendMessage(tabId, msg);
  const voice = createSystemVoice({ tts: chromeTts(browser.tts), toTab });
  /** O histórico de gastos com vozes online: só o background grava, uma mudança por vez. */
  const spend = createSpendKeeper({
    load: async () => (await browser.storage.local.get(SPEND_KEY))[SPEND_KEY],
    save: (ledger) => browser.storage.local.set({ [SPEND_KEY]: ledger }),
    key: async () => String((await browser.storage.local.get({ openrouterKey: '' })).openrouterKey),
    fetch: (url, init) => fetch(url, init),
    later: (run, ms) => void setTimeout(run, ms),
    now: () => Date.now(),
  });
  void spend.resume().catch((e: unknown) => console.warn('Fala Aí: gastos pendentes', e));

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
    else if (info.menuItemId === 'read-page') void run(tab.id, { type: 'read-page' });
  });

  if (import.meta.env.MODE === 'e2e') {
    const falaTrace = () => relay.trace().catch(() => ['sem offscreen']);
    Object.assign(globalThis, { falaRun: run, falaTrace });
  }

  function stopIfTab(tabId: number) {
    if (hasOffscreen()) relay.drop(tabId);
    voice.tabGone(tabId);
  }
  browser.tabs.onRemoved.addListener(stopIfTab);
  browser.tabs.onUpdated.addListener((tabId, info) => {
    if (info.status === 'loading') stopIfTab(tabId); // navegar descarta o content script
  });

  browser.runtime.onMessage.addListener((msg: BackgroundMessage, sender, sendResponse) => {
    const tabId = sender.tab?.id;
    /** A mensagem veio de uma página da extensão (o Motor, as opções), não do Leitor no site. */
    const fromExtension = !!sender.url && new URL(sender.url).origin === location.origin;
    switch (msg.type) {
      case 'voices':
        // O Safari não tem chrome.tts: só as vozes naturais. Sem resposta, o leitor ficaria esperando para sempre.
        if (!browser.tts) {
          sendResponse([]);
          return;
        }
        void voice.voices().then(sendResponse, () => sendResponse([]));
        return true; // resposta assíncrona
      case 'speak':
        if (tabId !== undefined) voice.speak(tabId, msg);
        return;
      case 'pause':
        if (tabId !== undefined) voice.pause(tabId);
        return;
      case 'resume':
        if (tabId !== undefined) voice.resume(tabId);
        return;
      case 'stop':
        if (tabId !== undefined) voice.stop(tabId);
        return;
      case 'engine-kind':
        sendResponse(hasOffscreen() ? 'offscreen' : 'iframe');
        return;
      case 'online-key':
        // Só o Motor (offscreen ou iframe da extensão) recebe a chave; o Leitor, que roda na página, não.
        if (!fromExtension) {
          sendResponse('');
          return;
        }
        void browser.storage.local.get({ openrouterKey: '' }).then((v) => sendResponse(String(v.openrouterKey)), () => sendResponse(''));
        return true;
      case 'open-options':
        void browser.runtime.openOptionsPage();
        return;
      case 'online-charge':
        if (!isCharge(msg.charge) || typeof msg.reading?.id !== 'string') {
          sendResponse(null);
          return;
        }
        void spend.record({ id: msg.reading.id, title: String(msg.reading.title).slice(0, 300), site: String(msg.reading.site) }, msg.charge)
          .then(sendResponse, () => sendResponse(null));
        return true;
      case 'spend-clear':
        if (!fromExtension) return;
        void spend.clear().then(() => sendResponse(true), () => sendResponse(false));
        return true;
    }
  });
});
