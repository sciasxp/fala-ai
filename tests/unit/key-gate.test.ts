import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createKeyGate } from '../../lib/online/key-gate';

const EXT = 'chrome-extension://abcdef';
let n = 0;
const gate = createKeyGate({
  extensionOrigin: EXT,
  offscreenPath: '/offscreen.html',
  nonce: () => `n${++n}`,
  sign: async (text) => createHmac('sha256', 'segredo').update(text).digest('hex'),
});

const reader = { url: 'https://site.example/artigo', tab: true }; // o content script do Leitor
const frame = { url: `${EXT}/engine.html`, tab: true }; // o iframe do Motor, dentro da página
const offscreen = { url: `${EXT}/offscreen.html?hf=x`, tab: false };
const options = { url: `${EXT}/options.html`, tab: true };

describe('quem recebe a chave do OpenRouter', () => {
  it('o offscreen document recebe sem token', async () => {
    expect(await gate.mayReadKey(offscreen, undefined)).toBe(true);
  });

  it('o iframe do Motor recebe com o token que o Leitor pediu', async () => {
    const token = await gate.token(reader);
    expect(token).not.toBe('');
    expect(await gate.mayReadKey(frame, token)).toBe(true);
  });

  it('o iframe que um site embutiu não recebe: sem token, com token inventado ou adulterado', async () => {
    const token = await gate.token(reader);
    const [nonce, mac] = token.split('.');
    expect(await gate.mayReadKey(frame, undefined)).toBe(false);
    expect(await gate.mayReadKey(frame, '')).toBe(false);
    expect(await gate.mayReadKey(frame, 'n1.0000')).toBe(false);
    expect(await gate.mayReadKey(frame, `${nonce}x.${mac}`)).toBe(false);
    expect(await gate.mayReadKey(frame, `${token}.extra`)).toBe(false);
    expect(await gate.mayReadKey(frame, 42)).toBe(false);
  });

  it('o próprio Motor, uma página da extensão, não consegue um token', async () => {
    expect(await gate.token(frame)).toBe('');
    expect(await gate.token(options)).toBe('');
    expect(await gate.token(offscreen)).toBe('');
  });

  it('o Leitor, que roda na página, não lê a chave nem com token', async () => {
    const token = await gate.token(reader);
    expect(await gate.mayReadKey(reader, token)).toBe(false);
  });

  it('remetente sem URL, de outra extensão, ou um offscreen.html dentro de uma aba não recebe', async () => {
    const token = await gate.token(reader);
    expect(await gate.mayReadKey({ tab: true }, token)).toBe(false);
    expect(await gate.mayReadKey({ url: 'chrome-extension://outra/engine.html', tab: true }, token)).toBe(false);
    expect(await gate.mayReadKey({ url: `${EXT}/offscreen.html`, tab: true }, undefined)).toBe(false);
    expect(await gate.token({ tab: true })).toBe('');
    expect(await gate.token({ url: 'não é url', tab: true })).not.toBe(''); // content script com URL estranha ainda é página
  });

  it('cada pedido do Leitor ganha um token novo, e todos valem', async () => {
    const a = await gate.token(reader);
    const b = await gate.token(reader);
    expect(a).not.toBe(b);
    expect(await gate.mayReadKey(frame, a)).toBe(true);
    expect(await gate.mayReadKey(frame, b)).toBe(true);
  });
});
