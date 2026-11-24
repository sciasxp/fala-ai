// Cartão: a mensagem sob a Pílula. Decide qual é, o tipo (erro, aviso, info) e a ação; o player a traduz e desenha.
// Recebe eventos nomeados pelo que aconteceu; o erro de fala e o resumo do fim ele lê da Narração, sem copiá-los.
//
// | Mensagem                     | Aparece quando                        | Some quando                                    |
// | sem vozes (erro, "tentar")   | lista de vozes vazia                  | as vozes aparecem                              |
// | nada selecionado (erro, ler) | "Ler seleção" sem texto               | texto novo, play                               |
// | 1º download falhou (erro)    | falha sem modelo baixado              | texto novo, play, a fala volta                 |
// | download falhou (aviso)      | falha com outro modelo já baixado     | dispensar, voz escolhida, texto novo, fechar   |
// | voz do sistema (aviso)       | a voz natural falhou                  | dispensar, voz escolhida, texto novo, fechar   |
// | erro de fala                 | vem da Narração                       | regra da Narração                              |
//
// Precedência: erro do Leitor › erro de fala › aviso › resumo do fim › página sem texto.

import type { NarrationState } from './narration';

export type CardTone = 'error' | 'warning' | 'info';
/** "Tentar de novo", "Ler a página toda" ou "Entendi" (dispensar). */
export type CardAction = 'retry' | 'readPage' | 'dismiss' | null;

type Content =
  | { kind: 'noVoices' }
  | { kind: 'nothingSelected' }
  | { kind: 'downloadFailed'; first: boolean }
  | { kind: 'fallback'; voice: string }
  | { kind: 'speechError' }
  | { kind: 'summary'; sentences: number; ms: number }
  | { kind: 'empty' };

export type CardMessage = Content & { tone: CardTone; action: CardAction };

export interface CardSource {
  readonly narration: { readonly state: Pick<NarrationState, 'i' | 'playing' | 'started' | 'error' | 'heard' | 'heardMs'> };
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
  /** A voz natural falhou e a leitura seguiu com `voice` (o nome já formatado). */
  fellBack(voice: string): void;
  voiceChosen(): void;
  dismissed(): void;
  closed(): void;
  /** A mensagem de agora, ou `null` sem nada a mostrar. */
  message(): CardMessage | null;
}

type ReaderError = Extract<Content, { kind: 'noVoices' | 'nothingSelected' | 'downloadFailed' }>;
type Notice = Extract<Content, { kind: 'downloadFailed' | 'fallback' }>;

const ACTION: Partial<Record<Content['kind'], CardAction>> = { noVoices: 'retry', nothingSelected: 'readPage' };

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
    fellBack: (voice) => void (notice = { kind: 'fallback', voice }),
    voiceChosen: clearNotice,
    dismissed: clearNotice,
    closed: clearNotice,
    message() {
      const n = src.narration.state;
      // A fala voltou: a falha do 1º download não fica presa na tela.
      if (error?.kind === 'downloadFailed' && n.started && n.playing) error = null;
      if (error) return as('error', error);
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
