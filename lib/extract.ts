// Extração do texto legível percorrendo o DOM vivo: cada offset do texto aponta para um nó real,
// o que permite destacar a palavra lida sem alterar a página.

import { isBracketed, lastAtOrBefore, segmentSentences, type Span } from './text';

export interface TextNodeRef {
  node: Text;
  start: number; // offset do início do nó em ReadableDoc.text
}

export interface ReadableDoc {
  text: string;
  nodes: TextNodeRef[];
  sentences: Span[];
}

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'NAV', 'ASIDE', 'FOOTER', 'FORM', 'BUTTON', 'SELECT',
  'TEXTAREA', 'SVG', 'CANVAS', 'IFRAME', 'VIDEO', 'AUDIO',
  // Tabelas e figuras quebram o fluxo da leitura (ex.: infobox da Wikipédia).
  'TABLE', 'FIGURE',
]);
const SKIP_ROLES = new Set(['note', 'navigation', 'complementary', 'banner', 'contentinfo', 'search']);

function shouldSkip(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (SKIP_TAGS.has(tag)) return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  const role = el.getAttribute('role');
  if (role && SKIP_ROLES.has(role)) return true;
  // Notas de rodapé e links de edição: [1], [editar | editar código-fonte].
  if ((tag === 'SUP' || tag === 'SPAN') && isBracketed(el.textContent ?? '')) return true;
  return false;
}

// Abaixo disso, um <article> é card de listagem (título + resumo), não o texto da matéria.
const MIN_ARTICLE_PARAGRAPHS = 200;

const paragraphLen = (el: Element) =>
  [...el.querySelectorAll('p')].reduce((n, p) => n + (p.textContent?.trim().length ?? 0), 0);

/** Heurística no estilo Readability: o pai (e meio ponto ao avô) acumula o texto dos <p>. */
function densestParagraphParent(): Element {
  const scores = new Map<Element, number>();
  for (const p of document.querySelectorAll('p')) {
    const n = p.textContent?.trim().length ?? 0;
    const parent = p.parentElement;
    if (n < 25 || !parent) continue;
    scores.set(parent, (scores.get(parent) ?? 0) + n);
    const gp = parent.parentElement;
    if (gp) scores.set(gp, (scores.get(gp) ?? 0) + n / 2);
  }
  let best: Element = document.body;
  let bestScore = 0;
  for (const [el, s] of scores) if (s > bestScore) [best, bestScore] = [el, s];
  return best;
}

/** Primeiro contêiner de `el` (ele incluso) com <h1>; null se só o <body> tem: o título é de outro lugar. */
function titledAncestor(el: Element): Element | null {
  let root: Element | null = el;
  while (root && root !== document.body && !root.querySelector('h1')) root = root.parentElement;
  return root && root !== document.body ? root : null;
}

/** Escolhe o contêiner do conteúdo principal. */
export function pickRoot(): Element {
  const articles = [...document.querySelectorAll('article')];
  // Sites com cards de "matérias relacionadas" têm vários <article>, e o da matéria pode nem existir:
  // vale o de mais texto em parágrafos, e só se for texto de verdade.
  const best = articles.reduce<Element | null>((a, b) => (!a || paragraphLen(b) > paragraphLen(a) ? b : a), null);
  if (best && (articles.length === 1 || paragraphLen(best) >= MIN_ARTICLE_PARAGRAPHS)) {
    // Portais como o g1 põem o título fora do <article> do corpo: sobe até ele, se no caminho não
    // entram outros <article> (cards) nem muito mais texto (linha fina e créditos, não outra seção).
    const titled = titledAncestor(best);
    const fits =
      titled &&
      [...titled.querySelectorAll('article')].every((a) => best.contains(a)) &&
      paragraphLen(titled) <= paragraphLen(best) * 1.5;
    return fits ? titled : best;
  }
  const main = document.querySelector('main, [role=main]');
  // <main> com <article> dentro e nenhum deles lido acima: são os cards, e <main> os traria junto.
  if (main && !main.querySelector('article')) return main;
  // Sobe do trecho de parágrafos até o título, para ler o título junto.
  const dense = densestParagraphParent();
  return titledAncestor(dense) ?? dense;
}

/** Monta o texto de `root`, ignorando `exclude` (o próprio player). */
export function buildDoc(root: Element, lang: string, exclude?: Element): ReadableDoc {
  const nodes: TextNodeRef[] = [];
  const blockCache = new Map<Element, Element | null>();
  // Bloco mais próximo: elementos com display inline/contents não separam texto; os demais separam.
  const blockOf = (start: Element | null): Element | null => {
    if (!start) return null;
    const cached = blockCache.get(start);
    if (cached !== undefined) return cached;
    let el: Element | null = start;
    while (el && el !== root) {
      const d = getComputedStyle(el).display;
      if (d !== 'inline' && d !== 'contents') break;
      el = el.parentElement;
    }
    blockCache.set(start, el);
    return el;
  };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      if (n.nodeType === Node.ELEMENT_NODE) {
        const el = n as Element;
        if (el === exclude || shouldSkip(el)) return NodeFilter.FILTER_REJECT;
        return el.tagName === 'BR' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
      const t = n as Text;
      if (!t.data.trim() || !t.parentElement?.checkVisibility()) return NodeFilter.FILTER_SKIP;
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let text = '';
  let lastBlock: Element | null = null;
  // Separador virtual: '\n' é quebra de parágrafo para o Intl.Segmenter e não aponta para nenhum nó.
  const separate = () => {
    if (text && !text.endsWith('\n')) text += '\n';
  };
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.ELEMENT_NODE) {
      separate(); // <br>
      continue;
    }
    const t = n as Text;
    const block = blockOf(t.parentElement);
    if (block !== lastBlock) separate();
    lastBlock = block;
    nodes.push({ node: t, start: text.length });
    text += t.data.replace(/[\r\n\t\f]/g, ' '); // troca 1:1 para não deslocar os offsets
  }
  return { text, nodes, sentences: segmentSentences(text, lang) };
}

/** Range do DOM para [start, end) do texto; null se o trecho não cair em nenhum nó. */
export function rangeFor(doc: ReadableDoc, start: number, end: number): Range | null {
  const { nodes } = doc;
  let i = lastAtOrBefore(nodes, start);
  if (i < 0 || start >= nodes[i]!.start + nodes[i]!.node.length) i++; // caiu num separador
  let j = lastAtOrBefore(nodes, end);
  if (j > 0 && nodes[j]!.start >= end) j--; // fim exclusivo no início de um nó
  if (i < 0 || i >= nodes.length || j < i) return null;
  const a = nodes[i]!;
  const b = nodes[j]!;
  const clamp = (ref: TextNodeRef, off: number) => Math.max(0, Math.min(off - ref.start, ref.node.length));
  const r = document.createRange();
  r.setStart(a.node, clamp(a, start));
  r.setEnd(b.node, clamp(b, end));
  return r;
}

/** Intervalo do texto coberto por uma seleção do DOM; null se ela não toca nenhum nó extraído. */
export function spanOfRange(doc: ReadableDoc, range: Range): Span | null {
  let start = -1;
  let end = -1;
  for (const { node, start: s } of doc.nodes) {
    if (!range.intersectsNode(node)) continue;
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.length;
    if (start < 0) start = s + from;
    end = s + to;
  }
  return start >= 0 && end > start ? { start, end } : null;
}

/** Offset no texto de um ponto (nó + offset) do DOM; null se o nó não foi extraído. */
export function offsetAt(doc: ReadableDoc, node: Node, offset: number): number | null {
  const ref = doc.nodes.find((n) => n.node === node);
  return ref ? ref.start + offset : null;
}
