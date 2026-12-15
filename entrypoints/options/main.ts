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
    font: 400 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
  main { max-width: 34em; margin: 0 auto; padding: 48px 24px; }
  h1 { font: 600 1.4667em/1.2 var(--serifa); margin: 0 0 12px; }
  p { margin: 0 0 12px; }
  .muted { color: var(--apoio); font-size: .9em; }
  a { color: var(--tinta); }
  label { display: block; margin: 24px 0 6px; font-weight: 600; }
  input, select { width: 100%; padding: 8px 10px; font: inherit; color: var(--tinta); background: var(--fita-2);
    border: 1px solid var(--linha); border-radius: 8px; }
  input::placeholder { color: var(--apoio); }
  .row { display: flex; gap: 8px; margin-top: 12px; }
  button { font: inherit; color: var(--tinta); background: var(--fita-2); border: 1px solid var(--linha);
    border-radius: 8px; padding: 6px 16px; cursor: pointer; }
  button:hover { background: var(--fita-3); }
  button:disabled { opacity: .5; cursor: default; }
  :focus-visible { outline: 2px solid var(--tinta); outline-offset: 2px; }
  [role="status"] { min-height: 1.5em; margin-top: 12px; }
  h2 { font: 600 1.1333em/1.25 var(--serifa); margin: 48px 0 8px; }
  .total { font-size: 1.25em; font-variant-numeric: tabular-nums; margin: 0 0 4px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: .9em; }
  th { text-align: left; font-weight: 600; color: var(--apoio); }
  th, td { padding: 8px 8px 8px 0; border-bottom: 1px solid var(--fita-3); vertical-align: top; }
  td.num, th.num { text-align: right; padding-right: 0; font-variant-numeric: tabular-nums; white-space: nowrap; }
  td .muted { display: block; font-size: .9em; }
  .page { overflow-wrap: anywhere; }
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
  key.setAttribute('aria-describedby', 'key-help');
  const model = h('select', { id: 'model' },
    ...OPENROUTER_MODELS.map((m) => h('option', {
      value: m.id, textContent: `${m.label} · ${m.vendor}${m.free ? ` (${t('optionsFree')})` : ''}`,
    })));
  const save = h('button', { type: 'button', textContent: t('optionsSave') });
  const remove = h('button', { type: 'button', textContent: t('optionsRemove') });
  const status = h('p', { role: 'status' });

  document.body.append(h('main', {},
    h('h1', { textContent: t('optionsTitle') }),
    h('p', { textContent: t('optionsIntro') }),
    h('p', { className: 'muted', textContent: t('optionsPrivacy') }),
    h('label', { htmlFor: 'key', textContent: t('optionsKey') }),
    key,
    h('p', { className: 'muted', id: 'key-help' }, ...withKeysLink(t('optionsKeyHelp'))),
    h('div', { className: 'row' }, save, remove),
    h('label', { htmlFor: 'model', textContent: t('optionsModel') }),
    model,
    status,
    ...spendSection(),
  ));

  const settings = createOnlineSettings(browser.storage.local);
  const stored = await settings.read();
  model.value = stored.model;
  /** O campo fica vazio: a chave salva aparece só pelos últimos 4 caracteres. */
  const showStored = (saved: string) => {
    key.value = '';
    key.placeholder = saved ? t('optionsKeyStored', saved.slice(-4)) : 'sk-or-…';
    remove.disabled = !saved;
  };
  showStored(stored.key);

  async function saveKey() {
    const value = key.value.trim();
    if (!value) {
      status.textContent = t('optionsEmpty');
      key.focus();
      return;
    }
    await settings.saveKey(value, model.value);
    showStored(value);
    status.textContent = t('optionsSaved');
  }
  save.onclick = () => void saveKey();
  key.onkeydown = (e) => {
    if (e.key === 'Enter') void saveKey();
  };
  remove.onclick = async () => {
    await settings.removeKey();
    showStored('');
    status.textContent = t('optionsRemoved');
  };
  model.onchange = () => void settings.setModel(model.value);
}

const modelLabel = (id: string) => OPENROUTER_MODELS.find((m) => m.id === id)?.label ?? id;

/** O gasto total e o histórico, mais recente primeiro; acompanha as leituras abertas em outras abas. */
function spendSection(): HTMLElement[] {
  const lang = uiLang();
  const when = new Intl.DateTimeFormat(lang, { dateStyle: 'short', timeStyle: 'short' });
  const count = new Intl.NumberFormat(lang);
  const total = h('p', { className: 'total' });
  const empty = h('p', { className: 'muted', textContent: t('spendEmpty') });
  const rows = h('tbody');
  const th = (text: string, num = false) => h('th', { scope: 'col', textContent: text, className: num ? 'num' : '' });
  const table = h('table', {},
    h('thead', {}, h('tr', {}, th(t('spendDate')), th(t('spendPage')), th(t('spendModel')), th(t('spendCost'), true))),
    rows);
  const clear = h('button', { type: 'button', textContent: t('spendClear') });
  const done = h('p', { role: 'status' });

  function show(l: SpendLedger) {
    total.textContent = t('spendTotal', fmtUsd(totalUsd(l), lang));
    const entries = [...l.entries].sort((a, b) => b.at - a.at);
    empty.hidden = entries.length > 0;
    clear.disabled = !entries.length && !l.olderUsd;
    table.hidden = !entries.length;
    rows.replaceChildren(...entries.map((e) => h('tr', {},
      h('td', { textContent: when.format(e.at) }),
      h('td', { className: 'page' }, e.title, h('span', { className: 'muted', textContent: e.site })),
      h('td', {}, modelLabel(e.model), h('span', { className: 'muted', textContent: t('spendChars', count.format(e.chars)) })),
      // ≈: parte do valor ainda é a estimativa, à espera do que o OpenRouter cobrou.
      h('td', { className: 'num', textContent: e.usd === 0 ? t('optionsFree') : `${e.pending.length ? '≈ ' : ''}${fmtUsd(e.usd, lang)}` }),
    )));
  }

  const load = async () => show(asLedger((await browser.storage.local.get(SPEND_KEY))[SPEND_KEY]));
  void load();
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && SPEND_KEY in changes) show(asLedger(changes[SPEND_KEY]!.newValue));
  });
  clear.onclick = async () => {
    if (!confirm(t('spendClearConfirm'))) return;
    const ok = await browser.runtime.sendMessage({ type: 'spend-clear' } satisfies BackgroundMessage).catch(() => false);
    done.textContent = ok ? t('spendCleared') : '';
  };

  return [
    h('h2', { textContent: t('spendTitle') }),
    total,
    h('p', { className: 'muted', textContent: t('spendNote') }),
    empty,
    table,
    h('div', { className: 'row' }, clear),
    done,
  ];
}

void main();
