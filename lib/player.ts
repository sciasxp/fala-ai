// Player em Cápsula de canto (brief: .impeccable/mocks/decision/brief-capsula.md; referência: 5-capsula-de-canto.png).
// Uma pílula com o play dentro do anel de progresso, frase anterior e próxima, o tempo restante, Ajustes e fechar. Voz, velocidade, lado e
// atalhos ficam no painel Ajustes, que sobe da pílula; fim, erros e avisos aparecem num cartão na mesma posição.
// Tudo num Shadow DOM, para não herdar nem vazar CSS da página.

import type { CardMessage } from './card';
import { t, uiLang } from './i18n';
import { FITA_TOKENS, FITA_TOKENS_DARK } from './tokens';
import type { ModelId } from './neural/catalog';
import { fmtUsd } from './online/spend';
import type { DownloadState } from './voice-library';
import { isQuality, voiceLabel, type GroupedVoices, type VoiceGroup } from './voices';

export interface PlayerState {
  index: number;
  total: number;
  playing: boolean;
  paused: boolean;
  loading: boolean;
  /** A frase foi pedida ao motor de voz e o som ainda não começou. */
  waiting: boolean;
  /** Mensagem do cartão, decidida pelo Cartão (`lib/card.ts`); `null` deixa o lugar livre para a dica do ⌥-clique. */
  card: CardMessage | null;
  /** Estimativa do tempo de fala que falta, ou null quando não há o que estimar. */
  remainingMs: number | null;
  /** Gasto da leitura com a voz online (US$), ou null quando ela não custa nada. */
  costUsd: number | null;
  download: DownloadState;
}

export interface PlayerLayout {
  side: 'left' | 'right';
}

/** Ajustes da leitura, no painel Ajustes. Pausas em ms, somadas à pausa que a voz já faz. */
export interface ReadingPrefs {
  pauseSentence: number;
  pauseParagraph: number;
  /** De 0 a 1. */
  volume: number;
  /** A página rola para seguir a frase lida. */
  autoScroll: boolean;
  /** Realce da palavra em fala, além do da frase. */
  wordHighlight: boolean;
}

export const READING_DEFAULTS: ReadingPrefs = {
  pauseSentence: 0, pauseParagraph: 0, volume: 1, autoScroll: true, wordHighlight: true,
};

export interface PlayerActions {
  togglePlay(): void;
  prev(): void;
  next(): void;
  close(): void;
  retry(): void;
  readPage(): void;
  setRate(rate: number): void;
  setVoice(voiceName: string): void;
  /** A pessoa mudou um ajuste da leitura. */
  setReading(change: Partial<ReadingPrefs>): void;
  layoutChanged(layout: PlayerLayout): void;
  /** A dica de primeiro uso saiu de cena (dispensada, usada ou substituída): não volta mais. */
  hintSeen(): void;
  /** O painel Ajustes abriu: a frase lida pode ter ficado embaixo dele. */
  settingsOpened(): void;
  /** A pessoa pediu para baixar a voz natural com este modelo. */
  downloadNeural(model: ModelId): void;
  /** O link "Vozes online": abre a página de opções, onde fica a chave do OpenRouter. */
  openOptions(): void;
  /** A pessoa dispensou o aviso do cartão. */
  dismissNotice(): void;
}

export interface PlayerView {
  host: HTMLElement;
  /** Põe o foco no play, ou na ação do cartão sem o que tocar (atalho de teclado global). */
  focus(): void;
  /** Área que o player ocupa na janela agora (pílula mais o painel ou cartão aberto). */
  dockRect(): DOMRect;
  /** O painel Ajustes está aberto. */
  settingsOpen(): boolean;
  /** A frase lida termina em `bottom` (px da janela): o painel Ajustes não sobe acima dela e rola por dentro. */
  fitSettings(bottom: number): void;
  update(state: PlayerState): void;
  /** A pessoa já usou o recurso da dica (⌥-clique): tira a dica. */
  hideHint(): void;
  setVoices(groups: GroupedVoices, selected: string): void;
}

export const RATES = [0.75, 1, 1.25, 1.5, 2];
/** Altura mínima do painel Ajustes quando ele cede espaço à frase lida: título, voz e velocidade à vista. */
const SETTINGS_MIN_H = 240;
/** Pausa extra, em ms: depois de cada frase e depois de cada parágrafo (ou título). */
export const SENTENCE_PAUSES = [0, 300, 600, 1000];
export const PARAGRAPH_PAUSES = [0, 500, 1000, 2000];

const STYLE = `
  :host { all: initial; }
  /* O all: initial acima zera o display do host e vence o [hidden] do navegador: sem esta regra o ✕ não esconde o player. */
  :host([hidden]), [hidden] { display: none !important; }
  /* Texto só para leitores de tela: anuncia eventos sem aparecer na tela. */
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .dock ::selection { background: color-mix(in srgb, var(--verde) 25%, transparent); }

  .dock {${FITA_TOKENS}
    --serifa: ui-serif, "Iowan Old Style", Palatino, Georgia, serif; /* a do sistema; nada é baixado */
    --saida: cubic-bezier(.2, .8, .2, 1); /* desliza e assenta; .2s no estado, .35s na fita */
    --float: var(--sombra), 0 0 0 1px var(--contorno);
    position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
    /* A pílula vem primeiro no DOM, para o Tab ir do play às ações do cartão; na tela, os cartões ficam acima. */
    display: flex; flex-direction: column-reverse; align-items: flex-end; gap: 12px;
    /* Os tamanhos de texto saem do "médio" do navegador (o :host zera para ele): 13px no padrão de 16px, e crescem com
       a configuração de tamanho da fonte. Só o espaço do texto cresce com ela: 218px de botões e anel mais 8,44em de
       status (328px no padrão; "≈ 3 h 24 min" na serifa do Safari), senão o status não cabe e a pílula ganha um vão morto. */
    width: min(calc(218px + 8.44em), calc(100vw - 32px));
    color: var(--tinta); color-scheme: light dark; /* menus nativos seguem o sistema */
    font: .8125em/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  }
  .dock.left { right: auto; left: 16px; align-items: flex-start; }
  @media (prefers-color-scheme: dark) { .dock {${FITA_TOKENS_DARK}} }

  /* A pílula: o player do dia a dia. */
  .pill {
    display: flex; align-items: center; gap: 4px; width: 100%; box-sizing: border-box;
    padding: 4px 8px 4px 4px; border-radius: 12px; background: var(--fita); box-shadow: var(--float);
  }
  .ring { position: relative; flex: none; width: 56px; height: 56px; display: grid; place-items: center; }
  /* A barra de progresso é irmã do play, não mãe dele: dentro de um progressbar o botão ficaria inacessível. */
  .ring .bar { position: absolute; inset: 0; pointer-events: none; }
  .ring .track { display: block; width: 56px; height: 56px; transform: rotate(-90deg); }
  .ring circle { fill: none; stroke-width: 3; }
  .ring .bg { stroke: var(--linha); }
  .ring .fg { stroke: var(--verde); stroke-linecap: round; transition: stroke-dashoffset .2s var(--saida); }
  /* Fim da leitura: uma passada de marca-texto pelo anel, uma única vez. */
  .ring.done .fg { animation: fala-sweep .9s var(--saida); }
  @keyframes fala-sweep { 0% { stroke: var(--tinta); stroke-width: 5; } 100% { stroke: var(--verde); stroke-width: 3; } }
  /* Até duas linhas: "Preparando a leitura…" cabe ao lado dos quatro botões sem a pílula crescer. */
  .status { flex: 1; min-width: 0; padding: 0 4px 0 8px; font: 600 1.154em/1.3 var(--serifa); font-variant-numeric: tabular-nums; text-wrap: balance;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  .status.quiet { color: var(--apoio); }

  /* À direita a pílula espelha: o play fica na ponta do canto, no mesmo lugar recolhida ou aberta, e um segundo clique
     depois de pausar cai de novo nele (não no ✕). O Tab segue a ordem do DOM: do canto para dentro, nos dois lados. */
  .dock:not(.left) .pill { flex-direction: row-reverse; padding: 4px 4px 4px 8px; }
  .dock:not(.left) .status { padding: 0 8px 0 4px; text-align: right; }
  .dock:not(.left) .card.settings::after { right: auto; left: 60px; }
  .dock:not(.left) .card.message::after { left: auto; right: 26px; }

  /* Recolhida durante a fala: só o play no anel, esmaecido. Status, ⚙ e ✕ ficam com largura zero, mas focáveis:
     o foco chegando neles (Tab, leitor de tela) ou o ponteiro sobre a pílula a expande. O play fica no mesmo lugar
     nos dois estados, então abrir no hover não o tira de baixo do cursor.
     A largura anima entre valores definidos (100% ↔ 64px); o dock mantém a largura, e a área vazia dele deixa o clique
     passar para a página. Animar a largura é uma exceção consciente (DESIGN.md › Don'ts): o contain isola o layout,
     que fica restrito a meia dúzia de nós no Shadow DOM e nunca recalcula a página; clip-path cortaria a sombra. */
  .dock { pointer-events: none; contain: layout style; }
  .dock > * { pointer-events: auto; }
  .pill, .status, .pill > .icon {
    transition: width .35s var(--saida), padding .35s var(--saida), margin .35s var(--saida),
      gap .35s var(--saida), flex .35s var(--saida), opacity .2s var(--saida);
  }
  /* O ✕ encerra a leitura: um respiro o separa do ⚙ ao lado, para um clique no ajuste não fechar o player. */
  .dock:not(.left) .pill > .close { margin-right: 8px; }
  .dock.left .pill > .close { margin-left: 8px; }
  .dock.collapsed .pill { width: 64px; padding: 4px; gap: 0; opacity: .75; }
  .dock.collapsed .status, .dock.collapsed .pill > .icon { flex: 0 0 0; width: 0; padding: 0; overflow: hidden; opacity: 0; }
  .dock.collapsed .pill > .close { margin: 0; }
  /* Numa linha só ao recolher e durante toda a abertura: estreito, o tempo restante quebraria ("< 1" / "min") e pularia.
     Ao abrir, o nowrap só sai quando a largura termina (atraso de .35s); ao recolher, entra na hora (atraso zero). */
  .status { transition-property: width, padding, gap, flex, opacity, white-space;
    transition-duration: .35s, .35s, .35s, .35s, .2s, 0s; transition-delay: 0s, 0s, 0s, 0s, 0s, .35s;
    transition-behavior: allow-discrete; }
  .dock.collapsed .status { white-space: nowrap; transition-delay: 0s; }

  button { all: unset; box-sizing: border-box; display: inline-grid; place-items: center; cursor: pointer; }
  button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--tinta); outline-offset: 2px; }
  .play:focus-visible { outline-offset: 6px; } /* fora do anel de progresso, sobre a tinta da pílula */
  .play { width: 44px; height: 44px; border-radius: 50%; background: var(--verde); color: var(--sobre-verde); }
  .play:hover { background: var(--verde-claro); }
  .play:active { background: var(--verde-fundo); }
  .play:disabled { background: var(--fita-3); color: var(--apoio); cursor: default; }
  .icon { flex: none; width: 32px; height: 32px; border-radius: 8px; color: var(--tinta); }
  .icon:hover, .icon[aria-expanded="true"] { background: var(--fita-2); }
  .icon:active { background: var(--fita-3); }
  .icon:disabled, .icon[aria-disabled="true"] { color: var(--linha); background: none; cursor: default; }
  svg { width: clamp(18px, 1.385em, 24px); height: clamp(18px, 1.385em, 24px); fill: currentColor; } /* 18px no padrão */
  .play svg { width: 20px; height: 20px; }

  /* Em tela estreita os botões encostam e encolhem (28px), para o status continuar inteiro. */
  @media (max-width: 359px) { .pill { gap: 0; } .icon { width: 28px; } }

  /* Cartões que sobem da pílula: Ajustes, fim da leitura e erros. */
  .card {
    position: relative; width: 100%; box-sizing: border-box; padding: 16px 16px 12px;
    border-radius: 12px; background: var(--fita); box-shadow: var(--float);
  }
  /* Setinha apontando para o botão que abriu o cartão (Ajustes) ou para o play (avisos). */
  /* Em janela baixa ou com zoom, os Ajustes rolam por dentro; a rolagem fica no miolo para não cortar a seta.
     44px + a altura da pílula = 16 do canto + 12 de vão + 16 de respiro no topo (64px da pílula; mais, se o status quebrar). */
  .card.settings { padding: 0; }
  /* Os Ajustes sobem do ⚙: crescem a partir da ponta da setinha (60px da borda, 6px abaixo do cartão). Fechar é na hora. */
  .card.settings { transform-origin: calc(100% - 66px) calc(100% + 6px);
    transition: opacity .2s var(--saida), transform .35s var(--saida); }
  .dock:not(.left) .card.settings { transform-origin: 66px calc(100% + 6px); }
  @starting-style { .card.settings { opacity: 0; } }
  @media (prefers-reduced-motion: no-preference) {
    @starting-style { .card.settings { transform: translateY(6px) scale(.96); } }
  }
  .scroll { box-sizing: border-box; padding: 16px 16px 12px; border-radius: inherit; overflow-y: auto;
    overscroll-behavior: contain; max-height: calc(100vh - 44px - var(--pill-h, 64px));
    /* --limite: o painel para logo abaixo da frase lida, para não cobri-la (fitSettings). */
    max-height: min(calc(100dvh - 44px - var(--pill-h, 64px)), var(--limite, 100dvh));
    scrollbar-width: thin; scrollbar-color: var(--linha) transparent; }
  /* Ainda há conteúdo abaixo: a borda de baixo esmaece, como papel que continua. */
  .scroll.more { mask-image: linear-gradient(to bottom, black calc(100% - 32px), transparent); }
  .card::after {
    content: ''; position: absolute; bottom: -6px; width: 12px; height: 12px; background: var(--fita);
    transform: rotate(45deg); box-shadow: 1px 1px 0 var(--contorno);
  }
  .card.settings::after { right: 60px; } /* centro a 66px da borda: o centro do ⚙ */
  .card.message::after { left: 26px; }
  h2 { all: unset; display: block; font: 600 1.3077em/1.25 var(--serifa); margin-bottom: 4px; } /* 17px no padrão */
  .label { display: block; font-weight: 600; margin: 12px 0 4px; }
  select {
    width: 100%; font: inherit; color: var(--tinta); background: var(--fita-2);
    border: 1px solid var(--linha); border-radius: 8px; padding: 6px 8px; cursor: pointer;
  }
  select:hover { background: var(--fita-3); }
  .tip { all: unset; display: block; margin-top: 4px; color: var(--apoio); font-size: .923em; text-wrap: pretty; } /* 12px */
  .natural { display: flex; align-items: center; gap: 8px; margin-top: 8px; color: var(--apoio); font-size: .923em; /* 12px */
    font-variant-numeric: tabular-nums; }
  .natural { flex-wrap: wrap; }
  .natural span { flex: 1 1 100%; min-width: 0; }
  .natural .models { display: flex; flex-wrap: wrap; gap: 8px; }
  .natural button { padding: 4px 12px; border-radius: 8px; background: var(--fita-2); border: 1px solid var(--linha);
    color: var(--tinta); }
  .natural button:hover { background: var(--fita-3); }
  /* As opções quebram em duas linhas quando o texto cresce ou a janela é estreita: sem isso elas se sobrepõem. */
  .speeds { display: grid; grid-template-columns: repeat(auto-fit, minmax(3.6em, 1fr)); border: 1px solid var(--linha); border-radius: 8px; overflow: hidden; }
  .speeds button { position: relative; min-height: 32px; font-variant-numeric: tabular-nums; }
  .speeds button:hover { background: var(--fita-2); }
  /* O escolhido leva a linha verde: o mesmo traço de 3px do anel e da frase (A Fita, regra 3). */
  .speeds button[aria-checked="true"] { font-weight: 600; }
  .speeds button[aria-checked="true"]::after { content: ''; position: absolute; left: 50%; bottom: 4px; width: 18px; height: 3px;
    margin-left: -9px; border-radius: 2px; background: var(--verde); }
  h3 { all: unset; display: block; margin: 16px -16px 0; padding: 12px 16px 0; border-top: 1px solid var(--fita-3);
    font-weight: 600; color: var(--apoio); }
  .volume { display: block; width: 100%; margin: 0; accent-color: var(--tinta); cursor: pointer; }
  .check { display: flex; align-items: center; gap: 8px; margin-top: 12px; cursor: pointer; }
  .check input { margin: 0; flex: none; width: 1.23em; height: 1.23em; accent-color: var(--tinta); cursor: pointer; }
  .text-btn { display: block; margin: 12px auto 0; padding: 4px 8px; border-radius: 8px; color: var(--apoio); }
  .text-btn:hover { color: var(--tinta); background: var(--fita-2); }
  .text-btn.inline { margin: 8px 0 0 -8px; } /* alinhado ao texto do painel, logo abaixo da voz */
  .keys { all: unset; display: block; margin: 12px -16px -12px; padding: 8px 16px 12px; border-top: 1px solid var(--fita-3);
    color: var(--apoio); font-size: .923em; text-wrap: balance; } /* 12px */
  .keys span { white-space: nowrap; } /* cada atalho inteiro numa linha: a quebra só cai entre um e outro */
  .message p { all: unset; display: block; }
  .message.error p { color: var(--erro); }
  .message .action { margin-top: 12px; padding: 6px 12px; border-radius: 8px; background: var(--fita-2);
    border: 1px solid var(--linha); }
  .message .action:hover { background: var(--fita-3); }
  .message .action:not([hidden]) ~ .action { margin-left: 8px; }
  /* Pressionado: o mesmo tom do hover dos botões de ícone. O escolhido (Papel) não muda ao ser apertado de novo. */
  .speeds button:not([aria-checked="true"]):active, .natural button:active, .text-btn:active, .message .action:active {
    background: var(--fita-3); }

  /* Cores forçadas (Alto Contraste): o fundo some, então a pílula e os cartões ganham contorno, e a opção escolhida
     usa Highlight, que o sistema garante contrastar. */
  @media (forced-colors: active) {
    .pill, .card { border: 1px solid CanvasText; }
    .speeds button[aria-checked="true"] { forced-color-adjust: none; background: Highlight; color: HighlightText; }
  }

  @media (prefers-reduced-motion: reduce) { .ring .fg, .pill, .status, .pill > .icon { transition: none; } .ring.done .fg { animation: none; } }
`;

// Ícones em SVG próprios: glifos Unicode viram emoji em alguns sistemas.
const ICONS = {
  play: 'M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  replay: 'M12 5V2L7.5 6 12 10V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z',
  prev: 'M6 5h2.5v14H6zM19 6v12a1 1 0 0 1-1.55.83l-8.8-6a1 1 0 0 1 0-1.66l8.8-6A1 1 0 0 1 19 6z',
  next: 'M15.5 5H18v14h-2.5zM5 6v12a1 1 0 0 0 1.55.83l8.8-6a1 1 0 0 0 0-1.66l-8.8-6A1 1 0 0 0 5 6z',
  settings: 'M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.4-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3.3h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2.2 1.6 2 3.4 2.5-1a7.4 7.4 0 0 0 1.7 1l.4 2.7h4l.4-2.7a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z',
  close: 'M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z',
} as const;
const SVG = 'http://www.w3.org/2000/svg';

function icon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
}

/** Botão de ícone. `keys` mostra o atalho na dica e o declara para leitores de tela. */
function button(
  className: string, label: string, name: keyof typeof ICONS, onclick: () => void, keys?: { hint: string; aria: string },
) {
  const b = h('button', { className, type: 'button', title: keys ? `${label} (${keys.hint})` : label, onclick }, icon(name));
  b.setAttribute('aria-label', label);
  if (keys) b.setAttribute('aria-keyshortcuts', keys.aria);
  return b;
}

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);
/** O Safari não tem chrome.tts: as vozes do Mac vêm do app e, se ele falhar, resta baixar uma natural. */
const IS_SAFARI = import.meta.env.BROWSER === 'safari';
const LANG = uiLang();
const fmt = (n: number) => n.toLocaleString(LANG); // separador de milhar e decimal do idioma da interface
const fmtPct = (n: number) => n.toLocaleString(LANG, { style: 'percent' });
/** Tamanho do download da voz natural, em MB decimais (como o Finder mostra). */
const sizeOf = (bytes: number) => (bytes / 1e6)
  .toLocaleString(LANG, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 })
  .replace(/\s/g, '\u00A0'); // "86 MB" não quebra entre o número e a unidade
const PLAY_KEYS = { hint: t('keySpace'), aria: 'Space' };

/** "45 s", "12 min" ou "1 h 5 min", no idioma da interface. */
function fmtDuration(ms: number): string {
  const unit = (value: number, u: string) =>
    new Intl.NumberFormat(LANG, { style: 'unit', unit: u, unitDisplay: 'short' }).format(value);
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return unit(s, 'second');
  const min = Math.round(s / 60);
  if (min < 60) return unit(min, 'minute');
  return `${unit(Math.floor(min / 60), 'hour')} ${unit(min % 60, 'minute')}`;
}

/** "≈ 14 min" ou "< 1 min". */
function fmtRemaining(ms: number): string {
  if (ms < 60_000) return t('timeLeftUnderMinute');
  return t('timeLeft', fmtDuration(ms).replace(/\s/g, '\u00A0')); // "14 min" não quebra entre o número e a unidade
}

/** O aviso de quando a voz online falhou, pelo motivo. */
const ONLINE_FALLBACK = { key: 'onlineFallbackKey', credits: 'onlineFallbackCredits', other: 'onlineFallback' } as const;

/** Texto da mensagem do cartão, no idioma da interface. */
function cardText(m: CardMessage): string {
  switch (m.kind) {
    case 'noVoices': return t(IS_SAFARI ? 'noVoicesSafari' : IS_MAC ? 'noVoicesMac' : 'noVoices');
    case 'nothingSelected': return t('selectText');
    case 'downloadFailed': return t('naturalFailed');
    case 'fallback': return t(m.online ? ONLINE_FALLBACK[m.online] : 'naturalFallback', m.voice);
    case 'speechError': return t('speechError');
    case 'autoplayBlocked': return t('autoplayBlocked');
    case 'summary': return m.sentences === 1 ? t('statusEndedSummaryOne', fmtDuration(m.ms))
      : t('statusEndedSummary', fmt(m.sentences), fmtDuration(m.ms));
    case 'empty': return t('statusEmpty');
  }
}

/**
 * Grupo de rádio em pílula, como o da velocidade: Tab entra no escolhido, setas, Home e End trocam. Devolve o rótulo
 * e o grupo.
 */
function choiceGroup(
  id: string, label: string, values: readonly number[], text: (v: number) => string, initial: number,
  pick: (v: number) => void,
): [HTMLElement, HTMLElement] {
  const labelEl = h('span', { className: 'label', id, textContent: label });
  const group = h('div', { className: 'speeds' });
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', id);
  let current = values.includes(initial) ? initial : values[0]!;
  const buttons = values.map((v) => {
    const b = h('button', { type: 'button', textContent: text(v) });
    b.setAttribute('role', 'radio');
    b.onclick = () => choose(v);
    return b;
  });
  function render() {
    buttons.forEach((b, i) => {
      const on = values[i] === current;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
  }
  function choose(v: number) {
    if (v === current) return;
    current = v;
    render();
    pick(v);
  }
  const step = (dir: 1 | -1) => values[Math.max(0, Math.min(values.length - 1, values.indexOf(current) + dir))]!;
  const keys: Record<string, () => number> = {
    ArrowRight: () => step(1), ArrowUp: () => step(1), ArrowLeft: () => step(-1), ArrowDown: () => step(-1),
    Home: () => values[0]!, End: () => values[values.length - 1]!,
  };
  group.addEventListener('keydown', (e) => {
    const go = keys[e.key];
    if (!go) return;
    e.preventDefault();
    e.stopPropagation();
    choose(go());
    buttons[values.indexOf(current)]!.focus();
  });
  group.append(...buttons);
  render();
  return [labelEl, group];
}

const RING = 2 * Math.PI * 26; // circunferência do anel de progresso (raio 26 numa caixa de 56)
const COLLAPSE_AFTER_MS = 2500; // fala começou: dá tempo de ver o tempo restante antes de recolher
const RECOLLAPSE_MS = 1500; // o foco ou o ponteiro saiu da pílula
const HOVER_INTENT_MS = 120; // o ponteiro parado sobre a pílula recolhida, não só passando pelo canto
const SLOW_START_MS = 400; // sem som depois disso, a pílula diz que está preparando a voz
const FLASH_MS = 1500; // retorno do atalho de velocidade no lugar do tempo restante

export function createPlayer(
  initial: { rate: number; layout: PlayerLayout; hintSeen: boolean; reading: ReadingPrefs }, actions: PlayerActions,
): PlayerView {
  const host = h('div', { id: 'fala-ai-host' });
  const root = host.attachShadow({ mode: 'open' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(STYLE);
  root.adoptedStyleSheets = [sheet];

  // ---------- pílula ----------
  const play = button('play', t('play'), 'play', actions.togglePlay, PLAY_KEYS);
  const track = document.createElementNS(SVG, 'svg');
  track.setAttribute('class', 'track');
  track.setAttribute('viewBox', '0 0 56 56');
  track.setAttribute('aria-hidden', 'true');
  const circle = (cls: string) => {
    const c = document.createElementNS(SVG, 'circle');
    c.setAttribute('class', cls);
    c.setAttribute('cx', '28');
    c.setAttribute('cy', '28');
    c.setAttribute('r', '26');
    return c;
  };
  const ringFill = circle('fg');
  ringFill.setAttribute('stroke-dasharray', String(RING));
  ringFill.setAttribute('stroke-dashoffset', String(RING));
  track.append(circle('bg'), ringFill);
  const bar = h('div', { className: 'bar' }, track);
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', t('progress'));
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', '100');
  const ring = h('div', { className: 'ring' }, play, bar);

  // O status visível não é "live": anunciar o tempo a cada frase faria o leitor de tela falar por cima da leitura.
  const status = h('div', { className: 'status' });
  const announcer = h('div', { className: 'sr' });
  announcer.setAttribute('role', 'status');

  const prev = button('icon prev', t('prevSentence'), 'prev', actions.prev, { hint: '←', aria: 'ArrowLeft' });
  const next = button('icon next', t('nextSentence'), 'next', () => {
    if (next.getAttribute('aria-disabled') !== 'true') actions.next();
  }, { hint: '→', aria: 'ArrowRight' });
  const gear = button('icon', t('settings'), 'settings', () => toggleSettings());
  gear.setAttribute('aria-expanded', 'false');
  const closeBtn = button('icon close', t('close'), 'close', () => close());
  const pill = h('div', { className: 'pill' }, ring, prev, next, status, gear, closeBtn);

  // ---------- painel Ajustes ----------
  const voice = h('select', { disabled: true, id: 'fala-voz' });
  const voiceLabelEl = h('label', { className: 'label', htmlFor: 'fala-voz', textContent: t('voice') });
  // Sem voz Premium/Aprimorada no idioma da página, ensina onde baixar uma (só no macOS, onde esses nomes existem).
  const voiceTip = h('p', { className: 'tip', id: 'fala-voz-dica', textContent: t('voiceUpgradeMac'), hidden: true });
  // Voz natural: um botão por modelo, com o tamanho, logo abaixo do seletor; some quando não resta modelo a baixar.
  const naturalText = h('span');
  const naturalBtns = h('div', { className: 'models' });
  const natural = h('div', { className: 'natural' }, naturalText, naturalBtns);
  /** Os botões só são refeitos quando a oferta muda, para o foco não se perder a cada render. */
  let naturalOffers = '';
  // Vozes online: a chave fica na página de opções da extensão, fora do alcance da página lida.
  const onlineLink = h('button', { className: 'text-btn inline', type: 'button', textContent: t('onlineVoicesLink') });
  onlineLink.onclick = () => actions.openOptions();
  const speeds = h('div', { className: 'speeds' });
  speeds.setAttribute('role', 'radiogroup');
  const speedsLabel = h('span', { className: 'label', id: 'fala-vel', textContent: t('speed') });
  speeds.setAttribute('aria-labelledby', 'fala-vel');
  speeds.setAttribute('aria-keyshortcuts', 'Minus Plus');
  const speedButtons = RATES.map((r) => {
    const b = h('button', { type: 'button', textContent: `${fmt(r)}×` });
    b.setAttribute('role', 'radio');
    b.onclick = () => setRate(r);
    return b;
  });
  speeds.append(...speedButtons);
  // Leitura: pausas extras, volume, rolagem e realce da palavra.
  const reading = { ...initial.reading };
  const setReading = (change: Partial<ReadingPrefs>) => {
    Object.assign(reading, change);
    actions.setReading(change);
  };
  const pauseText = (ms: number) => (ms ? `+${fmt(ms / 1000)} s` : t('pauseNormal'));
  const [sentenceLabel, sentencePauses] = choiceGroup('fala-pausa-frase', t('pauseSentence'), SENTENCE_PAUSES,
    pauseText, reading.pauseSentence, (ms) => setReading({ pauseSentence: ms }));
  const [paragraphLabel, paragraphPauses] = choiceGroup('fala-pausa-par', t('pauseParagraph'), PARAGRAPH_PAUSES,
    pauseText, reading.pauseParagraph, (ms) => setReading({ pauseParagraph: ms }));
  const volumeLabel = h('label', { className: 'label', htmlFor: 'fala-volume', textContent: t('volume') });
  const volume = h('input', { className: 'volume', id: 'fala-volume', type: 'range', min: '0', max: '1', step: '0.1' });
  volume.value = String(reading.volume);
  const volumeText = () => volume.setAttribute('aria-valuetext', fmtPct(Number(volume.value)));
  volumeText();
  volume.oninput = volumeText;
  volume.onchange = () => setReading({ volume: Number(volume.value) }); // ao soltar: cada passo recomeçaria a frase
  const check = (label: string, on: boolean, change: (on: boolean) => void) => {
    const input = h('input', { type: 'checkbox', checked: on });
    input.onchange = () => change(input.checked);
    return h('label', { className: 'check' }, input, label);
  };
  const autoScroll = check(t('autoScroll'), reading.autoScroll, (on) => setReading({ autoScroll: on }));
  const wordHighlight = check(t('wordHighlight'), reading.wordHighlight, (on) => setReading({ wordHighlight: on }));
  const side = h('button', { className: 'text-btn', type: 'button' });
  const keys = h('p', { className: 'keys' });
  t(IS_MAC ? 'shortcutsMac' : 'shortcutsOther').split(' · ')
    .forEach((s, i) => keys.append(...(i ? [' · '] : []), h('span', { textContent: s })));
  const scroller = h('div', { className: 'scroll' },
    h('h2', { textContent: t('settings'), id: 'fala-ajustes' }),
    voiceLabelEl, voice, voiceTip, natural, onlineLink, speedsLabel, speeds,
    h('h3', { textContent: t('reading') }), sentenceLabel, sentencePauses, paragraphLabel, paragraphPauses,
    volumeLabel, volume, autoScroll, wordHighlight, side, keys);
  const settings = h('div', { className: 'card settings', hidden: true }, scroller);
  settings.setAttribute('role', 'dialog');
  settings.setAttribute('aria-labelledby', 'fala-ajustes');

  // ---------- cartão de avisos (fim, erros) ----------
  const messageText = h('p');
  const retry = h('button', { className: 'action', type: 'button', textContent: t('retry'), hidden: true });
  /** No Safari, sem voz nenhuma, tentar de novo não acha outra: o botão do cartão baixa a natural recomendada. */
  let cardDownload: ModelId | null = null;
  retry.onclick = () => (cardDownload ? actions.downloadNeural(cardDownload) : actions.retry());
  const readPage = h('button', { className: 'action', type: 'button', textContent: t('readPage'), hidden: true });
  readPage.onclick = () => actions.readPage();
  const gotIt = h('button', { className: 'action', type: 'button', textContent: t('hintGotIt'), hidden: true });
  const message = h('div', { className: 'card message', hidden: true }, messageText, retry, readPage, gotIt);

  const dock = h('div', { className: 'dock' }, pill, settings, message);
  dock.setAttribute('role', 'region');
  dock.setAttribute('aria-label', 'Fala Aí');
  root.append(dock, announcer);
  document.documentElement.append(host);
  // Com texto grande a pílula passa de 64px (o status quebra): o painel desconta a altura real dela, não a de 64px.
  new ResizeObserver(() => dock.style.setProperty('--pill-h', `${pill.offsetHeight}px`)).observe(pill);

  // ---------- velocidade ----------
  const nearestRate = (r: number) => RATES.reduce((best, x) => (Math.abs(x - r) < Math.abs(best - r) ? x : best), 1);
  let rate = nearestRate(initial.rate);
  function renderRate() {
    speedButtons.forEach((b, i) => {
      const on = RATES[i] === rate;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1; // grupo de rádio: Tab entra no selecionado, setas trocam
    });
  }
  function setRate(r: number) {
    if (r === rate) return;
    rate = r;
    renderRate();
    actions.setRate(r);
  }
  const stepRate = (dir: 1 | -1) => setRate(RATES[Math.max(0, Math.min(RATES.length - 1, RATES.indexOf(rate) + dir))]!);
  const rateKeys: Record<string, () => void> = {
    ArrowRight: () => stepRate(1), ArrowUp: () => stepRate(1),
    ArrowLeft: () => stepRate(-1), ArrowDown: () => stepRate(-1),
    Home: () => setRate(RATES[0]!), End: () => setRate(RATES[RATES.length - 1]!),
  };
  speeds.addEventListener('keydown', (e) => {
    const go = rateKeys[e.key];
    if (!go) return;
    e.preventDefault();
    e.stopPropagation();
    go();
    speedButtons[RATES.indexOf(rate)]!.focus();
  });
  renderRate();
  if (rate !== initial.rate) actions.setRate(rate); // 2,5× e 3× saíram: usa o valor mais próximo

  // ---------- voz: outros idiomas atrás da última opção ----------
  const MORE = '__more__';
  let voiceGroups: GroupedVoices = { primary: [], more: [] };
  let showAllVoices = false;
  let currentVoice = '';
  const renderVoices = (selected: string) => {
    const optgroup = (g: VoiceGroup) => h('optgroup', { label: g.label },
      ...g.voices.map((v) => h('option', { value: v.voiceName, textContent: voiceLabel(v, LANG, t('voiceOnline')) })));
    const inMore = voiceGroups.more.some((g) => g.voices.some((v) => v.voiceName === selected));
    showAllVoices ||= inMore || voiceGroups.primary.length === 0;
    voice.replaceChildren(
      // Sem voz em uso, o seletor diz isso em vez de ficar em branco.
      ...(selected ? [] : [h('option', { value: '', disabled: true, textContent: t(IS_SAFARI ? 'noVoiceDownloaded' : 'statusNoVoices') })]),
      ...voiceGroups.primary.map(optgroup),
      ...(showAllVoices ? voiceGroups.more.map(optgroup)
        : voiceGroups.more.length ? [h('option', { value: MORE, textContent: t('moreVoices') })] : []),
    );
    voice.value = selected;
    voice.disabled = voiceGroups.primary.length + voiceGroups.more.length === 0;
  };
  voice.onchange = () => {
    if (voice.value === MORE) {
      showAllVoices = true;
      renderVoices(currentVoice);
      return;
    }
    currentVoice = voice.value;
    actions.setVoice(voice.value);
  };

  // ---------- lado ----------
  let layout: PlayerLayout = { side: initial.layout.side === 'left' ? 'left' : 'right' };
  function applySide() {
    dock.classList.toggle('left', layout.side === 'left');
    side.textContent = t(layout.side === 'right' ? 'moveLeft' : 'moveRight');
    // À direita a pílula é espelhada: a ordem no DOM se inverte para "anterior" continuar à esquerda de "próxima".
    ring.after(...(layout.side === 'right' ? [next, prev] : [prev, next]));
  }
  side.onclick = () => {
    layout = { side: layout.side === 'right' ? 'left' : 'right' };
    applySide();
    actions.layoutChanged(layout);
  };
  applySide();

  // ---------- abrir/fechar Ajustes ----------
  let messageWanted = false;
  function toggleSettings(open = settings.hidden) {
    const viaKeyboard = gear.matches(':focus-visible');
    settings.hidden = !open;
    if (!open) dock.style.removeProperty('--limite'); // a próxima abertura mede de novo
    gear.setAttribute('aria-expanded', String(open));
    message.hidden = open || !messageWanted; // um cartão por vez
    syncCollapse();
    if (open) actions.settingsOpened();
    if (open && viaKeyboard) voice.focus();
    syncScrollEdge();
  }
  // Degradê na borda de baixo enquanto o painel ainda tem conteúdo abaixo: sem ele, os atalhos somem sem aviso.
  function syncScrollEdge() {
    scroller.classList.toggle('more', scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 1);
  }
  scroller.addEventListener('scroll', syncScrollEdge, { passive: true });
  new ResizeObserver(syncScrollEdge).observe(scroller);
  // Clique fora fecha os Ajustes.
  document.addEventListener('pointerdown', (e) => {
    if (!settings.hidden && !e.composedPath().includes(host)) toggleSettings(false);
  }, true);

  // ---------- dica de primeiro uso (⌥-clique) ----------
  // Aparece na primeira leitura, onde o cartão está livre. Sai e não volta quando a pessoa a dispensa, usa o ⌥-clique,
  // ou quando outro aviso (fim, erro) ou o ✕ a tira de cena.
  let hintDone = initial.hintSeen;
  let hintShowing = false;
  let noticeShowing = false;
  function endHint() {
    if (hintDone) return;
    hintDone = true;
    actions.hintSeen();
  }
  /** O caminho de volta: o play; sem texto ou sem vozes (play desativado), a ação do cartão; senão, o ⚙. */
  const primary = () => (!play.disabled ? play
    : [retry, readPage, gotIt].find((b) => !b.hidden && !message.hidden) ?? gear);

  /** Texto do cartão que a pessoa fechou; não volta até a mensagem mudar. */
  let closed: string | null = null;
  /** "Entendi" ou Esc: dispensa o aviso, a dica de primeiro uso ou fecha o cartão. */
  function closeCard() {
    const hadFocus = message.contains(root.activeElement);
    if (noticeShowing) actions.dismissNotice(); // a próxima mensagem, se houver, toma o lugar
    else {
      if (hintShowing) endHint();
      closed = messageText.textContent;
      repaint();
    }
    if (hadFocus) primary().focus(); // o foco não se perde com o botão
  }
  gotIt.onclick = closeCard;

  /** Esc: fecha os Ajustes ou o cartão. O cartão que é o único caminho de volta (play desativado, sem "Entendi") fica. */
  function escape(): boolean {
    if (!settings.hidden) {
      const inside = root.activeElement !== null;
      toggleSettings(false);
      if (inside) gear.focus(); // com o foco na página, ele não é puxado para o player
      return true;
    }
    if (message.hidden || (play.disabled && gotIt.hidden && (!retry.hidden || !readPage.hidden))) return false;
    closeCard();
    return true;
  }
  // Com o foco na página. Sem preventDefault: a página também recebe o Esc dela.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !host.hidden && !e.defaultPrevented && !e.composedPath().includes(host)) escape();
  });

  // ---------- foco: ao fechar, volta para onde estava antes de entrar no player ----------
  let returnFocus: HTMLElement | null = null;
  host.addEventListener('focusin', (e) => {
    const from = e.relatedTarget as HTMLElement | null;
    if (from && !host.contains(from)) returnFocus = from;
  });
  function close() {
    toggleSettings(false);
    actions.close();
    if (returnFocus?.isConnected) returnFocus.focus();
    returnFocus = null;
  }
  /** Esc sem nada aberto: o foco sai do player (para onde estava, ou para a página) e a leitura segue. */
  function leave(): boolean {
    if (!settings.hidden || !message.hidden) return false; // o cartão que ficou é o único caminho de volta: o foco fica nele
    if (returnFocus?.isConnected) returnFocus.focus();
    else (root.activeElement as HTMLElement | null)?.blur();
    return true;
  }

  // ---------- recolher durante a fala ----------
  // Recolhe quando está falando, sem cartão aberto, sem foco de teclado no player e sem o ponteiro sobre a pílula (o hover a abre).
  // O clique do mouse no play não conta como foco de teclado: senão a pílula nunca recolheria depois do play.
  let talking = false;
  let kbFocus = false;
  let hovered = false;
  let collapseTimer = 0;
  function syncCollapse(delay = COLLAPSE_AFTER_MS) {
    const can = talking && !kbFocus && settings.hidden && message.hidden;
    const collapsed = dock.classList.contains('collapsed');
    if (!can) dock.classList.remove('collapsed');
    if (!can || collapsed || hovered) {
      clearTimeout(collapseTimer);
      collapseTimer = 0;
      return;
    }
    // update() chega a cada frase: um timer já armado não recomeça.
    collapseTimer ||= window.setTimeout(() => {
      collapseTimer = 0;
      dock.classList.add('collapsed');
    }, delay);
  }
  root.addEventListener('focusin', (e) => {
    const target = e.target as HTMLElement;
    kbFocus = ![play, prev, next].includes(target as HTMLButtonElement) || target.matches(':focus-visible');
    syncCollapse();
  });
  root.addEventListener('focusout', (e) => {
    if (root.contains((e as FocusEvent).relatedTarget as Node | null)) return; // o foco seguiu dentro do player
    kbFocus = false;
    syncCollapse(RECOLLAPSE_MS);
  });
  let hoverTimer = 0;
  pill.addEventListener('pointerenter', () => {
    hovered = true;
    clearTimeout(collapseTimer);
    collapseTimer = 0;
    // O play fica na ponta do canto: abrir não o tira de baixo do cursor. O cursor que só cruza o canto não abre.
    hoverTimer = window.setTimeout(() => dock.classList.remove('collapsed'), HOVER_INTENT_MS);
  });
  pill.addEventListener('pointerleave', () => {
    hovered = false;
    clearTimeout(hoverTimer);
    syncCollapse(RECOLLAPSE_MS);
  });

  // ---------- teclado dentro do player ----------
  dock.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement;
    // Seletor, controle de volume e caixas de marcar usam as setas e o Espaço por conta própria.
    const inSelect = target.tagName === 'SELECT' || target.tagName === 'INPUT';
    const onButton = target.tagName === 'BUTTON';
    let handled = true;
    if (e.key === 'Escape') handled = escape() || leave();
    // Num botão, o Espaço já o aciona; no ✕, não: quem aperta Espaço quer pausar, e fechar ali encerraria a leitura.
    else if (e.key === ' ' && !inSelect && (!onButton || target === closeBtn)) actions.togglePlay();
    else if (e.key === 'ArrowLeft' && !inSelect) actions.prev();
    else if (e.key === 'ArrowRight' && !inSelect) actions.next();
    else if ((e.key === '-' || e.key === '_') && !inSelect) flashRate(-1);
    else if ((e.key === '+' || e.key === '=') && !inSelect) flashRate(1);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation(); // a página não deve reagir às teclas usadas pelo player
    }
  });

  let lastAnnounced = '';
  let wasFinished = false;
  let lastDownload: DownloadState['phase'] | null = null;

  // ---------- estados que o próprio player cronometra ----------
  let last: PlayerState | null = null;
  const repaint = () => last && update(last);
  let slow = false; // a voz está demorando a começar
  let slowTimer = 0;
  function watchStart(waiting: boolean) {
    if (!waiting) {
      clearTimeout(slowTimer);
      slowTimer = 0;
      slow = false;
    } else if (!slow) {
      slowTimer ||= window.setTimeout(() => {
        slowTimer = 0;
        slow = true;
        repaint();
      }, SLOW_START_MS);
    }
  }
  let flash: string | null = null;
  let flashTimer = 0;
  /** Atalho de velocidade: o valor aparece na pílula e é anunciado, mesmo no limite. */
  function flashRate(dir: 1 | -1) {
    stepRate(dir);
    showFlash(t('speedNow', `${fmt(rate)}×`));
  }
  /** Um retorno curto no lugar do tempo restante, com a pílula aberta, e anunciado. */
  function showFlash(text: string) {
    flash = text;
    announcer.textContent = flash;
    clearTimeout(flashTimer);
    flashTimer = window.setTimeout(() => {
      flash = null;
      repaint();
    }, FLASH_MS);
    repaint();
  }

  function update(s: PlayerState) {
    last = s;
    const held = [retry, readPage, gotIt].find((b) => b === root.activeElement);
    watchStart(s.waiting);
    const speaking = s.playing && !s.paused;
    // Fim: a leitura chegou à última frase sozinha. O play vira "Ouvir de novo".
    const finished = !s.playing && s.total > 0 && s.index >= s.total;
    const [iconName, label] = speaking ? (['pause', t('pause')] as const)
      : finished ? (['replay', t('replay')] as const) : (['play', t('play')] as const);
    play.replaceChildren(icon(iconName));
    play.title = `${label} (${PLAY_KEYS.hint})`;
    play.setAttribute('aria-label', label);
    play.disabled = s.loading || s.total === 0; // sem texto carregado, o play não tem o que tocar
    prev.disabled = next.disabled = play.disabled;
    // Na última frase não há próxima. aria-disabled em vez de disabled: o foco não se perde no botão.
    next.setAttribute('aria-disabled', String(s.index >= s.total - 1));

    const current = Math.min(s.index + 1, s.total);
    const pct = s.total ? (finished ? 100 : (Math.min(s.index, s.total) / s.total) * 100) : 0;
    ringFill.setAttribute('stroke-dashoffset', String(RING * (1 - pct / 100)));
    bar.setAttribute('aria-valuenow', String(Math.round(pct)));
    bar.setAttribute('aria-valuetext', s.total ? t('statusPosition', fmt(current), fmt(s.total)) : t('noText'));
    if (finished && !wasFinished) {
      ring.classList.remove('done');
      void ring.getBoundingClientRect(); // reinicia a animação se a pessoa ouvir de novo até o fim
      ring.classList.add('done');
    }
    if (!finished) ring.classList.remove('done');
    wasFinished = finished;

    // Pílula: só o essencial, curto em qualquer idioma. Tempo restante enquanto lê; o motivo por extenso vai para o cartão.
    const noVoices = s.card?.kind === 'noVoices';
    const downloading = s.download.phase === 'downloading';
    status.textContent = flash ?? (slow ? t('statusPreparingVoice') : s.loading ? t('statusLoading') : noVoices && !downloading ? t('statusNoVoices')
      : downloading ? t('statusNatural', fmtPct(s.download.pct)) : s.total === 0 ? t('noText')
      : finished ? t('statusEnded') : s.remainingMs !== null ? fmtRemaining(s.remainingMs) : '')
      + (flash === null && s.costUsd !== null ? ` · ${fmtUsd(s.costUsd, LANG)}` : '');
    status.classList.toggle('quiet', flash === null && (slow || s.loading || s.total === 0));

    // Cartão: a mensagem vem decidida; sem ela, a dica de primeiro uso pode ocupar o lugar durante a leitura.
    const m = noVoices && downloading ? null : s.card; // a voz está chegando: a pílula mostra o progresso
    const text = m ? cardText(m) : null;
    const alert = m && m.tone !== 'info' ? text : null; // erros e avisos são anunciados como estão
    noticeShowing = m?.action === 'dismiss' || m?.action === 'retryOrDismiss';
    const showHint = !hintDone && m === null && s.playing;
    if (hintShowing && !showHint) endHint(); // outro cartão ou o ✕ tomou o lugar da dica
    hintShowing = showHint;
    const shown = showHint ? t(IS_MAC ? 'hintAltClickMac' : 'hintAltClickOther') : text;
    gotIt.hidden = !showHint && !noticeShowing;
    if (shown !== closed) closed = null;
    messageWanted = shown !== null && closed === null;
    messageText.textContent = shown ?? '';
    const offer = IS_SAFARI && m?.kind === 'noVoices' ? s.download.offers[0] : undefined;
    message.classList.toggle('error', m?.tone === 'error' && !offer); // o convite para baixar a 1ª voz não é um erro
    retry.hidden = m?.action !== 'retry' && m?.action !== 'retryOrDismiss';
    cardDownload = offer?.model ?? null;
    retry.textContent = offer ? t('noVoicesDownload', sizeOf(offer.bytes)) : t('retry');
    readPage.hidden = m?.action !== 'readPage';
    message.hidden = !messageWanted || !settings.hidden;
    if (held && (held.hidden || message.hidden)) primary().focus(); // a ação sumiu: o foco não cai na página
    talking = speaking && !slow && flash === null; // preparando a voz ou mostrando a velocidade, a pílula fica aberta
    syncCollapse();

    // Anuncia só mudanças de estado.
    const heard = m?.kind === 'summary' ? text : null;
    const announcement = alert
      ?? (s.loading ? '' : finished ? [t('statusEnded'), heard].filter(Boolean).join('. ')
        : slow ? t('statusPreparingVoice') : s.waiting ? lastAnnounced // "Lendo" só quando o som começa
        : speaking ? t('announceReading') : s.playing ? t('announcePaused') : '');
    if (announcement !== lastAnnounced) {
      lastAnnounced = announcement;
      announcer.textContent = announcement;
    }

    // Voz natural nos Ajustes. Pronta, ela é anunciada uma vez; o anúncio de estado seguinte não a repete.
    const d = s.download;
    naturalText.textContent = d.phase === 'downloading' ? t('naturalProgress', fmtPct(d.pct))
      : d.phase === 'failed' ? t('naturalFailedShort') : t('naturalOffer');
    const offers = d.offers.map((o) => `${o.model}:${o.bytes}`).join(',');
    if (offers !== naturalOffers) {
      naturalOffers = offers;
      // A oferta muda com o foco num botão quando um modelo chega de outra aba.
      const focused = [...naturalBtns.querySelectorAll('button')].find((b) => b === root.activeElement);
      naturalBtns.replaceChildren(...d.offers.map((o, i) => {
        const langs = t(o.model === 'kitten' ? 'naturalModelKitten' : 'naturalModelKokoro');
        // Com dois para escolher, o primeiro é o padrão do idioma: ele fala a língua da página, então "Recomendada" basta.
        const recommended = i === 0 && d.offers.length > 1;
        const b = h('button', { type: 'button', value: o.model, textContent: `${recommended ? t('naturalRecommended') : langs} · ${sizeOf(o.bytes)}` });
        b.setAttribute('aria-label', t(recommended ? 'naturalDownloadRecommended' : 'naturalDownloadLabel', langs, sizeOf(o.bytes)));
        b.onclick = () => actions.downloadNeural(o.model);
        return b;
      }));
      // Na mesma oferta, se ela continua; se sumiu, no seletor de voz.
      if (focused) ([...naturalBtns.querySelectorAll('button')].find((b) => b.value === focused.value) ?? voice).focus();
    }
    natural.hidden = !downloading && !d.offers.length; // depois de o foco sair dos botões
    // Os botões somem durante o download: o foco, se estava num deles, vai para o seletor de voz em vez de se perder.
    if (downloading && naturalBtns.contains(root.activeElement)) voice.focus();
    naturalBtns.hidden = downloading;
    // A maior espera do produto merece um fecho à vista, não só para o leitor de tela: a pílula confirma a voz nova.
    const justReady = lastDownload === 'downloading' && d.phase === 'ready' && d.ok;
    lastDownload = d.phase;
    if (justReady) showFlash(t('naturalReady'));
  }

  return {
    host,
    // Recolhida, o dock mantém a largura: a área ocupada é só a pílula (os cartões estão fechados).
    dockRect: () => (dock.classList.contains('collapsed') ? pill : dock).getBoundingClientRect(),
    settingsOpen: () => !settings.hidden,
    fitSettings(bottom) {
      // O painel acaba 12px acima da pílula; começa 8px abaixo da frase, com no mínimo 240px para os controles.
      const room = pill.getBoundingClientRect().top - 12 - (bottom + 8);
      dock.style.setProperty('--limite', `${Math.max(SETTINGS_MIN_H, Math.round(room))}px`);
      syncScrollEdge();
    },
    focus() {
      host.hidden = false;
      primary().focus();
      kbFocus = true; // atalho de teclado: abre a pílula mesmo que o navegador não marque o foco como visível
      syncCollapse();
    },
    update,
    hideHint: endHint,
    setVoices(groups, selected) {
      voiceGroups = groups;
      currentVoice = selected;
      renderVoices(selected);
      voiceTip.hidden = !IS_MAC || !selected || groups.primary.some((g) => g.voices.some(isQuality));
      if (voiceTip.hidden) voice.removeAttribute('aria-describedby');
      else voice.setAttribute('aria-describedby', voiceTip.id);
    },
  };
}
