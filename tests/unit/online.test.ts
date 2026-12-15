import { describe, expect, it, vi } from 'vitest';
import { createMotor } from '../../entrypoints/engine/core';
import type { EngineMessage } from '../../lib/messages';
import type { NaturalModel } from '../../entrypoints/engine/models/model';
import { createOnline, type OnlinePorts } from '../../entrypoints/engine/models/online';
import {
  DEFAULT_ONLINE_MODEL, isOnlineVoice, onlineModel, onlineVoiceName, onlineVoices, onlineVoiceTitle, OPENROUTER_MODELS,
  parseOnlineVoice,
} from '../../lib/online/catalog';
import {
  OPENROUTER_SPEECH_URL, onlineProblem, pcm16ToFloat32, pcmRate, problemOfStatus, speechAudio, speechRequest,
} from '../../lib/online/openrouter';

const MAI = 'microsoft/mai-voice-2.1';
const GEMINI = 'google/gemini-3.8-flash-tts';
const FISH = 'fish-audio/s3-pro:free';
const LUANA = onlineVoiceName(MAI, 'pt-BR-Luana:MAI-Voice-2.1');
const KORE = onlineVoiceName(GEMINI, 'Kore');
const FISH_VOICE = onlineVoiceName(FISH, '');

/** PCM de 16 bits little-endian com estas amostras. */
function pcm(samples: number[]): ArrayBuffer {
  const view = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((s, i) => view.setInt16(i * 2, s, true));
  return view.buffer;
}

const audioResponse = (body: ArrayBuffer, type = 'audio/mpeg') =>
  new Response(body, { status: 200, headers: { 'Content-Type': type, 'X-Generation-Id': 'gen-tts-1' } });

describe('catálogo online', () => {
  it('o nome da voz leva provedor, modelo e voz, e volta inteiro', () => {
    expect(LUANA).toBe('online:openrouter:microsoft/mai-voice-2.1#pt-BR-Luana:MAI-Voice-2.1');
    expect(isOnlineVoice(LUANA)).toBe(true);
    expect(isOnlineVoice('neural:kt_beatriz')).toBe(false);
    expect(parseOnlineVoice(LUANA)).toEqual({ provider: 'openrouter', model: MAI, voice: 'pt-BR-Luana:MAI-Voice-2.1' });
    expect(parseOnlineVoice(FISH_VOICE)).toEqual({ provider: 'openrouter', model: FISH, voice: '' });
    expect(parseOnlineVoice('online:outro:x#y')).toBeUndefined();
  });

  it('modelo fora do catálogo volta ao padrão (MAI, o único com vozes próprias de pt-BR)', () => {
    expect(DEFAULT_ONLINE_MODEL).toBe(MAI);
    expect(onlineModel('openai/gpt-tts-velho').id).toBe(MAI);
    expect(onlineModel(undefined).id).toBe(MAI);
    expect(onlineModel(GEMINI).id).toBe(GEMINI);
  });

  it('o Gemini e o HeyGen pedem PCM; os outros, mp3', () => {
    expect(OPENROUTER_MODELS.map((m) => [m.id, m.format])).toEqual([
      [MAI, 'mp3'], [GEMINI, 'pcm'], [FISH, 'mp3'], ['heygen/heygen-voice-1-turbo:free', 'pcm'],
    ]);
  });

  it('título: o nome da voz do MAI sem locale nem modelo; o do Gemini como é; o do modelo quando ele não tem vozes', () => {
    expect(onlineVoiceTitle(LUANA)).toBe('Luana');
    expect(onlineVoiceTitle(KORE)).toBe('Kore');
    expect(onlineVoiceTitle(FISH_VOICE)).toBe('Fish Audio S3 Pro');
  });

  it('vozes do MAI só no idioma delas; as do Gemini e a do Fish em qualquer idioma, sem região', () => {
    const pt = onlineVoices(MAI, 'pt-BR');
    expect(pt.map((v) => onlineVoiceTitle(v.voiceName))).toEqual(['Luana', 'Caio', 'Pedro', 'Rafael', 'Harper', 'Grant']);
    expect(pt.every((v) => v.lang === 'pt-BR' && v.remote && !v.eventTypes.includes('word'))).toBe(true);
    expect(onlineVoices(MAI, 'es').map((v) => v.lang)).toEqual(['es-MX', 'es-MX', 'es-MX', 'es-MX', 'es-ES']);
    expect(onlineVoices(MAI, 'fr-FR')).toEqual([]);
    const gemini = onlineVoices(GEMINI, 'es-AR');
    expect(gemini).toHaveLength(8);
    expect(gemini.every((v) => v.lang === 'es')).toBe(true);
    expect(onlineVoices(FISH, 'en-US').map((v) => [v.voiceName, v.lang])).toEqual([[FISH_VOICE, 'en']]);
  });
});

describe('pedido ao OpenRouter', () => {
  it('POST com a chave (sem espaços), o modelo, o texto e o formato; sem velocidade', () => {
    const { url, init } = speechRequest(' sk-or-abc\n', KORE, 'Olá.');
    expect(url).toBe(OPENROUTER_SPEECH_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ Authorization: 'Bearer sk-or-abc', 'Content-Type': 'application/json' });
    expect(JSON.parse(String(init.body))).toEqual({ model: GEMINI, input: 'Olá.', response_format: 'pcm', voice: 'Kore' });
  });

  it('modelo sem vozes: o pedido vai sem `voice`', () => {
    expect(JSON.parse(String(speechRequest('k', FISH_VOICE, 'Oi.').init.body))).toEqual({ model: FISH, input: 'Oi.', response_format: 'mp3' });
  });

  it('voz que não é online: erro, sem pedido', () => {
    expect(() => speechRequest('k', 'neural:pf_dora', 'Oi.')).toThrow(/^online-other:/);
  });

  it('taxa do PCM pelo Content-Type; sem ela, 24 kHz', () => {
    expect(pcmRate('audio/pcm;rate=44100;channels=1')).toBe(44_100);
    expect(pcmRate('audio/pcm; Rate = 16000')).toBe(16_000);
    expect(pcmRate('audio/pcm')).toBe(24_000);
    expect(pcmRate(null)).toBe(24_000);
  });

  it('PCM de 16 bits vira amostras de -1 a 1; byte sobrando sai', () => {
    expect([...pcm16ToFloat32(pcm([0, 16384, -32768, 32767]))]).toEqual([0, 0.5, -1, 32767 / 32768]);
    expect(pcm16ToFloat32(new ArrayBuffer(5))).toHaveLength(2);
  });

  it('motivo pelo status: 401/403 chave, 402 créditos, o resto outro', () => {
    expect([401, 403, 402, 400, 429, 500].map(problemOfStatus)).toEqual(['key', 'key', 'credits', 'other', 'other', 'other']);
    expect(onlineProblem('online-credits: HTTP 402 …')).toBe('credits');
    expect(onlineProblem('a voz natural não respondeu')).toBeUndefined();
  });

  it('resposta de erro vira erro com o motivo e o começo do corpo', async () => {
    const res = new Response('{"error":{"message":"Insufficient credits"}}', { status: 402 });
    await expect(speechAudio(res, LUANA, vi.fn())).rejects.toThrow(/^online-credits: HTTP 402 .*Insufficient credits/);
  });

  it('Gemini: o PCM é convertido aqui, na taxa declarada; mp3 vai para o decode', async () => {
    const decode = vi.fn(async () => ({ audio: new Float32Array(3), sampleRate: 48_000 }));
    const gem = await speechAudio(audioResponse(pcm([16384]), 'audio/pcm;rate=24000'), KORE, decode);
    expect([...gem.audio]).toEqual([0.5]);
    expect(gem.sampleRate).toBe(24_000);
    expect(decode).not.toHaveBeenCalled();
    const mp3 = await speechAudio(audioResponse(new ArrayBuffer(10)), LUANA, decode);
    expect(mp3.sampleRate).toBe(48_000);
    expect(decode).toHaveBeenCalledOnce();
  });

  it('mp3 ilegível: erro "outro"', async () => {
    const decode = vi.fn(async () => {
      throw new Error('EncodingError');
    });
    await expect(speechAudio(audioResponse(new ArrayBuffer(10)), LUANA, decode)).rejects.toThrow(/^online-other: áudio ilegível \(10 bytes\)/);
  });
});

describe('voz online no Motor', () => {
  function ports(opts: { key?: string; fail?: () => Response | Promise<Response> } = {}) {
    const requests: { url: string; body: unknown }[] = [];
    const p: OnlinePorts = {
      key: async () => opts.key ?? 'sk-or-abc',
      fetch: async (url, init) => {
        requests.push({ url, body: JSON.parse(String(init.body)) });
        return opts.fail ? opts.fail() : audioResponse(new ArrayBuffer(8));
      },
      decode: async () => ({ audio: Float32Array.from({ length: 4800 }, (_, i) => Math.sin(i / 5)), sampleRate: 48_000 }),
    };
    return { p, requests };
  }

  it('um trecho por frase, sem eventos de palavra', async () => {
    const { p, requests } = ports();
    const parts = await createOnline(p).parts('Olá.', 'pt-BR', LUANA, 1);
    expect(parts).toHaveLength(1);
    const chunk = await parts[0]!;
    expect(chunk).toMatchObject({ sampleRate: 48_000, events: [] });
    expect(requests).toEqual([{ url: OPENROUTER_SPEECH_URL, body: { model: MAI, input: 'Olá.', response_format: 'mp3', voice: 'pt-BR-Luana:MAI-Voice-2.1' } }]);
  });

  it('o trecho leva o custo estimado: caracteres, segundos de áudio e o id da geração', async () => {
    const { p } = ports();
    const online = createOnline(p);
    const mai = await (await online.parts('Olá, tudo bem?', 'pt-BR', LUANA, 1))[0]!;
    expect(mai.charge).toEqual({ model: MAI, chars: 14, seconds: 0.1, usd: expect.closeTo(0.000308, 9), generationId: 'gen-tts-1' });
    const fish = await (await online.parts('Olá.', 'pt-BR', FISH_VOICE, 1))[0]!;
    expect(fish.charge).toMatchObject({ model: FISH, usd: 0 });
  });

  it('sem chave: erro "key" sem pedido', async () => {
    const { p, requests } = ports({ key: '' });
    const [part] = await createOnline(p).parts('Olá.', 'pt-BR', LUANA, 1);
    await expect(part).rejects.toThrow(/^online-key:/);
    expect(requests).toHaveLength(0);
  });

  it('falha de rede: erro "outro"; a próxima tentativa pede de novo', async () => {
    let fails = true;
    const { p, requests } = ports({
      fail: () => {
        if (fails) throw new TypeError('Failed to fetch');
        return audioResponse(new ArrayBuffer(8));
      },
    });
    const online = createOnline(p);
    await expect((await online.parts('Olá.', 'pt-BR', LUANA, 1))[0]).rejects.toThrow(/^online-other: rede: Failed to fetch/);
    fails = false;
    await expect((await online.parts('Olá.', 'pt-BR', LUANA, 1))[0]).resolves.toMatchObject({ events: [] });
    expect(requests).toHaveLength(2);
  });

  it('a mesma frase não é paga duas vezes (trocar a velocidade refaz a síntese no Motor)', async () => {
    const { p, requests } = ports();
    const online = createOnline(p);
    await (await online.parts('Olá.', 'pt-BR', LUANA, 1))[0];
    await (await online.parts('Olá.', 'pt-BR', LUANA, 1.5))[0];
    expect(requests).toHaveLength(1);
    await (await online.parts('Olá.', 'pt-BR', KORE, 1))[0];
    expect(requests).toHaveLength(2);
  });

  const unused = (): NaturalModel => ({
    parts: async () => {
      throw new Error('modelo natural não devia ser chamado');
    },
    synth: async () => [],
    prepare: async () => {},
  });

  it('o Motor manda a voz online inteira a ela, a 1×, e acelera o áudio ele mesmo', async () => {
    const { p } = ports();
    const online = createOnline(p);
    const spy = vi.spyOn(online, 'synth');
    const motor = createMotor({ models: { kokoro: unused(), kitten: unused(), gepard: unused() }, online, cache: { store: async () => {} } });
    const [chunk] = await motor.synth('Olá.', 'pt-BR', LUANA, 2);
    expect(spy).toHaveBeenCalledWith('Olá.', 'pt-BR', LUANA, 1);
    expect(chunk!.audio.length).toBe(2400); // 4800 amostras a 2×
  });

  it('o Motor avisa o custo de cada frase ao Leitor uma vez só, mesmo que a velocidade mude', async () => {
    let played = 0;
    vi.stubGlobal('AudioContext', class {
      state = 'running';
      currentTime = 0;
      destination = {};
      createGain = () => ({ gain: { value: 1 }, connect() {} });
      createBuffer = (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
      createBufferSource = () => ({ connect() {}, disconnect() {}, start: () => void played++, stop() {} });
      resume = async () => {};
    });
    const { p } = ports();
    const motor = createMotor({ models: { kokoro: unused(), kitten: unused(), gepard: unused() }, online: createOnline(p), cache: { store: async () => {} } });
    const out: EngineMessage[] = [];
    const host = motor.createEngineHost((m) => void out.push(m));
    const speakAt = (id: number, speed: number) =>
      host({ to: 'fala-engine', type: 'speak', id, text: 'Olá.', lang: 'pt-BR', voice: LUANA, speed, volume: 1, next: ['Tchau.'] });
    speakAt(1, 1);
    await vi.waitFor(() => expect(out.filter((m) => m.type === 'charge')).toHaveLength(2)); // a frase e a antecipada
    speakAt(2, 1.5);
    await vi.waitFor(() => expect(played).toBe(2)); // a frase de novo, a 1,5×
    host({ to: 'fala-engine', type: 'stop' });
    expect(out.filter((m) => m.type === 'charge').map((m) => m.type === 'charge' && m.charge.chars)).toEqual([4, 6]);
    vi.unstubAllGlobals();
  });

  it('Motor sem vozes online: a voz online falha com motivo claro', async () => {
    const motor = createMotor({ models: { kokoro: unused(), kitten: unused(), gepard: unused() }, cache: { store: async () => {} } });
    await expect(motor.synth('Olá.', 'pt-BR', LUANA, 1)).rejects.toThrow('vozes online indisponíveis');
  });
});
