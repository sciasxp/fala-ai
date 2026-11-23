// Conta quantas vezes o service worker iniciou na sessão (risco: MV3 encerrar o SW no meio da leitura).
chrome.storage.session.get({ swBoots: 0 }).then(({ swBoots }) =>
  chrome.storage.session.set({ swBoots: swBoots + 1 })
);

let speakingTabId = null;

async function toggle(tabId) {
  // insertCSS não é bloqueado pelo CSP da página, ao contrário de um <style> injetado.
  await chrome.scripting.insertCSS({ target: { tabId }, files: ['highlight.css'] });
  await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
  await chrome.tabs.sendMessage(tabId, { type: 'toggle' });
}
self.falaToggle = toggle; // usado pelos testes automatizados

// No macOS a lista chega vazia logo após o SW iniciar; as vozes carregam de forma assíncrona.
async function getVoicesReady(timeoutMs = 3000) {
  const end = Date.now() + timeoutMs;
  let voices = await chrome.tts.getVoices();
  while (!voices.length && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 100));
    voices = await chrome.tts.getVoices();
  }
  return voices;
}
self.falaVoices = getVoicesReady;

chrome.action.onClicked.addListener((tab) => toggle(tab.id));

function stopIfTab(tabId) {
  if (tabId === speakingTabId) {
    chrome.tts.stop();
    speakingTabId = null;
  }
}
chrome.tabs.onRemoved.addListener(stopIfTab);
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading') stopIfTab(tabId); // navegação mata o content script
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = sender.tab?.id;
  switch (msg.type) {
    case 'voices':
      getVoicesReady().then((voices) =>
        sendResponse(voices.map(({ voiceName, lang, remote, eventTypes }) =>
          ({ voiceName, lang, remote, eventTypes })))
      );
      return true;
    case 'speak':
      speakingTabId = tabId;
      chrome.tts.speak(msg.text, {
        voiceName: msg.voiceName || undefined,
        lang: msg.voiceName ? undefined : msg.lang,
        rate: msg.rate,
        volume: msg.volume,
        enqueue: false,
        onEvent: (e) => {
          chrome.tabs.sendMessage(tabId, {
            type: 'tts-event',
            id: msg.id,
            event: { type: e.type, charIndex: e.charIndex, length: e.length, errorMessage: e.errorMessage },
          }).catch(() => stopIfTab(tabId));
        },
      });
      break;
    case 'pause': chrome.tts.pause(); break;
    case 'resume': chrome.tts.resume(); break;
    case 'stop': chrome.tts.stop(); speakingTabId = null; break;
    case 'diag':
      chrome.storage.session.get({ swBoots: 0 }).then(sendResponse);
      return true;
  }
});
