// Página de opções: a chave do OpenRouter e o modelo das vozes online. A chave fica aqui, numa página da extensão, e não
// nos Ajustes do player: lá ela estaria no DOM do site lido, ao alcance dos scripts dele. Depois de salva, só o Motor a
// recebe (pelo background); o Leitor sabe apenas que ela existe e qual é o modelo. Embaixo, o gasto total com as vozes
// online e o histórico por leitura (spend.ts), que o background grava.
import { browser } from 'wxt/browser';
import { t, uiLang } from '@/lib/i18n';
import type { BackgroundMessage } from '@/lib/messages';
import { OPENROUTER_MODELS } from '@/lib/online/catalog';
import { createOnlineSettings } from '@/lib/online/settings';
import { asLedger, fmtUsd, SPEND_KEY, totalUsd, type SpendLedger } from '@/lib/online/spend';
import { FITA_TOKENS, FITA_TOKENS_DARK } from '@/lib/tokens';

const KEYS_URL = 'https://openrouter.ai/keys';

// As cores da A Fita (DESIGN.md › Identity), as mesmas do player; o verde fica só na leitura, então aqui não aparece.
const CSS = `
  :root { ${FITA_TOKENS} color-scheme: light dark; --serifa: ui-serif, "Iowan Old Style", Palatino, Georgia, serif; }
  @media (prefers-color-scheme: dark) { :root { ${FITA_TOKENS_DARK} } }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--fita); color: var(--tinta);
    font: 400 .9375em/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
  main { max-width: 48em; margin: 0 auto; padding: 48px 24px; }
  .form { max-width: 31em; } /* o histórico, embaixo, usa a largura toda */
  h1 { font: 600 1.4667em/1.2 var(--serifa); margin: 0 0 12px; }
  p { margin: 0 0 12px; }
  .muted { color: var(--apoio); font-size: .9em; }
  .error { color: var(--erro); }
  a { color: var(--tinta); }
  label { display: block; margin: 24px 0 6px; font-weight: 600; }
  input, select { width: 100%; padding: 8px 10px; font: inherit; color: var(--tinta); background: var(--fita-2);
    border: 1px solid var(--linha); border-radius: 8px; }
  select { width: auto; max-width: 100%; padding-left: 6px; } /* o select nativo já recua o texto 4px */
  input::placeholder { color: var(--apoio); }
  .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  button { font: inherit; color: var(--tinta); background: var(--fita-2); border: 1px solid var(--linha);
    border-radius: 8px; padding: 6px 16px; cursor: pointer; }
  button:hover { background: var(--fita-3); }
  button:active { border-color: var(--tinta); }
  .main { font-weight: 600; }
  .danger { color: var(--erro); font-weight: 600; }
  [aria-invalid="true"] { border-color: var(--erro); }
  dialog { max-width: 26em; padding: 24px; color: var(--tinta); background: var(--fita); border: 1px solid var(--linha);
    border-radius: 12px; }
  dialog::backdrop { background: var(--fita); opacity: .7; }
  dialog .row { justify-content: flex-end; }
  :focus-visible { outline: 2px solid var(--tinta); outline-offset: 2px; }
  #key-help { margin-top: 6px; }
  [role="status"] { min-height: 1.5em; margin: 8px 0 0; }
  [role="status"] + label { margin-top: 16px; }
  .whole { white-space: nowrap; }
  h2 { font: 600 1.1333em/1.25 var(--serifa); margin: 48px 0 8px; }
  .total { font-size: 1.25em; font-variant-numeric: tabular-nums; margin: 0 0 4px; }
  [hidden] { display: none !important; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: .9em; }
  th { text-align: left; font-weight: 600; color: var(--apoio); }
  th, td { padding: 8px 16px 8px 0; border-bottom: 1px solid var(--fita-3); vertical-align: top; }
  td.num, th.num { text-align: right; padding-right: 0; font-variant-numeric: tabular-nums; white-space: nowrap; }
  td .muted { display: block; font-size: .9em; }
  .page { overflow-wrap: anywhere; }
  .date { white-space: nowrap; }
  /* Janela estreita: cada leitura vira um bloco, com a página e o custo em cima, a data e o modelo embaixo. */
  @media (max-width: 30em) {
    thead { position: absolute; clip-path: inset(50%); width: 1px; height: 1px; overflow: hidden; }
    table, tbody { display: block; }
    tr { display: grid; grid-template: "page cost" "date date" "model model" / 1fr auto; gap: 4px 12px; padding: 12px 0;
      border-bottom: 1px solid var(--fita-3); }
    td { padding: 0; border: 0; grid-area: date; }
    td.date .muted { display: inline; }
    td.page { grid-area: page; }
    td.model { grid-area: model; }
    td.num { grid-area: cost; }
  }
`;

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...kids: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids);
  return el;
}

/** O resultado de uma ação, ao lado dela: um aviso ou, com `error`, o que falhou e como seguir. */
function say(el: HTMLElement, text: string, error = false) {
  // O começo da chave fica inteiro numa linha: "sk-" sozinho ensinaria errado.
  el.replaceChildren(...text.split(/(sk-or-)/).map((s) => (s === 'sk-or-' ? h('span', { className: 'whole', textContent: s }) : s)));
  el.classList.toggle('error', error);
}

/** Pergunta antes de apagar, com o verbo no botão. Esc e Cancelar respondem não. */
function ask(question: string, verb: string): Promise<boolean> {
  const no = h('button', { type: 'button', textContent: t('optionsCancel'), autofocus: true });
  const yes = h('button', { type: 'button', textContent: verb, className: 'danger' });
  const box = h('dialog', {}, h('p', { id: 'question', textContent: question }), h('div', { className: 'row' }, no, yes));
  box.setAttribute('aria-labelledby', 'question');
  no.onclick = () => box.close();
  yes.onclick = () => box.close('yes');
  document.body.append(box);
  box.showModal();
  return new Promise((resolve) => {
    box.onclose = () => {
      box.remove();
      resolve(box.returnValue === 'yes');
    };
  });
}

/** O texto com "openrouter.ai/keys" virando link. */
function withKeysLink(text: string): (Node | string)[] {
  const at = text.indexOf('openrouter.ai/keys');
  if (at < 0) return [text];
  const link = h('a', { href: KEYS_URL, target: '_blank', rel: 'noopener', textContent: 'openrouter.ai/keys' });
  return [text.slice(0, at), link, text.slice(at + 'openrouter.ai/keys'.length)];
}

async function main() {
  document.documentElement.lang = uiLang();
  document.title = `${t('optionsTitle')} · Fala Aí`;
  document.head.append(h('style', { textContent: CSS }));

  const key = h('input', { id: 'key', type: 'password', autocomplete: 'off', spellcheck: false });
  key.setAttribute('aria-describedby', 'key-help key-status');
  const model = h('select', { id: 'model' },
    ...OPENROUTER_MODELS.map((m) => h('option', {
      value: m.id, textContent: `${m.label} · ${m.vendor}${m.free ? ` (${t('optionsFree')})` : ''}`,
    })));
  const save = h('button', { type: 'button', textContent: t('optionsSave'), className: 'main' });
  save.setAttribute('aria-describedby', 'privacy');
  const remove = h('button', { type: 'button', textContent: t('optionsRemove'), hidden: true });
  const status = h('p', { role: 'status', id: 'key-status' });
  const modelStatus = h('p', { role: 'status' });

  document.body.append(h('main', {},
    h('div', { className: 'form' },
      h('h1', { textContent: t('optionsTitle') }),
      h('p', { textContent: t('optionsIntro') }),
      h('label', { htmlFor: 'key', textContent: t('optionsKey') }),
      key,
      h('p', { className: 'muted', id: 'key-help' }, ...withKeysLink(t('optionsKeyHelp'))),
      // Ao lado do botão: salvar a chave é o consentimento para o texto ir a terceiros (App Review 5.1.2(i)).
      h('p', { id: 'privacy', textContent: t('optionsPrivacy') }),
      h('div', { className: 'row' }, save, remove),
      status,
      h('label', { htmlFor: 'model', textContent: t('optionsModel') }),
      model,
      modelStatus,
    ),
    ...spendSection(),
  ));

  const settings = createOnlineSettings(browser.storage.local);
  // A leitura do storage pode demorar ou falhar com a página já em uso: ela não passa por cima do que a pessoa fez antes.
  let keyKnown = false;
  let modelKnown = false;
  /** A chave salva aparece só pelos últimos 4 caracteres, no placeholder. */
  const showStored = (saved: string) => {
    keyKnown = true;
    key.placeholder = saved ? t('optionsKeyStored', saved.slice(-4)) : 'sk-or-…';
    remove.hidden = !saved;
  };

  async function saveKey() {
    const value = key.value.trim();
    // Uma senha ou a chave de outro serviço só falharia depois, no meio da leitura.
    if (!value.startsWith('sk-or-')) {
      say(status, t(value ? 'optionsBadKey' : 'optionsEmpty'), true);
      key.ariaInvalid = 'true';
      key.focus();
      return;
    }
    try {
      await settings.saveKey(value, modelKnown ? model.value : undefined);
    } catch {
      say(status, t('optionsFailed'), true);
      return;
    }
    key.value = '';
    showStored(value);
    say(status, t('optionsSaved'));
  }
  key.oninput = () => {
    key.ariaInvalid = null;
    say(status, '');
  };
  save.onclick = () => void saveKey();
  key.onkeydown = (e) => {
    if (e.key === 'Enter') void saveKey();
  };
  remove.onclick = async () => {
    if (!(await ask(t('optionsRemoveConfirm'), t('optionsRemove')))) return;
    try {
      await settings.removeKey();
    } catch {
      say(status, t('optionsFailed'), true);
      return;
    }
    key.value = '';
    showStored('');
    say(status, t('optionsRemoved'));
    key.focus(); // o botão que tinha o foco sumiu
  };
  let savedModel = model.value;
  model.onchange = async () => {
    const known = modelKnown;
    modelKnown = true;
    try {
      await settings.setModel(model.value);
      savedModel = model.value;
      say(modelStatus, '');
    } catch {
      model.value = savedModel;
      modelKnown = known;
      say(modelStatus, t('optionsFailed'), true);
    }
  };

  try {
    const stored = await settings.read();
    if (!modelKnown) model.value = savedModel = stored.model;
    modelKnown = true;
    if (!keyKnown) showStored(stored.key);
  } catch {
    say(status, t('optionsReadFailed'), true);
  }
}

const modelLabel = (id: string) => OPENROUTER_MODELS.find((m) => m.id === id)?.label ?? id;

/** O gasto total e o histórico, mais recente primeiro; acompanha as leituras abertas em outras abas. */
function spendSection(): HTMLElement[] {
  const lang = uiLang();
  const day = new Intl.DateTimeFormat(lang, { dateStyle: 'short' });
  const hour = new Intl.DateTimeFormat(lang, { timeStyle: 'short' });
  const count = new Intl.NumberFormat(lang);
  const title = h('h2', { id: 'spend', textContent: t('spendTitle'), tabIndex: -1 });
  // Tudo começa escondido: só show() sabe se há gastos, e um vazio antes disso (ou se a leitura falhar) seria falso.
  const total = h('p', { className: 'total', hidden: true });
  const note = h('p', { className: 'muted', textContent: t('spendNote'), hidden: true });
  const empty = h('p', { className: 'muted', textContent: t('spendEmpty'), hidden: true });
  const rows = h('tbody');
  const th = (text: string, num = false) => h('th', { scope: 'col', textContent: text, className: num ? 'num' : '' });
  const table = h('table', { hidden: true },
    h('thead', {}, h('tr', {}, th(t('spendDate')), th(t('spendPage')), th(t('spendModel')), th(t('spendCost'), true))),
    rows);
  table.setAttribute('aria-labelledby', 'spend');
  const clear = h('button', { type: 'button', textContent: t('spendClear'), hidden: true });
  const done = h('p', { role: 'status' });

  function show(l: SpendLedger) {
    const estimated = l.entries.some((e) => e.pending.length);
    total.textContent = t('spendTotal', `${estimated ? '≈ ' : ''}${fmtUsd(totalUsd(l), lang)}`);
    const entries = [...l.entries].sort((a, b) => b.at - a.at);
    const none = !entries.length && !l.olderUsd;
    empty.hidden = !none;
    total.hidden = note.hidden = clear.hidden = none;
    table.hidden = !entries.length;
    rows.replaceChildren(...entries.map((e) => h('tr', {},
      h('td', { className: 'date' }, day.format(e.at), ' ', h('span', { className: 'muted', textContent: hour.format(e.at) })),
      h('td', { className: 'page' }, e.title, h('span', { className: 'muted', textContent: e.site })),
      h('td', { className: 'model' }, modelLabel(e.model), h('span', { className: 'muted', textContent: t('spendChars', count.format(e.chars)) })),
      // ≈: parte do valor ainda é a estimativa, à espera do que o OpenRouter cobrou.
      h('td', { className: 'num', textContent: e.usd === 0 ? t('optionsFree') : `${e.pending.length ? '≈ ' : ''}${fmtUsd(e.usd, lang)}` }),
    )));
  }

  const load = async () => show(asLedger((await browser.storage.local.get(SPEND_KEY))[SPEND_KEY]));
  load().catch(() => say(done, t('optionsReadFailed'), true));
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && SPEND_KEY in changes) show(asLedger(changes[SPEND_KEY]!.newValue));
  });
  clear.onclick = async () => {
    if (!(await ask(t('spendClearConfirm'), t('spendClear')))) return;
    const ok = await browser.runtime.sendMessage({ type: 'spend-clear' } satisfies BackgroundMessage).catch(() => false);
    say(done, t(ok ? 'spendCleared' : 'spendClearFailed'), !ok);
    if (ok) title.focus(); // o botão que tinha o foco sumiu
  };

  return [
    title,
    total,
    note,
    empty,
    table,
    h('div', { className: 'row' }, clear),
    done,
  ];
}

void main();
