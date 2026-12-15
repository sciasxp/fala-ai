// Gastos com vozes online: o custo de cada frase, somado por leitura (uma página lida com um modelo), e o histórico.
//
// O custo entra na hora pelo preço de tabela do modelo (catalog.ts) e, segundos depois, é trocado pelo valor exato que o
// OpenRouter cobrou (GET /api/v1/generation?id=…, com o X-Generation-Id da resposta da fala). O OpenRouter só conhece a
// geração de 5 a 15 s depois dela; quem não confirma depois das tentativas fica com a estimativa, que no MAI é exata
// (preço por caractere) e no Gemini erra pouco (o preço vem da duração do áudio, 25 tokens por segundo).
//
// O background é o único que grava (`createSpendKeeper`): as frases chegam de várias abas e uma escrita não pode apagar
// a outra. O histórico fica só neste navegador (`storage.local`).

import { onlineModel } from './catalog';

export const GENERATION_URL = 'https://openrouter.ai/api/v1/generation?id=';
export const SPEND_KEY = 'onlineSpend';

/** O que uma frase lida por voz online custou, como o Motor estimou. */
export interface OnlineCharge {
  model: string;
  chars: number;
  /** Duração do áudio a 1×. */
  seconds: number;
  usd: number;
  /** O X-Generation-Id da resposta, para confirmar o valor exato. */
  generationId?: string;
}

/** Uma leitura: a página aberta numa aba, do carregamento até sair dela. */
export interface Reading {
  id: string;
  title: string;
  site: string;
}

/** Custo estimado de uma frase que ainda espera o valor exato. */
interface Pending {
  id: string;
  usd: number;
  at: number;
}

/** Uma linha do histórico: o gasto de uma leitura com um modelo. */
export interface SpendEntry {
  reading: string;
  /** Quando a primeira frase foi lida (ms desde 1970). */
  at: number;
  title: string;
  site: string;
  model: string;
  chars: number;
  usd: number;
  pending: Pending[];
}

export interface SpendLedger {
  entries: SpendEntry[];
  /** O que saiu do histórico por ele ter passado do limite: continua no total. */
  olderUsd: number;
  olderChars: number;
}

export const EMPTY_LEDGER: SpendLedger = { entries: [], olderUsd: 0, olderChars: 0 };
/** Linhas guardadas; as mais antigas viram só total. */
export const MAX_ENTRIES = 500;
/** Esperas até perguntar o valor exato: o OpenRouter leva de 5 a 15 s para conhecer a geração. */
export const RETRY_MS = [10_000, 30_000, 90_000];
/** Estimativa ainda pendente depois disto (o background dormiu) fica como está. */
export const GIVE_UP_MS = 60 * 60_000;

/** Preço de tabela de uma frase: caracteres de entrada mais segundos de áudio gerado. Modelo grátis: 0. */
export function estimateUsd(model: string, chars: number, seconds: number): number {
  const price = onlineModel(model).price;
  return price ? chars * (price.perChar ?? 0) + seconds * (price.perSecond ?? 0) : 0;
}

/** O histórico guardado; o que não tiver a forma esperada (versão antiga, dado corrompido) vira vazio. */
export function asLedger(value: unknown): SpendLedger {
  const v = value as Partial<SpendLedger> | undefined;
  if (!v || !Array.isArray(v.entries)) return { ...EMPTY_LEDGER, entries: [] };
  return { entries: v.entries, olderUsd: Number(v.olderUsd) || 0, olderChars: Number(v.olderChars) || 0 };
}

/** Soma a frase à linha da leitura com o modelo, ou abre uma linha nova. */
export function addCharge(ledger: SpendLedger, reading: Reading, charge: OnlineCharge, now: number): SpendLedger {
  const pending = charge.generationId && charge.usd > 0 ? [{ id: charge.generationId, usd: charge.usd, at: now }] : [];
  const i = ledger.entries.findIndex((e) => e.reading === reading.id && e.model === charge.model);
  const entries = [...ledger.entries];
  if (i >= 0) {
    const e = entries[i]!;
    entries[i] = { ...e, title: reading.title || e.title, chars: e.chars + charge.chars, usd: e.usd + charge.usd,
      pending: [...e.pending, ...pending] };
  } else {
    entries.push({ reading: reading.id, at: now, title: reading.title, site: reading.site, model: charge.model,
      chars: charge.chars, usd: charge.usd, pending });
  }
  let { olderUsd, olderChars } = ledger;
  while (entries.length > MAX_ENTRIES) {
    const old = entries.shift()!;
    olderUsd += old.usd;
    olderChars += old.chars;
  }
  return { entries, olderUsd, olderChars };
}

/** Troca a estimativa da geração pelo valor exato, ou só a tira das pendentes (`exact` ausente: fica a estimativa). */
export function settleCharge(ledger: SpendLedger, generationId: string, exact?: number): SpendLedger {
  const i = ledger.entries.findIndex((e) => e.pending.some((p) => p.id === generationId));
  if (i < 0) return ledger;
  const entries = [...ledger.entries];
  const e = entries[i]!;
  const p = e.pending.find((x) => x.id === generationId)!;
  entries[i] = { ...e, usd: e.usd + (exact === undefined ? 0 : exact - p.usd), pending: e.pending.filter((x) => x !== p) };
  return { ...ledger, entries };
}

export const totalUsd = (l: SpendLedger) => l.entries.reduce((n, e) => n + e.usd, l.olderUsd);
export const readingUsd = (l: SpendLedger, reading: string) =>
  l.entries.reduce((n, e) => (e.reading === reading ? n + e.usd : n), 0);

/** O custo de uma geração na resposta do /generation; `undefined` se ela não o trouxer. */
export function generationCost(body: unknown): number | undefined {
  const d = (body as { data?: { total_cost?: unknown; usage?: unknown } } | undefined)?.data;
  const v = Number(d?.total_cost ?? d?.usage);
  return d && Number.isFinite(v) && v >= 0 ? v : undefined;
}

/** "US$ 0,0123" (pt-BR), "$0.0123" (en): centavos de dólar pedem até 4 casas. */
export function fmtUsd(usd: number, lang: string): string {
  return new Intl.NumberFormat(lang, {
    style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: usd > 0 && usd < 1 ? 4 : 2,
  }).format(usd);
}

/** Uma frase vinda do Leitor: só números que fazem sentido entram no histórico. */
export function isCharge(c: unknown): c is OnlineCharge {
  const x = c as OnlineCharge | undefined;
  return !!x && typeof x.model === 'string' && [x.chars, x.seconds, x.usd].every((n) => Number.isFinite(n) && n >= 0)
    && (x.generationId === undefined || typeof x.generationId === 'string');
}

export interface SpendPorts {
  load(): Promise<unknown>;
  save(ledger: SpendLedger): Promise<void>;
  /** A chave do OpenRouter, para perguntar o valor exato. */
  key(): Promise<string>;
  fetch(url: string, init: RequestInit): Promise<Response>;
  later(run: () => void, ms: number): void;
  now(): number;
}

/** O guardião do histórico, no background: grava uma mudança por vez e confirma os valores exatos. */
export function createSpendKeeper(ports: SpendPorts) {
  let queue: Promise<unknown> = Promise.resolve();
  /** Lê, muda e grava, uma mudança depois da outra. */
  function change<T>(fn: (l: SpendLedger) => [SpendLedger, T]): Promise<T> {
    const run = queue.then(async () => {
      const [next, out] = fn(asLedger(await ports.load()));
      await ports.save(next);
      return out;
    });
    queue = run.catch(() => {});
    return run;
  }

  async function exactUsd(id: string): Promise<number | undefined> {
    const key = await ports.key();
    if (!key) return undefined;
    const res = await ports.fetch(GENERATION_URL + encodeURIComponent(id), { headers: { Authorization: `Bearer ${key.trim()}` } });
    return res.ok ? generationCost(await res.json()) : undefined;
  }

  function confirm(id: string, attempt = 0) {
    ports.later(async () => {
      const exact = await exactUsd(id).catch(() => undefined);
      if (exact === undefined && attempt + 1 < RETRY_MS.length) return confirm(id, attempt + 1);
      await change((l) => [settleCharge(l, id, exact), undefined]).catch(() => {});
    }, RETRY_MS[attempt]!);
  }

  return {
    /** Soma a frase ao histórico e devolve o gasto da leitura até aqui. */
    async record(reading: Reading, charge: OnlineCharge): Promise<number> {
      const now = ports.now();
      const total = await change((l) => {
        const next = addCharge(l, reading, charge, now);
        return [next, readingUsd(next, reading.id)];
      });
      if (charge.generationId && charge.usd > 0) confirm(charge.generationId);
      return total;
    },
    /** O background acordou: confirma o que ficou pendente e desiste do que é velho demais. */
    async resume() {
      const now = ports.now();
      const stale: string[] = [];
      for (const e of asLedger(await ports.load()).entries) {
        for (const p of e.pending) {
          if (now - p.at > GIVE_UP_MS) stale.push(p.id);
          else confirm(p.id);
        }
      }
      if (stale.length) await change((l) => [stale.reduce((x, id) => settleCharge(x, id), l), undefined]);
    },
    clear: () => change(() => [{ ...EMPTY_LEDGER, entries: [] }, undefined]),
  };
}
