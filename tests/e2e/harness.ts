import { chromium, type BrowserContext, type Worker } from '@playwright/test';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';

// Requer `wxt build --mode e2e`, que expõe o estado do leitor no DOM e o gancho falaRun no background.
const BUILD = path.resolve('.output/chrome-mv3-e2e');
const PAGES = path.resolve('tests/e2e/pages');

export interface Harness {
  ctx: BrowserContext;
  sw: Worker;
  base: string;
  /** Entrega uma mensagem ao leitor da aba, como fazem o ícone e o menu de contexto. */
  runInTab(url: string, msg: object): Promise<void>;
  close(): Promise<void>;
}

/**
 * Abre o Chromium com a extensão e serve as páginas de teste. `lang` vale no Linux e no Windows; no macOS o
 * Chromium segue o idioma do sistema e ignora --lang, por isso a interface em es/en não é coberta aqui.
 */
export async function launch(lang = 'pt-BR'): Promise<Harness> {
  // Automação não concede activeTab; a cópia de teste ganha host_permissions.
  const ext = await mkdtemp(path.join(tmpdir(), 'fala-ai-e2e-'));
  await cp(BUILD, ext, { recursive: true });
  const manifestPath = path.join(ext, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.host_permissions = ['<all_urls>'];
  await writeFile(manifestPath, JSON.stringify(manifest));

  const server = http.createServer(async (req, res) => {
    try {
      const body = await readFile(path.join(PAGES, path.basename(req.url ?? '')));
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(body);
    } catch {
      res.statusCode = 404;
      res.end();
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: !process.env.HEADED,
    locale: lang,
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      `--lang=${lang}`,
    ],
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(() => chrome.storage.local.set({ volume: 0 })); // sem som durante os testes

  return {
    ctx,
    sw,
    base,
    async runInTab(url, msg) {
      await sw.evaluate(
        async ([u, m]) => {
          const tab = (await chrome.tabs.query({})).find((t) => t.url === u);
          await (globalThis as unknown as { falaRun(id: number, msg: unknown): Promise<void> }).falaRun(tab!.id!, m);
        },
        [url, msg] as const,
      );
    },
    async close() {
      await ctx.close();
      server.close();
    },
  };
}

