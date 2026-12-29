import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'wxt';
import { HIGHLIGHT_CSS } from './lib/highlight-style';

/**
 * O espeak-phonemizer, se não acha os dados no caminho dado como texto, busca tudo (inclusive o .wasm) no jsDelivr.
 * O motor passa os arquivos um a um e nunca cai ali, mas o trecho sai do bundle: código remoto barra a extensão na
 * loja. Sai também o caminho do Node, cujo `new URL('../dist', import.meta.url)` faz o Vite copiar o espeak.mjs
 * original (com o jsDelivr) como asset. Se o pacote mudar e um trecho não for achado, o build falha.
 */
function noEspeakCdn(): Plugin {
  const cuts: [string, string][] = [
    ['base = `https://cdn.jsdelivr.net/npm/espeak-phonemizer@${PACKAGE_VERSION}/dist`;', "throw new Error('espeak: dados não encontrados');"],
    ["return fileURLToPath(new URL('../dist', import.meta.url));", "throw new Error('espeak: só no Node');"],
  ];
  return {
    name: 'fala-ai:no-espeak-cdn',
    transform(code, id) {
      if (!id.endsWith('espeak-phonemizer/dist/espeak.mjs')) return;
      for (const [from, to] of cuts) {
        if (!code.includes(from)) this.error(`espeak-phonemizer mudou; revise noEspeakCdn: ${from}`);
        code = code.replace(from, to);
      }
      return code;
    },
  };
}

export default defineConfig({
  manifest: ({ mode, browser }) => ({
    // O build de teste do gepard (voz de desenvolvimento) fica acima de qualquer 0.2.x.y instalado: o Zigzag guarda uma
    // cópia por versão e, com a da loja maior, as páginas novas carregavam o leitor dela (sem a voz "dev").
    ...(mode === 'gepard' ? { version: `${(JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version}.100` } : {}),
    name: '__MSG_extName__',
    description: '__MSG_extDescription__',
    default_locale: 'pt_BR',
    // activeTab: o acesso à página vem do clique no ícone ou do atalho, sem pedir "ler todos os sites".
    // O Safari não tem chrome.tts nem chrome.offscreen: lá as vozes do Mac vêm do app (nativeMessaging) e a natural roda
    // no iframe.
    permissions: ['activeTab', 'scripting', 'storage', 'contextMenus', ...(browser === 'safari' ? ['nativeMessaging'] : ['tts', 'offscreen'])],
    action: {
      default_title: '__MSG_actionTitle__',
      default_icon: { 16: 'icon/16.png', 32: 'icon/32.png', 48: 'icon/48.png', 128: 'icon/128.png' },
    },
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+Shift+R' } },
      'focus-player': { suggested_key: { default: 'Alt+Shift+P' }, description: '__MSG_commandFocus__' },
    },
    // O motor neural é uma página da extensão num iframe dentro da página lida. Como no spike que funcionou no
    // Zigzag, tudo o que ela carrega fica acessível, não só o HTML.
    web_accessible_resources: [{ resources: ['engine.html', 'chunks/*', 'assets/*'], matches: ['<all_urls>'] }],
    // 'wasm-unsafe-eval': o ORT e o espeak compilam WebAssembly.
    content_security_policy: { extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'" },
    // COOP/COEP: o offscreen fica cross-origin isolated e o WASM do ORT ganha threads (fase 9: a primeira frase sai ~3×
    // mais rápido). O download do Hugging Face já é CORS, que o require-corp aceita. O iframe numa página comum não
    // fica isolado (o topo não é) e segue com 1 thread. O Safari não tem offscreen nem essas chaves.
    ...(browser !== 'safari' && {
      cross_origin_embedder_policy: { value: 'require-corp' },
      cross_origin_opener_policy: { value: 'same-origin' },
    }),
  }),
  // O worker do ORT precisa ser módulo: o ORT acha o .wasm por import.meta.url. O Vite empacota esse .wasm e os do
  // espeak como assets da extensão: nada vem de CDN, que a Chrome Web Store proíbe para código.
  vite: () => ({ worker: { format: 'es' }, plugins: [noEspeakCdn()] }),
  // O highlight.css sai dos tokens (lib/highlight-style.ts): as cores do destaque e do player têm uma fonte só. Fica um
  // arquivo, e não um insertCSS com texto, porque o background e o projeto do Safari o referenciam pelo nome.
  hooks: {
    'build:publicAssets': (_wxt, files) => {
      files.push({ relativeDest: 'highlight.css', contents: HIGHLIGHT_CSS });
    },
    // No Safari 27.3 o service worker dorme e não acorda mais: nem o ícone, nem os atalhos respondem. Como página de
    // eventos, o mesmo background acorda.
    'build:manifestGenerated': (wxt, manifest) => {
      if (wxt.config.browser === 'safari') manifest.background = { scripts: ['background.js'], persistent: false } as typeof manifest.background;
    },
  },
});
