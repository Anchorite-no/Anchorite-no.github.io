// 正文里两样东西换个外壳（rehype，在语法高亮之后跑）：
// - 表格包一层能横着滚的盒子：窄屏上表格比栏宽时在盒子里滚，不把整页撑出横向滚动。
// - 自己单独占一段的图片换成 <figure>：`![替代文字](图 "图注")` 的标题写成图下面的图注（替代文字照旧给读屏和加载失败时用）。

import type { Element, ElementContent, Root, RootContent } from "hast";

const isBlank = (n: ElementContent | RootContent) => n.type === "text" && !n.value.trim();

/** 这一段是不是只有一张图（可以带链接包着）。是就返回那张图和它外面那一层。 */
function soloImage(p: Element): { img: Element; outer: Element } | null {
  const kids = p.children.filter((c) => !isBlank(c));
  if (kids.length !== 1 || kids[0].type !== "element") return null;
  const only = kids[0];
  if (only.tagName === "img") return { img: only, outer: only };
  if (only.tagName === "a") {
    const inner = only.children.filter((c) => !isBlank(c));
    if (inner.length === 1 && inner[0].type === "element" && inner[0].tagName === "img") return { img: inner[0], outer: only };
  }
  return null;
}

function wrap(node: Element): Element | null {
  if (node.tagName === "table") {
    return { type: "element", tagName: "div", properties: { className: ["table-wrap"] }, children: [node] };
  }
  if (node.tagName === "p") {
    const solo = soloImage(node);
    if (!solo) return null;
    const caption = solo.img.properties.title;
    const children: ElementContent[] = [solo.outer];
    if (typeof caption === "string" && caption.trim()) {
      // 图注就是标题，不再留一个悬停才出来的提示框重复一遍。
      delete solo.img.properties.title;
      children.push({ type: "element", tagName: "figcaption", properties: {}, children: [{ type: "text", value: caption.trim() }] });
    }
    return { type: "element", tagName: "figure", properties: { className: ["figure"] }, children };
  }
  return null;
}

function walk(parent: Root | Element): void {
  parent.children.forEach((child, i) => {
    if (child.type !== "element") return;
    const outer = wrap(child);
    if (outer) parent.children[i] = outer;
    else walk(child);
  });
}

export function rehypeFigure() {
  return (tree: Root) => walk(tree);
}
