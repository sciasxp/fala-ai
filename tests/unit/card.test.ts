import { describe, expect, it } from 'vitest';
import { createCard, type CardSource } from '../../lib/card';

type Speech = { -readonly [K in keyof CardSource['narration']['state']]: CardSource['narration']['state'][K] };

function setup() {
  const speech: Speech = { i: 0, playing: false, error: null, heard: 0, heardMs: 0 };
  const page = { total: 5, loading: false };
  const card = createCard({ narration: { state: speech }, total: () => page.total, loading: () => page.loading });
  return { card, speech, page };
}

const kind = (card: ReturnType<typeof setup>['card']) => card.message()?.kind ?? null;

describe('cartão: mensagens e o que as limpa', () => {
  it('sem vozes: erro com "tentar de novo", até as vozes aparecerem', () => {
    const { card } = setup();
    card.noVoices();
    expect(card.message()).toEqual({ kind: 'noVoices', tone: 'error', action: 'retry' });
    card.textLoaded();
    card.played();
    card.dismissed();
    card.closed();
    expect(kind(card)).toBe('noVoices');
    card.voicesFound();
    expect(card.message()).toBeNull();
  });

  it('nada selecionado: erro com "ler a página", até texto novo ou play', () => {
    const { card } = setup();
    card.nothingSelected();
    expect(card.message()).toEqual({ kind: 'nothingSelected', tone: 'error', action: 'readPage' });
    card.dismissed();
    card.closed();
    card.voiceChosen();
    expect(kind(card)).toBe('nothingSelected');
    card.textLoaded();
    expect(card.message()).toBeNull();
    card.nothingSelected();
    card.played();
    expect(card.message()).toBeNull();
  });

  it('1º download falhou: erro com "tentar de novo" e "entendi", até a pessoa agir', () => {
    const { card, speech } = setup();
    for (const clear of ['dismissed', 'textLoaded', 'played', 'downloadStarted'] as const) {
      card.downloadFailed(true);
      expect(card.message()).toEqual({ kind: 'downloadFailed', tone: 'error', action: 'retryOrDismiss', first: true });
      card[clear]();
      expect(card.message(), clear).toBeNull();
    }
    card.downloadFailed(true);
    card.closed();
    card.voiceChosen();
    Object.assign(speech, { playing: true }); // a leitura anda: o cartão não some sozinho
    expect(kind(card)).toBe('downloadFailed');
  });

  it('"entendi" no erro de download dispensa só o que está à vista', () => {
    const { card } = setup();
    card.fellBack('Luciana');
    card.downloadFailed(true);
    card.dismissed();
    expect(kind(card)).toBe('fallback');
  });

  it('download falhou com outro modelo baixado: aviso dispensável', () => {
    for (const clear of ['dismissed', 'voiceChosen', 'textLoaded', 'closed'] as const) {
      const { card, speech } = setup();
      card.downloadFailed(false);
      expect(card.message()).toEqual({ kind: 'downloadFailed', tone: 'warning', action: 'dismiss', first: false });
      card.played();
      Object.assign(speech, { playing: true }); // o aviso não some quando a fala recomeça
      expect(kind(card)).toBe('downloadFailed');
      card[clear]();
      expect(card.message(), clear).toBeNull();
    }
  });

  it('troca para a voz do sistema: aviso com o nome da voz, dispensável', () => {
    for (const clear of ['dismissed', 'voiceChosen', 'textLoaded', 'closed'] as const) {
      const { card, speech } = setup();
      card.fellBack('Luciana');
      expect(card.message()).toEqual({ kind: 'fallback', tone: 'warning', action: 'dismiss', voice: 'Luciana' });
      card.played();
      Object.assign(speech, { playing: true, started: true });
      expect(kind(card)).toBe('fallback');
      card[clear]();
      expect(card.message(), clear).toBeNull();
    }
  });

  it('voz online que falhou: o aviso leva o motivo', () => {
    const { card } = setup();
    card.fellBack('Luciana', 'credits');
    expect(card.message()).toEqual({ kind: 'fallback', tone: 'warning', action: 'dismiss', voice: 'Luciana', online: 'credits' });
  });

  it('download que recomeça não apaga os outros erros', () => {
    const { card } = setup();
    card.nothingSelected();
    card.downloadStarted();
    expect(kind(card)).toBe('nothingSelected');
  });

  it('erro de fala: vem da Narração, com "Entendi", e segue a regra dela', () => {
    const { card, speech } = setup();
    speech.error = 'speech';
    expect(card.message()).toEqual({ kind: 'speechError', tone: 'error', action: 'dismiss' });
    speech.error = null;
    expect(card.message()).toBeNull();
  });

  it('áudio bloqueado: pede o clique no play, sem botão (o play é a ação)', () => {
    const { card, speech } = setup();
    speech.error = 'autoplay';
    expect(card.message()).toEqual({ kind: 'autoplayBlocked', tone: 'info', action: null });
  });

  it('resumo do fim: frases e tempo ouvidos; nenhuma frase ouvida, sem resumo', () => {
    const { card, speech } = setup();
    Object.assign(speech, { i: 5, heard: 4, heardMs: 12_000 });
    expect(card.message()).toEqual({ kind: 'summary', tone: 'info', action: null, sentences: 4, ms: 12_000 });
    speech.heard = 0;
    expect(card.message()).toBeNull();
    Object.assign(speech, { heard: 4, playing: true }); // ouvir de novo: ainda não é o fim
    expect(card.message()).toBeNull();
  });

  it('página sem texto: info, só depois de carregar as vozes', () => {
    const { card, page } = setup();
    page.total = 0;
    page.loading = true;
    expect(card.message()).toBeNull();
    page.loading = false;
    expect(card.message()).toEqual({ kind: 'empty', tone: 'info', action: null });
  });
});

describe('cartão: precedência (erro › aviso › resumo › vazio)', () => {
  it('erro vence aviso, que vence resumo', () => {
    const { card, speech } = setup();
    Object.assign(speech, { i: 5, heard: 5, heardMs: 9000 });
    expect(kind(card)).toBe('summary');
    card.fellBack('Luciana');
    expect(kind(card)).toBe('fallback');
    speech.error = 'speech';
    expect(kind(card)).toBe('speechError');
    card.nothingSelected();
    expect(kind(card)).toBe('nothingSelected'); // o erro do Leitor vem antes do erro de fala
    card.played();
    expect(kind(card)).toBe('speechError');
    speech.error = null;
    expect(kind(card)).toBe('fallback');
    card.dismissed();
    expect(kind(card)).toBe('summary');
  });

  it('erro vence a página sem texto', () => {
    const { card, page } = setup();
    page.total = 0;
    card.nothingSelected();
    expect(kind(card)).toBe('nothingSelected');
    card.textLoaded();
    expect(kind(card)).toBe('empty');
  });

  it('o erro mais recente do Leitor toma o lugar do anterior', () => {
    const { card } = setup();
    card.noVoices();
    card.nothingSelected();
    expect(kind(card)).toBe('nothingSelected');
  });

  it('a voz de reserva mais recente toma o lugar do aviso anterior', () => {
    const { card } = setup();
    card.downloadFailed(false);
    card.fellBack('Luciana');
    expect(card.message()).toMatchObject({ kind: 'fallback', voice: 'Luciana' });
  });
});

describe('cartão: a ação sai do tipo da mensagem', () => {
  // Bug do `canReadPage`: "Ler seleção" sem texto e, depois, falha no 1º download mostravam "Ler a página".
  it('"ler a página" não aparece sob a falha do 1º download que veio depois de "nada selecionado"', () => {
    const { card } = setup();
    card.nothingSelected();
    card.downloadFailed(true);
    expect(card.message()).toEqual({ kind: 'downloadFailed', tone: 'error', action: 'retryOrDismiss', first: true });
  });

  it('cada erro leva a sua ação, sem herdar a do anterior', () => {
    const { card, speech } = setup();
    card.noVoices();
    card.downloadFailed(true);
    expect(card.message()?.action).toBe('retryOrDismiss');
    card.textLoaded();
    card.nothingSelected();
    expect(card.message()?.action).toBe('readPage');
    card.textLoaded();
    speech.error = 'speech';
    expect(card.message()?.action).toBe('dismiss');
  });
});
