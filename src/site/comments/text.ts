// 正文的字连成一串：按文档顺序把文本节点接起来，空白收成一个空格（和 src/lib/thread.ts 的 normalize 一样）。
// 每个字记着它在哪个文本节点、节点里第几个字，属于哪一块（一段、一项、一格）。选区和这一串里的位置靠它来回换；
// 整句、找回那一句都在这一串上算（src/lib/anchor.ts）。
//
// 代码块、公式块、脚本，以及评论自己加进正文的东西（句尾的气泡，data-comments-ui）不算：它们不能挂评论，
// 气泡插进去把文本节点切开以后重建一次，位置不变。行内公式的字（读屏的和看的两份）照页面上的顺序算，
// 和浏览器选中的字、登录服务查原文时用的字（server/comments/logic.ts 的 pageText）对得上。

/** 能挂评论的块：一段、一项、引用、定义、表格的一格、图注、小标题。 */
export const BLOCKS = "p, li, blockquote, dd, dt, td, th, figcaption, h2, h3, h4, h5, h6";
const SKIP = "pre, script, style, template, .katex-display, [data-comments-ui]";

export interface TextMap {
  root: Element;
  text: string;
  nodes: Text[];
  /** 第 i 个字在 nodes 里的第几个、节点里第几个字。 */
  node: Int32Array;
  off: Int32Array;
  /** 第 i 个字属于 blocks 里的第几块；不在能挂评论的块里是 -1。 */
  block: Int32Array;
  blocks: Element[];
  /** 每个节点里原来第 k 个字对应这一串里的第几个（多一个：节点末尾）。 */
  flat: Int32Array[];
  index: Map<Text, number>;
}

export function buildMap(root: Element): TextMap {
  const chars: string[] = [];
  const node: number[] = [];
  const off: number[] = [];
  const block: number[] = [];
  const nodes: Text[] = [];
  const flat: Int32Array[] = [];
  const blocks: Element[] = [];
  const blockId = new Map<Element, number>();
  const index = new Map<Text, number>();
  let space = true;
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest(SKIP) && root.contains(n.parentElement.closest(SKIP)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    const el = n.parentElement?.closest(BLOCKS);
    let b = -1;
    if (el && root.contains(el) && el !== root) {
      b = blockId.get(el) ?? -1;
      if (b < 0) {
        b = blocks.length;
        blocks.push(el);
        blockId.set(el, b);
      }
    }
    const i = nodes.length;
    nodes.push(n);
    index.set(n, i);
    const data = n.data;
    const map = new Int32Array(data.length + 1);
    for (let k = 0; k < data.length; k++) {
      const c = data[k];
      map[k] = chars.length;
      if (c === " " || c === "\n" || c === "\t" || c === "\r") {
        // 一串空白只留第一个；后面的都指向留下的那一个之后（选区落在空白中间时，算在下一个字前面）。
        if (space) {
          map[k] = chars.length;
          continue;
        }
        space = true;
        chars.push(" ");
      } else {
        space = false;
        chars.push(c);
      }
      node.push(i);
      off.push(k);
      block.push(b);
    }
    map[data.length] = chars.length;
    flat.push(map);
  }
  return {
    root,
    text: chars.join(""),
    nodes,
    node: Int32Array.from(node),
    off: Int32Array.from(off),
    block: Int32Array.from(block),
    blocks,
    flat,
    index,
  };
}

/** DOM 里的一个边界点（选区的一头）→ 这一串里的位置。落在不算的东西里（代码块、气泡）时，算在它后面第一个字前面。 */
export function flatAt(m: TextMap, container: Node, offset: number): number {
  if (container instanceof Text) {
    const i = m.index.get(container);
    if (i !== undefined) return m.flat[i][Math.min(offset, container.length)];
  }
  // 二分找边界点后面的第一个文本节点。
  const r = document.createRange();
  r.setStart(container, offset);
  let lo = 0;
  let hi = m.nodes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (r.comparePoint(m.nodes[mid], 0) >= 0) hi = mid;
    else lo = mid + 1;
  }
  return lo < m.nodes.length ? m.flat[lo][0] : m.text.length;
}

/** 这一串里的 [start, end) → DOM 的 Range。 */
export function rangeOf(m: TextMap, start: number, end: number): Range {
  const r = document.createRange();
  r.setStart(m.nodes[m.node[start]], m.off[start]);
  r.setEnd(m.nodes[m.node[end - 1]], m.off[end - 1] + 1);
  return r;
}

/** 第 i 个字所在那一块的范围；不在能挂评论的块里返回 null。 */
export function blockSpan(m: TextMap, i: number): [number, number] | null {
  const b = m.block[i];
  if (b === undefined || b < 0) return null;
  let s = i;
  let e = i;
  while (s > 0 && m.block[s - 1] === b) s--;
  while (e < m.block.length && m.block[e] === b) e++;
  return [s, e];
}

/** 选区 → 这一串里的 [start, end)。不在这一篇正文里、或者两头不在同一块里返回 null。 */
export function selectionSpan(m: TextMap, sel: Selection | null): [number, number] | null {
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return null;
  const r = sel.getRangeAt(0);
  if (!m.root.contains(r.commonAncestorContainer)) return null;
  let s = flatAt(m, r.startContainer, r.startOffset);
  const e = flatAt(m, r.endContainer, r.endOffset);
  // 从段前的空当拖起来的：从第一个能挂评论的字算起。
  while (s < e && m.block[s] < 0) s++;
  if (e <= s) return null;
  // 选区从一块拖进了下一块：挂在开头那一块里（一条评论挂在跨两段的话上，画线、气泡都说不清挂在哪）。
  const first = blockSpan(m, s);
  if (!first) return null;
  return [s, Math.min(e, first[1])];
}
