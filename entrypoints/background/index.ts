import { browserBus } from '@/lib/browser-bus';
import { t } from '@/lib/i18n';
import { macVoices } from '@/lib/mac-speech';
import type { BackgroundMessage, ContentMessage, MacSynth, SelectionMode } from '@/lib/messages';
import { createModelKeeper, isModelId } from '@/lib/neural/downloaded-models';
import { relayInBackground } from '@/lib/offscreen-relay';
import { createKeyGate } from '@/lib/online/key-gate';
import { createOnlineSettings } from '@/lib/online/settings';
import { createSpendKeeper, isCharge, SPEND_KEY } from '@/lib/online/spend';
import { chromeTts, createSystemVoice } from './system-voice';

// Sem "/" inicial, como no spike que funcionou no Zigzag; o tipo do WXT exige a barra.
const READER_SCRIPT = 'reader.js' as '/reader.js';

const MENU: Record<string, SelectionMode> = { 'read-selection': 'only', 'read-from-selection': 'from' };

/**
 * O motor neural roda num offscreen document onde a API existe (Chrome e Zigzag): o iframe na página só toca depois
 * de um clique, e o offscreen toca sem gesto. O Safari não tem a API e fica com o iframe. O Orion tem a API, mas o
 * documento dele não toca áudio: ele é reconhecido pela falta do chrome.tts e fica com o iframe também.
 */
const hasOffscreen = () => typeof chrome !== 'undefined' && !!chrome.tts && typeof chrome.offscreen?.createDocument === 'function';
let creatingOffscreen: Promise<void> | null = null;

/** Uma mensagem ao app do Safari (SafariWebExtensionHandler). O Safari ignora o nome do destino. */
const askMac = (req: MacSynth | { type: 'voices' }): Promise<unknown> => browser.runtime.sendNativeMessage('com.sciasxp.falaai', req);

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
    }).catch((e: unknown) => {
      // O getContexts do Zigzag 1.0.0 pode não listar o offscreen aberto: se o navegador diz que já há um, ele serve.
      if (!/single offscreen/i.test(String((e as Error)?.message ?? e))) throw e;
    });
  })().finally(() => (creatingOffscreen = null));
  await creatingOffscreen;
}

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

/** A chave HMAC dos tokens do Motor, de um segredo criado uma vez e guardado (vale depois que o worker dorme). */
let hmacKey: Promise<CryptoKey> | null = null;
function engineKey(): Promise<CryptoKey> {
  hmacKey ??= (async () => {
    let { engineSecret } = await browser.storage.local.get('engineSecret');
    if (typeof engineSecret !== 'string' || !engineSecret) {
      engineSecret = hex(crypto.getRandomValues(new Uint8Array(32)));
      await browser.storage.local.set({ engineSecret });
    }
    const raw = new Uint8Array(String(engineSecret).match(/../g)!.map((h) => parseInt(h, 16)));
    return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  })();
  hmacKey.catch(() => (hmacKey = null));
  return hmacKey;
}

export default defineBackground(() => {
  const relay = relayInBackground(browserBus, ensureOffscreen);
  const toTab = (tabId: number, msg: ContentMessage) => browser.tabs.sendMessage(tabId, msg);
  const voice = createSystemVoice({ tts: chromeTts(browser.tts), toTab });
  const settings = createOnlineSettings(browser.storage.local);
  /** O histórico de gastos com vozes online: só o background grava, uma mudança por vez. */
  const spend = createSpendKeeper({
    load: async () => (await browser.storage.local.get(SPEND_KEY))[SPEND_KEY],
    save: (ledger) => browser.storage.local.set({ [SPEND_KEY]: ledger }),
    key: async () => (await settings.read()).key,
    fetch: (url, init) => fetch(url, init),
    later: (run, ms) => void setTimeout(run, ms),
    now: () => Date.now(),
  });
  void spend.resume().catch((e: unknown) => console.warn('Fala Aí: gastos pendentes', e));
  /** Os modelos naturais baixados: só o background grava, uma mudança por vez. */
  const downloaded = createModelKeeper({
    load: () => browser.storage.local.get(['neuralModel', 'neuralModels']),
    save: (items) => browser.storage.local.set(items),
  });
  /** Quem recebe a chave do OpenRouter: o offscreen, ou o iframe do Motor com o token que o Leitor lhe passou. */
  const gate = createKeyGate({
    extensionOrigin: location.origin,
    offscreenPath: '/offscreen.html',
    nonce: () => hex(crypto.getRandomValues(new Uint8Array(16))),
    sign: async (text) => hex(await crypto.subtle.sign('HMAC', await engineKey(), new TextEncoder().encode(text))),
  });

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
      void browser.action.setBadgeBackgroundColor({ tabId, color: '#A8321C' });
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

  function createMenus() {
    // Com mais de um item, o navegador agrupa tudo num submenu "Fala Aí".
    browser.contextMenus.create({ id: 'read-page', title: t('menuReadPage'), contexts: ['page'] });
    browser.contextMenus.create({ id: 'read-selection', title: t('menuReadSelection'), contexts: ['selection'] });
    browser.contextMenus.create({ id: 'read-from-selection', title: t('menuReadFrom'), contexts: ['selection'] });
  }
  // O WebKit não dispara o onInstalled numa extensão carregada junto com o navegador: no Safari os itens são refeitos a
  // cada início do background.
  if (import.meta.env.BROWSER === 'safari') void browser.contextMenus.removeAll().then(createMenus);
  else browser.runtime.onInstalled.addListener(createMenus);
  browser.contextMenus.onClicked.addListener((info, tab) => {
    if (tab?.id === undefined) return;
    const mode = MENU[String(info.menuItemId)];
    if (mode) void run(tab.id, { type: 'read-selection', mode });
    else if (info.menuItemId === 'read-page') void run(tab.id, { type: 'read-page' });
  });

  if (import.meta.env.MODE === 'e2e') {
    const falaTrace = () => relay.trace().catch(() => ['sem offscreen']);
    /** Um token como o que o Leitor recebe, para o e2e fazer o papel dele com o iframe do Motor. */
    const falaEngineToken = () => gate.token({ url: 'https://e2e.invalid/', tab: true });
    Object.assign(globalThis, { falaRun: run, falaTrace, falaEngineToken });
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
        // O Safari não tem chrome.tts: as vozes do Mac vêm do app.
        if (import.meta.env.BROWSER === 'safari') {
          void askMac({ type: 'voices' }).then(macVoices).then(sendResponse, (e: unknown) => {
            console.warn('Fala Aí: vozes do Mac', e);
            sendResponse([]);
          });
          return true;
        }
        // Sem chrome.tts (Orion), `null` manda o leitor usar o speechSynthesis da página (lib/web-speech.ts).
        if (!browser.tts) {
          sendResponse(null);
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
      case 'mac-synth':
        void askMac(msg.req).then(sendResponse, (e: unknown) => sendResponse({ error: String((e as Error)?.message ?? e) }));
        return true;
      case 'engine-kind':
        sendResponse(hasOffscreen() ? 'offscreen' : 'iframe');
        return;
      case 'online-key':
        // Só o Motor recebe a chave: o offscreen, ou o iframe com o token do Leitor. O Leitor, que roda na página, não;
        // nem um iframe do Motor que um site embutiu (lib/online/key-gate.ts).
        void gate.mayReadKey({ url: sender.url, tab: !!sender.tab }, msg.token)
          .then(async (ok) => (ok ? (await settings.read()).key : ''))
          .then(sendResponse, () => sendResponse(''));
        return true;
      case 'engine-token':
        void gate.token({ url: sender.url, tab: !!sender.tab }).then(sendResponse, () => sendResponse(''));
        return true;
      case 'open-options':
        void browser.runtime.openOptionsPage();
        return;
      case 'model-downloaded':
        if (!isModelId(msg.model)) return;
        void downloaded.register(msg.model).then(() => sendResponse(true), (e: unknown) => {
          console.warn('Fala Aí: registro da voz natural', e);
          sendResponse(false);
        });
        return true;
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
