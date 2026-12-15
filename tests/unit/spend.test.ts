import { describe, expect, it } from 'vitest';
import {
  addCharge, asLedger, createSpendKeeper, EMPTY_LEDGER, estimateUsd, fmtUsd, generationCost, GENERATION_URL, GIVE_UP_MS,
  isCharge, MAX_ENTRIES, readingUsd, RETRY_MS, settleCharge, totalUsd, type OnlineCharge, type Reading, type SpendLedger,
} from '../../lib/online/spend';

const MAI = 'microsoft/mai-voice-2.1';
const GEMINI = 'google/gemini-3.8-flash-tts';
const FISH = 'fish-audio/s3-pro:free';
const page: Reading = { id: 'a|https://x.com/1', title: 'Capítulo 1', site: 'x.com' };
const charge = (usd: number, generationId?: string, model = MAI): OnlineCharge => ({ model, chars: 10, seconds: 1, usd, generationId });

describe('estimativa pelo preço de tabela', () => {
  // Valores cobrados de verdade pelo OpenRouter em 2026-12-15.
  it('MAI: US$ 22 por 1M de caracteres (14 caracteres, US$ 0,000308)', () => {
    expect(estimateUsd(MAI, 14, 1.2)).toBeCloseTo(0.000308, 9);
  });
  it('Gemini: entrada por caractere e saída pela duração do áudio (92 caracteres, 7,16 s: US$ 0,001622)', () => {
    expect(estimateUsd(GEMINI, 92, 7.16)).toBeCloseTo(0.001622, 5);
  });
  it('modelos grátis custam zero', () => {
    expect(estimateUsd(FISH, 1000, 60)).toBe(0);
    expect(estimateUsd('heygen/heygen-voice-1-turbo:free', 1000, 60)).toBe(0);
  });
});

describe('histórico', () => {
  it('as frases de uma leitura com um modelo somam numa linha; outro modelo abre outra', () => {
    let l = addCharge(EMPTY_LEDGER, page, charge(0.001, 'g1'), 100);
    l = addCharge(l, page, charge(0.002, 'g2'), 200);
    l = addCharge(l, page, charge(0, undefined, FISH), 300);
    expect(l.entries).toHaveLength(2);
    expect(l.entries[0]).toMatchObject({ at: 100, chars: 20, usd: 0.003, title: 'Capítulo 1', site: 'x.com' });
    expect(l.entries[0]!.pending.map((p) => p.id)).toEqual(['g1', 'g2']);
    expect(l.entries[1]).toMatchObject({ model: FISH, usd: 0, pending: [] }); // grátis: nada a confirmar
    expect(readingUsd(l, page.id)).toBeCloseTo(0.003);
    expect(readingUsd(l, 'outra')).toBe(0);
  });

  it('o valor exato troca a estimativa; sem ele, a estimativa fica e sai das pendentes', () => {
    let l = addCharge(EMPTY_LEDGER, page, charge(0.001, 'g1'), 0);
    l = addCharge(l, page, charge(0.001, 'g2'), 0);
    l = settleCharge(l, 'g1', 0.0015);
    expect(l.entries[0]!.usd).toBeCloseTo(0.0025);
    l = settleCharge(l, 'g2');
    expect(l.entries[0]!.usd).toBeCloseTo(0.0025);
    expect(l.entries[0]!.pending).toEqual([]);
    expect(settleCharge(l, 'g1', 9)).toBe(l); // já confirmada: nada muda
  });

  it('passado o limite, as linhas mais antigas viram só total', () => {
    let l: SpendLedger = EMPTY_LEDGER;
    for (let i = 0; i <= MAX_ENTRIES; i++) l = addCharge(l, { ...page, id: `r${i}` }, charge(0.01), i);
    expect(l.entries).toHaveLength(MAX_ENTRIES);
    expect(l.entries[0]!.reading).toBe('r1');
    expect(l.olderUsd).toBeCloseTo(0.01);
    expect(l.olderChars).toBe(10);
    expect(totalUsd(l)).toBeCloseTo(0.01 * (MAX_ENTRIES + 1));
  });

  it('o guardado com outra forma vira vazio', () => {
    expect(asLedger(undefined)).toEqual(EMPTY_LEDGER);
    expect(asLedger({ entries: 'x' })).toEqual(EMPTY_LEDGER);
  });

  it('o custo do /generation vem de total_cost (ou usage)', () => {
    expect(generationCost({ data: { total_cost: 0.001622, usage: 0.001622 } })).toBe(0.001622);
    expect(generationCost({ data: { usage: 0.000308 } })).toBe(0.000308);
    expect(generationCost({ error: { code: 404 } })).toBeUndefined();
  });

  it('só frases com números válidos entram', () => {
    expect(isCharge(charge(0.1, 'g'))).toBe(true);
    expect(isCharge({ ...charge(0.1), usd: -1 })).toBe(false);
    expect(isCharge({ ...charge(0.1), chars: Number.NaN })).toBe(false);
    expect(isCharge({ model: MAI })).toBe(false);
  });

  it('dólares: até 4 casas abaixo de 1, 2 acima', () => {
    expect(fmtUsd(0.000308, 'en-US')).toBe('$0.0003');
    expect(fmtUsd(12.3456, 'en-US')).toBe('$12.35');
    expect(fmtUsd(0, 'en-US')).toBe('$0.00');
    expect(fmtUsd(0.0123, 'pt-BR')).toMatch(/^US\$\s0,0123$/);
  });
});

describe('guardião do histórico (background)', () => {
  function setup(opts: { exact?: (id: string, attempt: number) => number | undefined; key?: string; now?: number } = {}) {
    let stored: unknown;
    const timers: { run: () => void; ms: number }[] = [];
    const asked: string[] = [];
    const keeper = createSpendKeeper({
      load: async () => stored,
      save: async (l) => void (stored = structuredClone(l)),
      key: async () => opts.key ?? 'sk-or-abc',
      fetch: async (url, init) => {
        const id = decodeURIComponent(url.slice(GENERATION_URL.length));
        asked.push(`${id} ${(init.headers as Record<string, string>).Authorization}`);
        const usd = opts.exact?.(id, asked.filter((a) => a.startsWith(id)).length);
        return usd === undefined ? new Response('{}', { status: 404 }) : Response.json({ data: { total_cost: usd } });
      },
      later: (run, ms) => void timers.push({ run, ms }),
      now: () => opts.now ?? 1000,
    });
    const tick = async () => {
      const due = timers.splice(0);
      for (const t of due) t.run();
      await new Promise((r) => setTimeout(r, 0));
    };
    return { keeper, timers, asked, tick, ledger: () => asLedger(stored), set: (l: SpendLedger) => void (stored = l) };
  }

  it('grava a frase, devolve o gasto da leitura e confirma o valor exato depois', async () => {
    const t = setup({ exact: () => 0.0012 });
    expect(await t.keeper.record(page, charge(0.001, 'g1'))).toBeCloseTo(0.001);
    expect(t.timers.map((x) => x.ms)).toEqual([RETRY_MS[0]]);
    await t.tick();
    expect(t.asked).toEqual(['g1 Bearer sk-or-abc']);
    expect(t.ledger().entries[0]).toMatchObject({ usd: 0.0012, pending: [] });
  });

  it('o OpenRouter ainda não conhece a geração: tenta de novo e, no fim, fica a estimativa', async () => {
    const t = setup({ exact: (_id, attempt) => (attempt === 2 ? 0.002 : undefined) });
    await t.keeper.record(page, charge(0.001, 'g1'));
    await t.tick();
    expect(t.timers.map((x) => x.ms)).toEqual([RETRY_MS[1]]);
    await t.tick();
    expect(t.ledger().entries[0]).toMatchObject({ usd: 0.002, pending: [] });

    const never = setup();
    await never.keeper.record(page, charge(0.001, 'g9'));
    for (let i = 0; i < RETRY_MS.length; i++) await never.tick();
    expect(never.timers).toEqual([]);
    expect(never.ledger().entries[0]).toMatchObject({ usd: 0.001, pending: [] });
  });

  it('frase grátis ou sem id não pergunta nada', async () => {
    const t = setup();
    await t.keeper.record(page, charge(0, 'g1', FISH));
    await t.keeper.record(page, charge(0.001));
    expect(t.timers).toEqual([]);
  });

  it('frases de abas diferentes ao mesmo tempo: nenhuma escrita apaga a outra', async () => {
    const t = setup();
    await Promise.all([1, 2, 3, 4].map((i) => t.keeper.record({ ...page, id: `r${i}` }, charge(0.001))));
    expect(t.ledger().entries).toHaveLength(4);
  });

  it('ao acordar, confirma as pendentes recentes e desiste das velhas', async () => {
    const t = setup({ exact: () => 0.005, now: GIVE_UP_MS + 10 });
    let l = addCharge(EMPTY_LEDGER, page, charge(0.001, 'velha'), 0);
    l = addCharge(l, { ...page, id: 'b' }, charge(0.001, 'nova'), GIVE_UP_MS);
    t.set(l);
    await t.keeper.resume();
    expect(t.ledger().entries.map((e) => e.pending.map((p) => p.id))).toEqual([[], ['nova']]);
    await t.tick();
    expect(t.ledger().entries.map((e) => e.usd)).toEqual([0.001, 0.005]);
  });

  it('apagar zera o histórico e o total', async () => {
    const t = setup();
    await t.keeper.record(page, charge(0.001));
    await t.keeper.clear();
    expect(totalUsd(t.ledger())).toBe(0);
    expect(t.ledger().entries).toEqual([]);
  });
});
