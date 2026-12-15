import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Fase 15 (docs/fase-15-arquitetura.md): o núcleo em lib/ não conhece a página nem o WXT. Narração, Cartão, Biblioteca
// de vozes, motor natural, relay e as funções de texto rodam em Node com dependências falsas; só o shell toca o DOM, o
// `browser` e o `chrome`. O teste lê os arquivos (não os importa) e falha listando arquivo:linha de cada violação.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** O shell do Leitor e das ligações: estes podem usar a página e o WXT. Um arquivo que sumir faz o teste falhar. */
const SHELL = [
  'lib/reader.ts',
  'lib/player.ts',
  'lib/extract.ts',
  'lib/engine-link.ts',
  'lib/speech-engine.ts',
  'lib/browser-bus.ts',
  'lib/i18n.ts',
];

/** Os arquivos .ts de `dir` (relativo à raiz), recursivamente, com o caminho relativo à raiz. */
function tsFiles(dir: string): string[] {
  return readdirSync(ROOT + dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? tsFiles(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : [],
  );
}

const PRECEDES_REGEX = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '~', '^']);

/**
 * O código sem comentários, em duas versões do mesmo tamanho (as quebras de linha ficam no lugar): `code` ainda com
 * as strings, para achar os imports; `bare` com o conteúdo das strings, templates e regex trocado por espaços, para
 * achar os globais. As expressões `${...}` de um template continuam como código.
 */
function scan(src: string): { code: string; bare: string } {
  let code = '';
  let bare = '';
  const keep = (c: string) => ((code += c), (bare += c));
  const blank = (c: string) => ((code += c), (bare += c === '\n' ? '\n' : ' '));
  const drop = (c: string) => ((code += c === '\n' ? '\n' : ' '), (bare += c === '\n' ? '\n' : ' '));
  const braces: number[] = []; // profundidade de chaves dentro de cada `${` aberto
  let i = 0;
  let last = ''; // o último caractere de código que não é espaço

  /** O texto de um template, a partir do `` ` `` que o abre ou do `}` que fecha uma expressão `${...}`. */
  const template = (open: '`' | '}') => {
    keep(open);
    i++;
    while (i < src.length) {
      const c = src[i]!;
      if (c === '\\') { blank(c); blank(src[i + 1] ?? ''); i += 2; continue; }
      if (c === '`') { keep(c); i++; return; }
      if (c === '$' && src[i + 1] === '{') { keep('${'); i += 2; braces.push(0); return 'expr'; }
      blank(c);
      i++;
    }
  };

  while (i < src.length) {
    const c = src[i]!;
    const n = src[i + 1];
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') drop(src[i++]!); continue; }
    if (c === '/' && n === '*') {
      drop(c); drop(n); i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) drop(src[i++]!);
      drop('*'); drop('/'); i += 2;
      continue;
    }
    if (c === "'" || c === '"') {
      keep(c); i++;
      while (i < src.length && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') { blank(src[i]!); i++; }
        blank(src[i] ?? ''); i++;
      }
      keep(src[i] ?? ''); i++;
      last = c;
      continue;
    }
    if (c === '`') { template('`'); last = '`'; continue; }
    if (braces.length && c === '{') braces[braces.length - 1]!++;
    if (braces.length && c === '}') {
      if (braces[braces.length - 1] === 0) { braces.pop(); template('}'); last = '`'; continue; }
      braces[braces.length - 1]!--;
    }
    if (c === '/' && (PRECEDES_REGEX.has(last) || /\b(return|typeof|case|in|of)$/.test(code.trimEnd()))) {
      keep(c); i++;
      let cls = false;
      while (i < src.length && src[i] !== '\n' && (cls || src[i] !== '/')) {
        if (src[i] === '\\') { blank(src[i]!); i++; } else if (src[i] === '[') cls = true; else if (src[i] === ']') cls = false;
        blank(src[i] ?? ''); i++;
      }
      keep(src[i] ?? ''); i++;
      last = 'r';
      continue;
    }
    keep(c);
    if (!/\s/.test(c)) last = c;
    i++;
  }
  return { code, bare };
}

const WXT_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*['"](wxt(?:\/[^'"]*)?)['"]/g;
const PAGE_GLOBAL = /(?<![\w$.])(?:(?:document|window|chrome|browser|navigator|location|CSS)\s*\??\.|(?:getComputedStyle|matchMedia)\s*\(|(?:innerHeight|innerWidth)\b)/g;

/** Os imports de wxt: o especificador vem de `code`; o `from` ou `import` precisa estar fora de uma string. */
function wxtImports(src: string): RegExpExecArray[] {
  const { code, bare } = scan(src);
  return [...code.matchAll(WXT_IMPORT)].filter((m) => bare[m.index] !== ' ');
}
const pageGlobals = (src: string): RegExpExecArray[] => [...scan(src).bare.matchAll(PAGE_GLOBAL)];

/** Cada achado como `arquivo:linha  trecho`, com o trecho da linha original. */
function hits(file: string, src: string, found: RegExpExecArray[]): string[] {
  const lines = src.split('\n');
  return found.map((m) => {
    const line = src.slice(0, m.index).split('\n').length;
    return `${file}:${line}  ${lines[line - 1]!.trim()}`;
  });
}

const CORE = tsFiles('lib').filter((f) => !SHELL.includes(f));
const sources = CORE.map((f) => ({ file: f, src: readFileSync(ROOT + f, 'utf8') }));

describe('arquitetura: o núcleo em lib/ não conhece a página nem o WXT', () => {
  it('a lista de shell aponta para arquivos que existem', () => {
    expect(SHELL.filter((f) => !existsSync(ROOT + f))).toEqual([]);
  });

  it('o varrimento acha o núcleo (uma pasta renomeada falha aqui, não passa com zero arquivos)', () => {
    expect(CORE).toEqual(expect.arrayContaining(['lib/narration.ts', 'lib/card.ts', 'lib/voice-library.ts', 'lib/follow.ts', 'lib/neural/catalog.ts']));
  });

  it('nenhum módulo do núcleo importa wxt ou wxt/* (nem import type)', () => {
    expect(sources.flatMap(({ file, src }) => hits(file, src, wxtImports(src)))).toEqual([]);
  });

  it('nenhum módulo do núcleo usa document, window, chrome, browser, navigator, location ou CSS', () => {
    expect(sources.flatMap(({ file, src }) => hits(file, src, pageGlobals(src)))).toEqual([]);
  });
});

describe('arquitetura: o varrimento não confunde código com texto', () => {
  const found = (src: string) => pageGlobals(src).map((m) => m[0].trim());
  const imports = (src: string) => wxtImports(src).map((m) => m[1]);

  it('acha o uso real', () => {
    expect(found('const t = document.title;')).toEqual(['document.']);
    expect(found('if (window?.x) getComputedStyle(el);')).toEqual(['window?.', 'getComputedStyle(']);
    expect(found('const s = `ola ${document.title} fim`;')).toEqual(['document.']);
    expect(imports("import type { Browser } from 'wxt/browser';")).toEqual(['wxt/browser']);
    expect(imports("const b = await import('wxt/browser');")).toEqual(['wxt/browser']);
  });

  it('ignora comentários, strings, regex, chaves de objeto, variáveis e membros', () => {
    expect(found("// document.title\n/* window.open() */ const a = 'document.title';")).toEqual([]);
    expect(found('const k = { browser: "bráuzer", chrome: "crôumi" };')).toEqual([]);
    expect(found('const window = [1]; window[0] += 1; x.document.y; globalThis.chrome;')).toEqual([]);
    expect(found("const re = /document\\.title/; const t = `window.x ${1 + 1} document.y`;")).toEqual([]);
    expect(imports("const s = \"from 'wxt/browser'\";")).toEqual([]);
  });
});

// Fase 16 (docs/fase-16-arquitetura.md): as configurações online (a chave e o modelo do OpenRouter) têm um dono só,
// lib/online/settings.ts. Os nomes guardados no storage não aparecem em outro arquivo de lib/ nem de entrypoints/.
const SETTINGS_OWNER = 'lib/online/settings.ts';
const SETTINGS_NAME = /\bopenrouter(?:Key|Model)\b/g;

describe('arquitetura: a chave e o modelo do OpenRouter só em lib/online/settings.ts', () => {
  it('o dono existe e guarda os dois nomes', () => {
    expect(readFileSync(ROOT + SETTINGS_OWNER, 'utf8').match(SETTINGS_NAME)).toEqual(['openrouterKey', 'openrouterModel']);
  });

  it('nenhum outro arquivo de lib/ ou entrypoints/ escreve os nomes guardados', () => {
    const files = [...tsFiles('lib'), ...tsFiles('entrypoints')].filter((f) => f !== SETTINGS_OWNER);
    expect(files.flatMap((file) => {
      const src = readFileSync(ROOT + file, 'utf8');
      return hits(file, src, [...src.matchAll(SETTINGS_NAME)]);
    })).toEqual([]);
  });
});

// Fase 17 (docs/fase-17-arquitetura.md): a decisão de seguir a frase lida e de quanto rolar tem um dono só,
// lib/follow.ts, sobre a geometria de lib/viewport.ts. Nenhum outro arquivo de lib/ nem de entrypoints/ chama a
// geometria nem guarda a janela de rolagem da pessoa.
// Ratchet: os arquivos de antes da migração ficam na lista até migrarem; a lista só encolhe.
const FOLLOW_OWNERS = ['lib/follow.ts', 'lib/viewport.ts'];
const FOLLOW_NAME = /\b(?:needsScroll|clearSentence|USER_SCROLL_MS)\b/g;
const FOLLOW_BASELINE = ['lib/reader.ts'];

describe('arquitetura: seguir a frase lida só em lib/follow.ts', () => {
  const files = [...tsFiles('lib'), ...tsFiles('entrypoints')].filter((f) => !FOLLOW_OWNERS.includes(f));
  const offenders = files.flatMap((file) => {
    const src = readFileSync(ROOT + file, 'utf8');
    return hits(file, src, [...src.matchAll(FOLLOW_NAME)]);
  });
  const offending = [...new Set(offenders.map((h) => h.slice(0, h.indexOf(':'))))].sort();

  it('o dono existe e usa a geometria e a janela de rolagem', () => {
    const names = readFileSync(ROOT + 'lib/follow.ts', 'utf8').match(FOLLOW_NAME) ?? [];
    expect([...new Set(names)].sort()).toEqual(['USER_SCROLL_MS', 'clearSentence', 'needsScroll']);
  });

  it('nenhum arquivo novo chama a geometria nem guarda a janela de rolagem', () => {
    expect(offenders.filter((h) => !FOLLOW_BASELINE.includes(h.slice(0, h.indexOf(':'))))).toEqual([]);
  });

  it('a lista de exceções só tem arquivos que ainda violam (tire o que migrou)', () => {
    expect(FOLLOW_BASELINE.filter((f) => !offending.includes(f))).toEqual([]);
  });
});
