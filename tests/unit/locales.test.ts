import { describe, expect, it } from 'vitest';
import en from '../../public/_locales/en/messages.json';
import es from '../../public/_locales/es/messages.json';
import pt from '../../public/_locales/pt_BR/messages.json';

type Messages = Record<string, { message: string; placeholders?: Record<string, unknown> }>;
const locales: Record<string, Messages> = { pt_BR: pt, es, en };

describe('_locales', () => {
  it.each(['es', 'en'])('%s tem exatamente as mesmas chaves que pt_BR', (loc) => {
    expect(Object.keys(locales[loc]!).sort()).toEqual(Object.keys(pt).sort());
  });

  it.each(Object.keys(locales))('%s usa os mesmos placeholders que pt_BR, sem mensagem vazia', (loc) => {
    for (const [key, base] of Object.entries(pt as Messages)) {
      const m = locales[loc]![key]!;
      expect(m.message.trim(), key).not.toBe('');
      expect(Object.keys(m.placeholders ?? {}).sort(), key).toEqual(Object.keys(base.placeholders ?? {}).sort());
      for (const name of Object.keys(base.placeholders ?? {})) expect(m.message, key).toContain(`$${name.toUpperCase()}$`);
    }
  });

  // A pílula tem cerca de 160 px para o status (≈ 25 caracteres a 13 px): texto maior é cortado com reticências.
  it.each(Object.keys(locales))('%s: textos que cabem na pílula têm até 24 caracteres', (loc) => {
    for (const key of ['statusLoading', 'statusNoVoices', 'noText', 'statusEnded', 'timeLeftUnderMinute', 'statusNatural']) {
      expect(locales[loc]![key]!.message.length, key).toBeLessThanOrEqual(24);
    }
  });
});
