// Textos da interface vêm de public/_locales (pt_BR, es, en), no idioma do navegador da pessoa.

import { browser } from 'wxt/browser';

export type MessageKey = keyof typeof import('../public/_locales/pt_BR/messages.json');

export function t(key: MessageKey, ...subs: (string | number)[]): string {
  return browser.i18n.getMessage(key, subs.map(String)) || key;
}

/** Idioma da interface (do navegador), para formatar números e nomes de idioma. */
export const uiLang = (): string => browser.i18n.getUILanguage() || 'pt-BR';
