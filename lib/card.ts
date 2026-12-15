// Cartão: a mensagem sob a Pílula. Decide qual é, o tipo (erro, aviso, info) e a ação; o player a traduz e desenha.
// Recebe eventos nomeados pelo que aconteceu; o erro de fala e o resumo do fim ele lê da Narração, sem copiá-los.
//
// | Mensagem                     | Aparece quando                        | Some quando                                    |
// | sem vozes (erro, "tentar")   | lista de vozes vazia                  | as vozes aparecem                              |
// | nada selecionado (erro, ler) | "Ler seleção" sem texto               | texto novo, play                               |
// | 1º download falhou (erro,    | falha sem modelo baixado              | dispensar, texto novo, play, outro download    |
// |   "tentar" e "entendi")      |                                       |                                                |
// | download falhou (aviso)      | falha com outro modelo já baixado     | dispensar, voz escolhida, texto novo, fechar   |
// | voz do sistema (aviso)       | a voz natural ou online falhou        | dispensar, voz escolhida, texto novo, fechar   |
// | erro de fala ("entendi")     | vem da Narração                       | regra da Narração                              |
//
// Precedência: erro do Leitor › erro de fala › aviso › resumo do fim › página sem texto.

import type { NarrationState } from './narration';
import type { OnlineProblem } from './online/openrouter';

export type CardTone = 'error' | 'warning' | 'info';
/** "Tentar de novo", "Ler a página toda", "Entendi" (dispensar), ou "Tentar de novo" ao lado do "Entendi". */
export type CardAction = 'retry' | 'readPage' | 'dismiss' | 'retryOrDismiss' | null;

type Content =
  | { kind: 'noVoices' }
  | { kind: 'nothingSelected' }
  | { kind: 'downloadFailed'; first: boolean }
  /** `online`: a voz que falhou era online, e o motivo (chave recusada, sem créditos, outro). */
  | { kind: 'fallback'; voice: string; online?: OnlineProblem }
  | { kind: 'speechError' }
  | { kind: 'autoplayBlocked' }
  | { kind: 'summary'; sentences: number; ms: number }
  | { kind: 'empty' };

export type CardMessage = Content & { tone: CardTone; action: CardAction };

export interface CardSource {
  readonly narration: { readonly state: Pick<NarrationState, 'i' | 'playing' | 'error' | 'heard' | 'heardMs'> };
  /** Frases do texto carregado; 0 sem texto. */
  total(): number;
  /** As vozes ainda estão carregando. */
  loading(): boolean;
}

export interface Card {
  noVoices(): void;
  voicesFound(): void;
  nothingSelected(): void;
  textLoaded(): void;
  played(): void;
  /** Falha do download da voz natural; `first` quando não havia nenhum modelo baixado. */
  downloadFailed(first: boolean): void;
  /** Um download começou (ou a pessoa escolheu outra voz): a falha anterior sai da tela. */
  downloadStarted(): void;
  /** A voz natural ou online falhou e a leitura seguiu com `voice` (o nome já formatado). */
  fellBack(voice: string, online?: OnlineProblem): void;
  voiceChosen(): void;
  dismissed(): void;
  closed(): void;
  /** A mensagem de agora, ou `null` sem nada a mostrar. */
  message(): CardMessage | null;
}

type ReaderError = Extract<Content, { kind: 'noVoices' | 'nothingSelected' | 'downloadFailed' }>;
type Notice = Extract<Content, { kind: 'downloadFailed' | 'fallback' }>;

/** Ação dos erros; todo aviso é dispensável. */
const ACTION: Partial<Record<Content['kind'], CardAction>> = {
  noVoices: 'retry', nothingSelected: 'readPage', downloadFailed: 'retryOrDismiss', speechError: 'dismiss',
};

export function createCard(src: CardSource): Card {
  let error: ReaderError | null = null;
  let notice: Notice | null = null;

  /** Texto novo e play limpam os erros do Leitor, menos o de "sem vozes". */
  const clearError = () => {
    if (error?.kind !== 'noVoices') error = null;
  };
  const clearNotice = () => {
    notice = null;
  };
  const as = (tone: CardTone, c: Content): CardMessage => ({ ...c, tone, action: tone === 'warning' ? 'dismiss' : ACTION[c.kind] ?? null });

  return {
    noVoices: () => void (error = { kind: 'noVoices' }),
    voicesFound: () => void (error?.kind === 'noVoices' && (error = null)),
    nothingSelected: () => void (error = { kind: 'nothingSelected' }),
    textLoaded() {
      clearError();
      clearNotice();
    },
    played: clearError,
    downloadFailed(first) {
      if (first) error = { kind: 'downloadFailed', first };
      else notice = { kind: 'downloadFailed', first };
    },
    downloadStarted() {
      if (error?.kind === 'downloadFailed') error = null;
    },
    fellBack: (voice, online) => void (notice = online ? { kind: 'fallback', voice, online } : { kind: 'fallback', voice }),
    voiceChosen: clearNotice,
    dismissed() {
      // Só o que está à vista: o erro de download vem por cima dos avisos.
      if (error?.kind === 'downloadFailed') error = null;
      else clearNotice();
    },
    closed: clearNotice,
    message() {
      const n = src.narration.state;
      if (error) return as('error', error);
      if (n.error === 'autoplay') return as('info', { kind: 'autoplayBlocked' });
      if (n.error) return as('error', { kind: 'speechError' });
      if (notice) return as('warning', notice);
      const total = src.total();
      if (!n.playing && total > 0 && n.i >= total) {
        return n.heard > 0 ? as('info', { kind: 'summary', sentences: n.heard, ms: n.heardMs }) : null;
      }
      if (total === 0 && !src.loading()) return as('info', { kind: 'empty' });
      return null;
    },
  };
}
