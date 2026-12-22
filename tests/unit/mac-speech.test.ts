import { expect, it, vi } from 'vitest';
import { macChunk, macLink, macVoices } from '../../lib/mac-speech';
import type { EngineMessage } from '../../lib/messages';
import { groupVoices, pickVoice, voiceLabel } from '../../lib/voices';

const answer = {
  audio: Buffer.from(new Int16Array([0, 16384, -32768]).buffer).toString('base64'),
  sampleRate: 2,
  words: [{ sample: 1, charIndex: 5, length: 6 }],
};

it('áudio Int16 em base64 vira o trecho, com as palavras em segundos', () => {
  const chunk = macChunk(answer)!;
  expect([...chunk.audio]).toEqual([0, 0.5, -1]);
  expect(chunk.events).toEqual([{ at: 0.5, event: { type: 'word', charIndex: 5, length: 6 } }]);
});

it('frase sem som é nula; o erro do app, ou a falta de resposta, é lançado', () => {
  expect(macChunk({ audio: '', sampleRate: 0, words: [] })).toBeNull();
  expect(() => macChunk({ error: 'a voz do Mac não respondeu' })).toThrow('a voz do Mac não respondeu');
  expect(() => macChunk(undefined)).toThrow('não respondeu');
});

it('as vozes do app entram no seletor como as do sistema no Chrome', () => {
  const voices = macVoices({ voices: [
    { voiceName: 'Eddy (pt-BR)', lang: 'pt-BR' }, { voiceName: 'Luciana (pt-BR)', lang: 'pt-BR' },
    { voiceName: 'Luciana (Aprimorada) (pt-BR)', lang: 'pt-BR' }, { voiceName: 'Ava (Premium) (en-US)', lang: 'en-US' },
  ] });
  expect(pickVoice(voices, 'pt-BR', {})).toBe('Luciana (Aprimorada) (pt-BR)');
  expect(groupVoices(voices, 'pt-BR').primary[0]!.voices.map((v) => voiceLabel(v))).toEqual(['Luciana (Aprimorada, Brasil)']);
  expect(macVoices(undefined)).toEqual([]);
});

it('a ligação responde cada pedido de síntese com o trecho ou a falha', async () => {
  const out: EngineMessage[] = [];
  const ask = vi.fn().mockResolvedValueOnce(answer).mockRejectedValueOnce(new Error('sem app'));
  const send = await macLink(ask).open((m) => void out.push(m));
  const synth = { to: 'fala-engine', type: 'synth', text: 'Olá.', voice: 'Luciana (pt-BR)', lang: 'pt-BR', speed: 1 } as const;
  void send({ ...synth, synth: 1 });
  void send({ ...synth, synth: 2 });
  await vi.waitFor(() => expect(out).toHaveLength(2));
  expect(ask).toHaveBeenCalledWith({ type: 'synth', text: 'Olá.', voice: 'Luciana (pt-BR)', lang: 'pt-BR', speed: 1 });
  expect(out).toMatchObject([{ type: 'chunk', synth: 1, last: true }, { type: 'synth-failed', synth: 2, error: 'sem app' }]);
});
