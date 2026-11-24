// O barramento do relay do offscreen sobre as APIs reais do navegador.

import { browser } from 'wxt/browser';
import type { Bus } from './offscreen-relay';

export const browserBus: Bus = {
  send: (msg) => browser.runtime.sendMessage(msg),
  toTab: (tabId, msg) => browser.tabs.sendMessage(tabId, msg),
  onMessage(listener) {
    browser.runtime.onMessage.addListener(listener);
    return () => browser.runtime.onMessage.removeListener(listener);
  },
};
