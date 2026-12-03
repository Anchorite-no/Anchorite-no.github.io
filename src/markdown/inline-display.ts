// 行内公式按独立公式的样式排（维基百科的做法：MediaWiki 给每个行内公式加 \displaystyle）。
// TeX 默认行内分数的分子分母只有七成大，挨着外面的字小好几号；按独立公式的样式排，分数和外面一样大，
// 那一行让它变高。想要小的，在公式开头写 \textstyle（后写的那个算数）。
// 在 rehype-katex 之前跑：remark-math 把 $…$ 变成 <code class="language-math math-inline">，这里给里面的 TeX 加个开头。
// 标题里的不加：标题不该被撑高；而且 Astro 用标题里所有的字（连 KaTeX 藏着的 TeX 源码）生成锚点和侧边轴上的字，
// 加了开头，锚点会变、轴上会露出 \displaystyle。

import type { Element, Root } from "hast";

export const INLINE_PREFIX = "\\displaystyle ";

const isInlineMath = (el: Element): boolean => {
  const c: unknown = el.properties.className;
  const list = Array.isArray(c) ? c.map(String) : String(c ?? "").split(/\s+/);
  return el.tagName === "code" && list.includes("math-inline");
};

const textOf = (el: Element): string =>
  el.children.map((c) => (c.type === "text" ? c.value : c.type === "element" ? textOf(c) : "")).join("");

const isHeading = (el: Element): boolean => /^h[1-6]$/.test(el.tagName);

function walk(parent: Root | Element): void {
  for (const child of parent.children) {
    if (child.type !== "element" || isHeading(child)) continue;
    if (isInlineMath(child)) child.children = [{ type: "text", value: INLINE_PREFIX + textOf(child) }];
    else walk(child);
  }
}

export function rehypeInlineDisplay() {
  return (tree: Root) => walk(tree);
}
