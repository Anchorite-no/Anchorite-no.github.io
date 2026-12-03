// 提示块：GitHub 的写法 `> [!NOTE]`，加上 Obsidian 的两样扩展：同一行后面写自己的标题（`> [!tip] 先看这个`），
// 紧跟一个 - 或 + 就能折叠（- 收着，+ 打开）。在 GitHub、Obsidian、Typora 里看源文件也是提示块。
// 不认识的名字（`> [!foo]`）照旧是引用，不吃掉字。`:::tip` 那种写法不认：它要的指令语法会把正文里的「Ruby:Rails」
// 这类字当成指令吃掉。

import type { BlockContent, Blockquote, DefinitionContent, Nodes, PhrasingContent, Root, Text } from "mdast";

/** 五种样子（图标和样式按这个分）。别的名字归到其中一种，标签用自己的。 */
export type CalloutKind = "note" | "tip" | "important" | "warning" | "caution";

const NAMES: Record<string, [CalloutKind, string]> = {
  note: ["note", "说明"],
  info: ["note", "说明"],
  abstract: ["note", "摘要"],
  summary: ["note", "摘要"],
  tldr: ["note", "摘要"],
  example: ["note", "例子"],
  question: ["note", "问题"],
  faq: ["note", "问题"],
  quote: ["note", "引用"],
  todo: ["note", "待办"],
  tip: ["tip", "提示"],
  hint: ["tip", "提示"],
  success: ["tip", "完成"],
  done: ["tip", "完成"],
  important: ["important", "重要"],
  warning: ["warning", "注意"],
  attention: ["warning", "注意"],
  caution: ["caution", "警告"],
  danger: ["caution", "危险"],
  error: ["caution", "出错"],
  failure: ["caution", "失败"],
  bug: ["caution", "缺陷"],
};

export interface Callout {
  type: "callout";
  children: (CalloutTitle | CalloutBody)[];
  data: { hName: string; hProperties: Record<string, unknown> };
}
export interface CalloutTitle {
  type: "calloutTitle";
  children: (CalloutIcon | PhrasingContent)[];
  data: { hName: string; hProperties: Record<string, unknown> };
}
/** 标题前面的图标：一个空的 span，图形在 CSS 里（按种类换 mask）。不用 ::before，那个留给按下时补的那圈边（global.css）。 */
export interface CalloutIcon {
  type: "calloutIcon";
  children: [];
  data: { hName: string; hProperties: Record<string, unknown> };
}
export interface CalloutBody {
  type: "calloutBody";
  children: (BlockContent | DefinitionContent)[];
  data: { hName: string; hProperties: Record<string, unknown> };
}

declare module "mdast" {
  interface RootContentMap {
    callout: Callout;
    calloutTitle: CalloutTitle;
    calloutBody: CalloutBody;
  }
  interface PhrasingContentMap {
    calloutIcon: CalloutIcon;
  }
  interface BlockContentMap {
    callout: Callout;
  }
}

const HEAD = /^\[!([a-z]+)\]([+-]?)[ \t]*/i;

/** 引用是不是提示块：是就换成提示块节点，不是就 null。 */
export function toCallout(quote: Blockquote): Callout | null {
  const para = quote.children[0];
  if (para?.type !== "paragraph") return null;
  const first = para.children[0];
  if (first?.type !== "text") return null;
  const m = HEAD.exec(first.value);
  if (!m) return null;
  const name = NAMES[m[1].toLowerCase()];
  if (!name) return null;
  const [kind, label] = name;
  const fold = m[2];

  // 标题是第一行剩下的部分（可以有粗体、链接这些），换行以后是正文。
  const rest: PhrasingContent[] = [{ type: "text", value: first.value.slice(m[0].length) }, ...para.children.slice(1)];
  const title: PhrasingContent[] = [];
  const body: PhrasingContent[] = [];
  let broke = false;
  for (const node of rest) {
    if (broke) body.push(node);
    else if (node.type === "break") broke = true;
    else if (node.type === "text" && node.value.includes("\n")) {
      const at = node.value.indexOf("\n");
      if (at > 0) title.push({ type: "text", value: node.value.slice(0, at) });
      if (at + 1 < node.value.length) body.push({ type: "text", value: node.value.slice(at + 1) });
      broke = true;
    } else title.push(node);
  }
  trimEdges(title);
  trimEdges(body);

  const blocks: (BlockContent | DefinitionContent)[] = [];
  if (body.length) blocks.push({ type: "paragraph", children: body });
  blocks.push(...quote.children.slice(1));

  const folds = fold === "-" || fold === "+";
  const children: Callout["children"] = [
    {
      type: "calloutTitle",
      children: [
        { type: "calloutIcon", children: [], data: { hName: "span", hProperties: { className: ["callout-icon"], ariaHidden: "true" } } },
        ...(title.length ? title : [{ type: "text" as const, value: label }]),
      ],
      data: {
        hName: folds ? "summary" : "p",
        // 折叠的标题是能按的一整行：按下的样子（src/motion/press.ts）。它是展开收起的开关，不是按钮：按下只浓、不缩（data-flat）。
        hProperties: folds ? { className: ["callout-title"], dataPress: "", dataFlat: "" } : { className: ["callout-title"] },
      },
    },
  ];
  if (blocks.length) {
    children.push({ type: "calloutBody", children: blocks, data: { hName: "div", hProperties: { className: ["callout-body"] } } });
  }
  return {
    type: "callout",
    children,
    data: {
      hName: folds ? "details" : "div",
      hProperties: {
        className: ["callout"],
        dataKind: kind,
        ...(folds ? (fold === "+" ? { open: true } : {}) : { role: "note" }),
      },
    },
  };
}

/** 去掉头尾的空白文字（标题后面、正文前面的空格和换行）。 */
function trimEdges(nodes: PhrasingContent[]): void {
  const head = nodes[0];
  if (head?.type === "text") {
    head.value = head.value.replace(/^\s+/u, "");
    if (!head.value) nodes.shift();
  }
  const tail = nodes.at(-1);
  if (tail?.type === "text") {
    (tail as Text).value = tail.value.replace(/\s+$/u, "");
    if (!tail.value) nodes.pop();
  }
}

function walk(node: Nodes): void {
  if (!("children" in node)) return;
  node.children.forEach((child, i) => {
    walk(child as Nodes);
    if (child.type === "blockquote") {
      const callout = toCallout(child);
      if (callout) (node.children as Nodes[])[i] = callout;
    }
  });
}

export function remarkCallout() {
  return (tree: Root) => walk(tree);
}
