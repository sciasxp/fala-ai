// Página de opções: a chave do OpenRouter e o modelo das vozes online. A chave fica aqui, numa página da extensão, e não
// nos Ajustes do player: lá ela estaria no DOM do site lido, ao alcance dos scripts dele. Depois de salva, só o Motor a
// recebe (pelo background); o Leitor sabe apenas que ela existe e qual é o modelo.
import { browser } from 'wxt/browser';
import { t, uiLang } from '@/lib/i18n';
import { DEFAULT_ONLINE_MODEL, onlineModel, OPENROUTER_MODELS } from '@/lib/online/catalog';
import { COLOR_TOKENS } from '@/lib/tokens';

const KEYS_URL = 'https://openrouter.ai/keys';

// As cores do player (DESIGN.md): tinta, papel e grafite; o âmbar fica só no play e na palavra lida.
const CSS = `
  :root { ${COLOR_TOKENS} color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--ink); color: var(--paper);
    font: 400 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
  main { max-width: 34em; margin: 0 auto; padding: 48px 24px; }
  h1 { font-size: 1.35em; font-weight: 600; margin: 0 0 12px; }
  p { margin: 0 0 12px; }
  .muted { color: var(--muted); font-size: .9em; }
  a { color: var(--paper); }
  label { display: block; margin: 24px 0 6px; font-weight: 600; }
  input, select { width: 100%; padding: 8px 10px; font: inherit; color: var(--paper); background: var(--ink-2);
    border: 1px solid var(--borda); border-radius: 8px; }
  input::placeholder { color: var(--muted); }
  .row { display: flex; gap: 8px; margin-top: 12px; }
  button { font: inherit; color: var(--paper); background: var(--ink-2); border: 1px solid var(--borda);
    border-radius: 999px; padding: 6px 16px; cursor: pointer; }
  button:hover { background: var(--ink-3); }
  button:disabled { opacity: .5; cursor: default; }
  :focus-visible { outline: 2px solid var(--paper); outline-offset: 2px; }
  [role="status"] { min-height: 1.5em; margin-top: 12px; }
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
  ));

  const stored = await browser.storage.local.get({ openrouterKey: '', openrouterModel: DEFAULT_ONLINE_MODEL });
  model.value = onlineModel(stored.openrouterModel).id;
  /** O campo fica vazio: a chave salva aparece só pelos últimos 4 caracteres. */
  const showStored = (saved: string) => {
    key.value = '';
    key.placeholder = saved ? t('optionsKeyStored', saved.slice(-4)) : 'sk-or-…';
    remove.disabled = !saved;
  };
  showStored(String(stored.openrouterKey));

  async function saveKey() {
    const value = key.value.trim();
    if (!value) {
      status.textContent = t('optionsEmpty');
      key.focus();
      return;
    }
    await browser.storage.local.set({ openrouterKey: value, openrouterModel: model.value });
    showStored(value);
    status.textContent = t('optionsSaved');
  }
  save.onclick = () => void saveKey();
  key.onkeydown = (e) => {
    if (e.key === 'Enter') void saveKey();
  };
  remove.onclick = async () => {
    await browser.storage.local.remove('openrouterKey');
    showStored('');
    status.textContent = t('optionsRemoved');
  };
  model.onchange = () => void browser.storage.local.set({ openrouterModel: model.value });
}

void main();
