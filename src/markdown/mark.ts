// `==高亮==`：两个等号包起来的一段变成 <mark>。规矩照强调（* 和 _）的来：开头的 == 后面紧跟着字，收尾的 == 前面紧跟着字，
// 所以正文里写「a == b」这种比较不会被吃掉；三个以上的等号不算。只在同一层行内内容里配对：
// ==**粗**== 可以，== 一个在粗体里、一个在外面就不配。

import type { Nodes, PhrasingContent, Root, Text } from "mdast";

export interface Mark {
  type: "mark";
  children: PhrasingContent[];
  data?: { hName?: string };
}

declare module "mdast" {
  interface PhrasingContentMap {
    mark: Mark;
  }
}

/** 孩子是行内内容的节点：只在这些节点的孩子里找 ==。 */
const INLINE_PARENTS = new Set(["paragraph", "heading", "tableCell", "emphasis", "strong", "delete", "link", "linkReference"]);

interface Delim {
  delim: true;
  open: boolean;
  close: boolean;
}
type Piece = PhrasingContent | Delim;

const isDelim = (p: Piece): p is Delim => "delim" in p;
const blank = (c: string | undefined) => c === undefined || /\s/u.test(c);

/** 一个行内节点挨着 == 的那一个字：文字就是那个字，别的东西（粗体、行内代码……）算一个不是空白的字。 */
function edgeChar(node: PhrasingContent | undefined, side: "first" | "last"): string | undefined {
  if (!node) return undefined;
  if (node.type === "text") return side === "first" ? node.value[0] : node.value.at(-1);
  if (node.type === "break") return "\n";
  return "x";
}

/** 把一串行内节点里成对的 == 换成 mark 节点。不成对的 == 留成文字。 */
export function markPhrasing(children: PhrasingContent[]): PhrasingContent[] {
  if (!children.some((c) => c.type === "text" && c.value.includes("=="))) return children;

  const pieces: Piece[] = [];
  children.forEach((node, i) => {
    if (node.type !== "text" || !node.value.includes("==")) {
      pieces.push(node);
      return;
    }
    const v = node.value;
    let from = 0;
    for (const m of v.matchAll(/=+/g)) {
      if (m[0].length !== 2) continue;
      const at = m.index;
      const before = at > 0 ? v[at - 1] : edgeChar(children[i - 1], "last");
      const after = at + 2 < v.length ? v[at + 2] : edgeChar(children[i + 1], "first");
      if (at > from) pieces.push({ type: "text", value: v.slice(from, at) });
      pieces.push({ delim: true, open: !blank(after), close: !blank(before) });
      from = at + 2;
    }
    if (from < v.length) pieces.push({ type: "text", value: v.slice(from) });
  });

  // 配对：等着的开头遇到能收尾的就配上；能开头的接着等（之前等着的那个作废，留成文字）。
  const pairs = new Map<number, number>();
  let pending = -1;
  pieces.forEach((p, i) => {
    if (!isDelim(p)) return;
    if (pending >= 0 && p.close) {
      pairs.set(pending, i);
      pending = -1;
    } else if (p.open) pending = i;
  });

  const out: PhrasingContent[] = [];
  const push = (node: PhrasingContent) => {
    const last = out.at(-1);
    if (node.type === "text" && last?.type === "text") (last as Text).value += node.value;
    else out.push(node);
  };
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    const end = pairs.get(i);
    if (end !== undefined) {
      const inner = pieces.slice(i + 1, end).map((q) => (isDelim(q) ? ({ type: "text", value: "==" } as Text) : q));
      out.push({ type: "mark", data: { hName: "mark" }, children: inner });
      i = end;
    } else push(isDelim(p) ? { type: "text", value: "==" } : p);
  }
  return out;
}

function walk(node: Nodes): void {
  if (!("children" in node)) return;
  for (const child of node.children) walk(child as Nodes);
  if (INLINE_PARENTS.has(node.type)) {
    (node as { children: PhrasingContent[] }).children = markPhrasing(node.children as PhrasingContent[]);
  }
}

export function remarkMark() {
  return (tree: Root) => walk(tree);
}
