// Player em Cápsula de canto (brief: .impeccable/mocks/decision/brief-capsula.md; referência: 5-capsula-de-canto.png).
// Uma pílula com o play dentro do anel de progresso, o tempo restante, Ajustes e fechar. Voz, velocidade, lado e
// atalhos ficam no painel Ajustes, que sobe da pílula; fim, erros e avisos aparecem num cartão na mesma posição.
// Tudo num Shadow DOM, para não herdar nem vazar CSS da página.

import { t, uiLang } from './i18n';
import { isQuality, voiceLabel, type GroupedVoices, type VoiceGroup } from './voices';

/** Modelo da voz natural: o Kitten (só português) ou o Kokoro (português, espanhol e inglês). */
export type NaturalModel = 'kitten' | 'kokoro';

/**
 * Download da voz natural: oferta nos Ajustes (um botão por modelo ainda não baixado), progresso, falha (os botões
 * voltam) ou pronta (some dos Ajustes quando não resta modelo para baixar).
 */
export interface DownloadState {
  phase: 'offer' | 'downloading' | 'failed' | 'ready';
  /** Fração baixada, de 0 a 1. */
  pct: number;
  /** Modelos que ainda podem ser baixados, com o tamanho; o padrão do idioma da página vem primeiro. */
  offers: { model: NaturalModel; bytes: number }[];
}

export interface PlayerState {
  index: number;
  total: number;
  playing: boolean;
  paused: boolean;
  error: string | null;
  loading: boolean;
  /** Preenchido ao fim da leitura: quantas frases foram ouvidas e por quanto tempo de fala. */
  summary: { sentences: number; ms: number } | null;
  /** Estimativa do tempo de fala que falta, ou null quando não há o que estimar. */
  remainingMs: number | null;
  /** O erro de "sem vozes" oferece tentar de novo. */
  canRetry: boolean;
  /** O erro de "nada selecionado" oferece ler a página toda. */
  canReadPage: boolean;
  download: DownloadState;
  /** Aviso que fica no cartão até a pessoa dispensar (a leitura continua), como a troca para a voz do sistema. */
  notice: string | null;
}

export interface PlayerLayout {
  side: 'left' | 'right';
}

export interface PlayerActions {
  togglePlay(): void;
  prev(): void;
  next(): void;
  close(): void;
  retry(): void;
  readPage(): void;
  setRate(rate: number): void;
  setVoice(voiceName: string): void;
  layoutChanged(layout: PlayerLayout): void;
  /** A dica de primeiro uso saiu de cena (dispensada, usada ou substituída): não volta mais. */
  hintSeen(): void;
  /** O painel Ajustes abriu: a frase lida pode ter ficado embaixo dele. */
  settingsOpened(): void;
  /** A pessoa pediu para baixar a voz natural com este modelo. */
  downloadNeural(model: NaturalModel): void;
  /** A pessoa dispensou o aviso do cartão. */
  dismissNotice(): void;
}

export interface PlayerView {
  host: HTMLElement;
  /** Põe o foco no play (atalho de teclado global). */
  focus(): void;
  /** Área que o player ocupa na janela agora (pílula mais o painel ou cartão aberto). */
  dockRect(): DOMRect;
  update(state: PlayerState): void;
  /** A pessoa já usou o recurso da dica (⌥-clique): tira a dica. */
  hideHint(): void;
  setVoices(groups: GroupedVoices, selected: string): void;
}

export const RATES = [0.75, 1, 1.25, 1.5, 2];

const STYLE = `
  :host { all: initial; }
  /* O all: initial acima zera o display do host e vence o [hidden] do navegador: sem esta regra o ✕ não esconde o player. */
  :host([hidden]), [hidden] { display: none !important; }
  /* Texto só para leitores de tela: anuncia eventos sem aparecer na tela. */
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  ::selection { background: rgba(255, 216, 77, .35); }

  .dock {
    --ink: #1F2A44; --ink-2: #2C3858; --ink-3: #3A4769;
    --paper: #EEF1F7; --muted: #A9B3C7; --borda: #6E7A94; --marca: #FFD84D; --ambar: #FF9F1C; --erro: #FFB4A8;
    --float: 0 10px 30px rgba(15, 22, 40, .35), 0 0 0 1px rgba(255, 255, 255, .12);
    position: fixed; right: 16px; bottom: 16px; z-index: 2147483647;
    display: flex; flex-direction: column; align-items: flex-end; gap: 12px;
    width: min(316px, calc(100vw - 32px));
    color: var(--paper); color-scheme: dark; /* menus nativos no tema escuro */
    font: 13px/1.35 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  }
  .dock.left { right: auto; left: 16px; align-items: flex-start; }

  /* A pílula: o player do dia a dia. */
  .pill {
    display: flex; align-items: center; gap: 4px; width: 100%; box-sizing: border-box;
    padding: 4px 8px 4px 4px; border-radius: 9999px; background: var(--ink); box-shadow: var(--float);
  }
  .ring { position: relative; flex: none; width: 56px; height: 56px; display: grid; place-items: center; }
  /* A barra de progresso é irmã do play, não mãe dele: dentro de um progressbar o botão ficaria inacessível. */
  .ring .bar { position: absolute; inset: 0; pointer-events: none; }
  .ring .track { display: block; width: 56px; height: 56px; transform: rotate(-90deg); }
  .ring circle { fill: none; stroke-width: 3; }
  .ring .bg { stroke: var(--borda); }
  .ring .fg { stroke: var(--marca); stroke-linecap: round; transition: stroke-dashoffset .2s cubic-bezier(.16, 1, .3, 1); }
  /* Fim da leitura: uma passada de marca-texto pelo anel, uma única vez. */
  .ring.done .fg { animation: fala-sweep .9s cubic-bezier(.16, 1, .3, 1); }
  @keyframes fala-sweep { 0% { stroke: var(--paper); stroke-width: 5; } 100% { stroke: var(--marca); stroke-width: 3; } }
  .status { flex: 1; min-width: 0; padding: 0 4px 0 6px; font-variant-numeric: tabular-nums;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .status.quiet { color: var(--muted); }

  /* À direita a pílula espelha: o play fica na ponta do canto, no mesmo lugar recolhida ou aberta, e um segundo clique
     depois de pausar cai de novo nele (não no ✕). O Tab segue a ordem do DOM: do canto para dentro, nos dois lados. */
  .dock:not(.left) .pill { flex-direction: row-reverse; padding: 4px 4px 4px 8px; }
  .dock:not(.left) .status { padding: 0 6px 0 4px; text-align: right; }
  .dock:not(.left) .card.settings::after { right: auto; left: 54px; }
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
    transition: width .4s cubic-bezier(.16, 1, .3, 1), padding .4s cubic-bezier(.16, 1, .3, 1),
      gap .4s cubic-bezier(.16, 1, .3, 1), flex .4s cubic-bezier(.16, 1, .3, 1), opacity .3s ease;
  }
  .dock.collapsed .pill { width: 64px; padding: 4px; gap: 0; opacity: .7; }
  .dock.collapsed .status, .dock.collapsed .pill > .icon { flex: 0 0 0; width: 0; padding: 0; overflow: hidden; opacity: 0; }

  button { all: unset; box-sizing: border-box; display: inline-grid; place-items: center; cursor: pointer; }
  button:focus-visible, select:focus-visible { outline: 2px solid var(--paper); outline-offset: 2px; }
  .play:focus-visible { outline-offset: 6px; } /* fora do anel de progresso, sobre a tinta da pílula */
  .play { width: 44px; height: 44px; border-radius: 50%; background: var(--ambar); color: var(--ink); }
  .play:hover { background: #FFB04A; }
  .play:active { background: #F08A00; }
  .play:disabled { background: var(--ink-3); color: var(--muted); cursor: default; }
  .icon { flex: none; width: 32px; height: 32px; border-radius: 8px; color: var(--paper); }
  .icon:hover, .icon[aria-expanded="true"] { background: var(--ink-2); }
  .icon:active { background: var(--ink-3); }
  svg { width: 18px; height: 18px; fill: currentColor; }
  .play svg { width: 20px; height: 20px; }

  /* Cartões que sobem da pílula: Ajustes, fim da leitura e erros. */
  .card {
    position: relative; width: 100%; box-sizing: border-box; padding: 14px 16px 12px;
    border-radius: 16px; background: var(--ink); box-shadow: var(--float);
  }
  /* Setinha apontando para o botão que abriu o cartão (Ajustes) ou para o play (avisos). */
  .card::after {
    content: ''; position: absolute; bottom: -6px; width: 12px; height: 12px; background: var(--ink);
    transform: rotate(45deg); box-shadow: 1px 1px 0 rgba(255, 255, 255, .12);
  }
  .card.settings::after { right: 54px; } /* centro a 60px da borda: o centro do ⚙ */
  .card.message::after { left: 26px; }
  h2 { all: unset; display: block; font-size: 15px; font-weight: 600; margin-bottom: 4px; }
  .label { display: block; font-weight: 600; margin: 10px 0 6px; }
  select {
    width: 100%; font: inherit; color: var(--paper); background: var(--ink-2);
    border: 1px solid var(--borda); border-radius: 8px; padding: 6px 8px; cursor: pointer;
  }
  select:hover { background: var(--ink-3); }
  .tip { all: unset; display: block; margin-top: 6px; color: var(--muted); font-size: 11.5px; text-wrap: pretty; }
  .natural { display: flex; align-items: center; gap: 8px; margin-top: 8px; color: var(--muted); font-size: 12px;
    font-variant-numeric: tabular-nums; }
  .natural { flex-wrap: wrap; }
  .natural span { flex: 1 1 100%; min-width: 0; }
  .natural .models { display: flex; flex-wrap: wrap; gap: 6px; }
  .natural button { padding: 4px 12px; border-radius: 9999px; background: var(--ink-2); border: 1px solid var(--borda);
    color: var(--paper); }
  .natural button:hover { background: var(--ink-3); }
  .speeds { display: flex; padding: 3px; border: 1px solid var(--borda); border-radius: 9999px; }
  .speeds button { flex: 1; height: 28px; border-radius: 9999px; font-variant-numeric: tabular-nums; }
  .speeds button:hover { background: var(--ink-2); }
  .speeds button[aria-checked="true"] { background: var(--ambar); color: var(--ink); font-weight: 600; }
  .text-btn { display: block; margin: 12px auto 0; padding: 4px 8px; border-radius: 8px; color: var(--muted); }
  .text-btn:hover { color: var(--paper); background: var(--ink-2); }
  .keys { all: unset; display: block; margin: 10px -16px -12px; padding: 8px 16px 10px; border-top: 1px solid var(--ink-3);
    color: var(--muted); font-size: 11.5px; text-wrap: balance; }
  .message p { all: unset; display: block; }
  .message.error p { color: var(--erro); }
  .message .action { margin-top: 10px; padding: 6px 12px; border-radius: 9999px; background: var(--ink-2);
    border: 1px solid var(--borda); }
  .message .action:hover { background: var(--ink-3); }

  @media (prefers-reduced-motion: reduce) { .ring .fg, .pill, .status, .pill > .icon { transition: none; } .ring.done .fg { animation: none; } }
`;

// Ícones em SVG próprios: glifos Unicode viram emoji em alguns sistemas.
const ICONS = {
  play: 'M8 5.5v13a1 1 0 0 0 1.5.86l10.4-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  replay: 'M12 5V2L7.5 6 12 10V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z',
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
const LANG = uiLang();
const fmt = (n: number) => n.toLocaleString(LANG); // separador de milhar e decimal do idioma da interface
const fmtPct = (n: number) => n.toLocaleString(LANG, { style: 'percent' });
/** Tamanho do download da voz natural, em MB decimais (como o Finder mostra). */
const sizeOf = (bytes: number) => (bytes / 1e6).toLocaleString(LANG, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 });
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

/** "≈ 14 min restantes" ou "menos de 1 min". */
function fmtRemaining(ms: number): string {
  if (ms < 60_000) return t('timeLeftUnderMinute');
  return t('timeLeft', fmtDuration(ms));
}

const RING = 2 * Math.PI * 26; // circunferência do anel de progresso (raio 26 numa caixa de 56)
const COLLAPSE_AFTER_MS = 2500; // fala começou: dá tempo de ver o tempo restante antes de recolher
const RECOLLAPSE_MS = 1500; // o foco ou o ponteiro saiu da pílula

export function createPlayer(initial: { rate: number; layout: PlayerLayout; hintSeen: boolean }, actions: PlayerActions): PlayerView {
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

  const gear = button('icon', t('settings'), 'settings', () => toggleSettings());
  gear.setAttribute('aria-expanded', 'false');
  const closeBtn = button('icon', t('close'), 'close', () => close());
  const pill = h('div', { className: 'pill' }, ring, status, gear, closeBtn);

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
  const side = h('button', { className: 'text-btn', type: 'button' });
  const keys = h('p', { className: 'keys', textContent: t(IS_MAC ? 'shortcutsMac' : 'shortcutsOther') });
  const settings = h('div', { className: 'card settings', hidden: true },
    h('h2', { textContent: t('settings'), id: 'fala-ajustes' }),
    voiceLabelEl, voice, voiceTip, natural, speedsLabel, speeds, side, keys);
  settings.setAttribute('role', 'dialog');
  settings.setAttribute('aria-labelledby', 'fala-ajustes');

  // ---------- cartão de avisos (fim, erros) ----------
  const messageText = h('p');
  const retry = h('button', { className: 'action', type: 'button', textContent: t('retry'), hidden: true });
  retry.onclick = () => actions.retry();
  const readPage = h('button', { className: 'action', type: 'button', textContent: t('readPage'), hidden: true });
  readPage.onclick = () => actions.readPage();
  const gotIt = h('button', { className: 'action', type: 'button', textContent: t('hintGotIt'), hidden: true });
  const message = h('div', { className: 'card message', hidden: true }, messageText, retry, readPage, gotIt);

  const dock = h('div', { className: 'dock' }, settings, message, pill);
  dock.setAttribute('role', 'region');
  dock.setAttribute('aria-label', 'Fala Aí');
  root.append(dock, announcer);
  document.documentElement.append(host);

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
    gear.setAttribute('aria-expanded', String(open));
    message.hidden = open || !messageWanted; // um cartão por vez
    syncCollapse();
    if (open) actions.settingsOpened();
    if (open && viaKeyboard) voice.focus();
  }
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
  // O "Entendi" dispensa a dica de primeiro uso ou um aviso.
  gotIt.onclick = () => {
    const hadFocus = root.activeElement === gotIt;
    if (noticeShowing) actions.dismissNotice();
    else endHint();
    messageWanted = false;
    message.hidden = true;
    syncCollapse();
    if (hadFocus) play.focus(); // o foco não se perde com o botão
  };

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
    kbFocus = e.target !== play || play.matches(':focus-visible');
    syncCollapse();
  });
  root.addEventListener('focusout', (e) => {
    if (root.contains((e as FocusEvent).relatedTarget as Node | null)) return; // o foco seguiu dentro do player
    kbFocus = false;
    syncCollapse(RECOLLAPSE_MS);
  });
  pill.addEventListener('pointerenter', () => {
    hovered = true;
    clearTimeout(collapseTimer);
    collapseTimer = 0;
    dock.classList.remove('collapsed'); // o play fica na ponta do canto: abrir não o tira de baixo do cursor
  });
  pill.addEventListener('pointerleave', () => {
    hovered = false;
    syncCollapse(RECOLLAPSE_MS);
  });

  // ---------- teclado dentro do player ----------
  dock.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement;
    const inSelect = target.tagName === 'SELECT';
    const onButton = target.tagName === 'BUTTON';
    let handled = true;
    if (e.key === 'Escape' && !settings.hidden) {
      toggleSettings(false);
      gear.focus();
    } else if (e.key === ' ' && !inSelect && !onButton) actions.togglePlay(); // num botão, o Espaço já o aciona
    else if (e.key === 'ArrowLeft' && !inSelect) actions.prev();
    else if (e.key === 'ArrowRight' && !inSelect) actions.next();
    else if ((e.key === '-' || e.key === '_') && !inSelect) stepRate(-1);
    else if ((e.key === '+' || e.key === '=') && !inSelect) stepRate(1);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation(); // a página não deve reagir às teclas usadas pelo player
    }
  });

  let lastAnnounced = '';
  let wasFinished = false;
  let lastDownload: DownloadState['phase'] | null = null;

  return {
    host,
    // Recolhida, o dock mantém a largura: a área ocupada é só a pílula (os cartões estão fechados).
    dockRect: () => (dock.classList.contains('collapsed') ? pill : dock).getBoundingClientRect(),
    focus() {
      host.hidden = false;
      play.focus();
      kbFocus = true; // atalho de teclado: abre a pílula mesmo que o navegador não marque o foco como visível
      syncCollapse();
    },
    update(s) {
      const speaking = s.playing && !s.paused;
      // Fim: a leitura chegou à última frase sozinha. O play vira "Ouvir de novo".
      const finished = !s.playing && s.total > 0 && s.index >= s.total;
      const empty = !s.loading && !s.error && s.total === 0;
      const [iconName, label] = speaking ? (['pause', t('pause')] as const)
        : finished ? (['replay', t('replay')] as const) : (['play', t('play')] as const);
      play.replaceChildren(icon(iconName));
      play.title = `${label} (${PLAY_KEYS.hint})`;
      play.setAttribute('aria-label', label);
      play.disabled = s.loading || s.total === 0; // sem texto carregado, o play não tem o que tocar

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
      const noVoices = !!s.error && s.canRetry;
      const downloading = s.download.phase === 'downloading';
      status.textContent = s.loading ? t('statusLoading') : noVoices ? t('statusNoVoices')
        : downloading ? t('statusNatural', fmtPct(s.download.pct)) : s.total === 0 ? t('noText')
        : finished ? t('statusEnded') : s.remainingMs !== null ? fmtRemaining(s.remainingMs) : '';
      status.classList.toggle('quiet', s.loading || s.total === 0);

      // Cartão: erro, página sem texto ou, ao fim, o resumo (o "Fim da leitura" já está na pílula). Nenhuma frase ouvida: sem resumo.
      const heard = !s.summary || s.summary.sentences === 0 ? null
        : s.summary.sentences === 1 ? t('statusEndedSummaryOne', fmtDuration(s.summary.ms))
        : t('statusEndedSummary', fmt(s.summary.sentences), fmtDuration(s.summary.ms));
      noticeShowing = !s.error && s.notice !== null;
      let cardText = s.error ?? s.notice ?? (finished ? heard : empty ? t('statusEmpty') : null);
      const showHint = !hintDone && cardText === null && s.playing;
      if (hintShowing && !showHint) endHint(); // outro cartão ou o ✕ tomou o lugar da dica
      hintShowing = showHint;
      if (showHint) cardText = t(IS_MAC ? 'hintAltClickMac' : 'hintAltClickOther');
      gotIt.hidden = !showHint && !noticeShowing;
      messageWanted = cardText !== null;
      messageText.textContent = cardText ?? '';
      message.classList.toggle('error', !!s.error);
      retry.hidden = !(s.error && s.canRetry);
      readPage.hidden = !(s.error && s.canReadPage);
      message.hidden = !messageWanted || !settings.hidden;
      talking = speaking;
      syncCollapse();

      // Anuncia só mudanças de estado.
      const announcement = s.error ?? s.notice
        ?? (s.loading ? '' : finished ? [t('statusEnded'), heard].filter(Boolean).join('. ') : speaking ? t('announceReading') : s.playing ? t('announcePaused') : '');
      if (announcement !== lastAnnounced) {
        lastAnnounced = announcement;
        announcer.textContent = announcement;
      }

      // Voz natural nos Ajustes. Pronta, ela é anunciada uma vez; o anúncio de estado seguinte não a repete.
      const d = s.download;
      natural.hidden = !downloading && !d.offers.length;
      naturalText.textContent = d.phase === 'downloading' ? t('naturalProgress', fmtPct(d.pct))
        : d.phase === 'failed' ? t('naturalFailedShort') : t('naturalOffer');
      const offers = d.offers.map((o) => `${o.model}:${o.bytes}`).join(',');
      if (offers !== naturalOffers) {
        naturalOffers = offers;
        naturalBtns.replaceChildren(...d.offers.map((o) => {
          const name = t(o.model === 'kitten' ? 'naturalModelKitten' : 'naturalModelKokoro');
          const b = h('button', { type: 'button', textContent: `${name} · ${sizeOf(o.bytes)}` });
          b.setAttribute('aria-label', t('naturalDownloadLabel', name, sizeOf(o.bytes)));
          b.onclick = () => actions.downloadNeural(o.model);
          return b;
        }));
      }
      // Os botões somem durante o download: o foco, se estava num deles, vai para o seletor de voz em vez de se perder.
      if (downloading && naturalBtns.contains(root.activeElement)) voice.focus();
      naturalBtns.hidden = downloading;
      if (lastDownload === 'downloading' && d.phase === 'ready') announcer.textContent = t('naturalReady');
      lastDownload = d.phase;
    },
    hideHint: endHint,
    setVoices(groups, selected) {
      voiceGroups = groups;
      currentVoice = selected;
      renderVoices(selected);
      voiceTip.hidden = !IS_MAC || groups.primary.some((g) => g.voices.some(isQuality));
      if (voiceTip.hidden) voice.removeAttribute('aria-describedby');
      else voice.setAttribute('aria-describedby', voiceTip.id);
    },
  };
}
