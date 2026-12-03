// 代码块的两样附加（Shiki transformer，读 ``` 后面那一行的 meta）：
// - title="文件名"：代码块顶上一条标题，和代码块是一个整体（<figure> + <figcaption>）。
// - showLineNumbers（或 lineNumbers）：行号。行号用 CSS 计数器画，不是真的字，复制代码时不会带上。
// 行高亮（{2,4-5} 或 // [!code highlight]）、diff（// [!code ++] / [!code --]）、聚焦（// [!code focus]）、
// 词高亮（/词/）用 @shikijs/transformers 现成的，见 astro.config.mjs。
// 每个代码块最外面都套一层 <code-block>，放「自动换行」的开关。

import type { Element, ElementContent, Root } from "hast";
import type { ShikiTransformer } from "shiki";

export interface CodeMeta {
  title?: string;
  lineNumbers: boolean;
}

export function parseCodeMeta(raw: string | undefined): CodeMeta {
  const s = raw ?? "";
  const title = /\btitle=(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(s);
  return {
    title: (title?.[1] ?? title?.[2] ?? title?.[3])?.trim() || undefined,
    lineNumbers: /(?:^|\s)(?:showLineNumbers|lineNumbers)(?:\s|$)/.test(s),
  };
}

/** 有标题的代码块：pre 外面套一个 figure，标题在上面。 */
export function wrapWithTitle(root: Root, title: string): void {
  const pre = root.children.find((c): c is Element => c.type === "element" && c.tagName === "pre");
  if (!pre) return;
  const caption: ElementContent = {
    type: "element",
    tagName: "figcaption",
    properties: { className: ["code-title"] },
    children: [{ type: "text", value: title }],
  };
  const figure: Element = { type: "element", tagName: "figure", properties: { className: ["code-block"] }, children: [caption, pre] };
  root.children[root.children.indexOf(pre)] = figure;
}

/** pre 上 Shiki 写的底色（亮色的 background-color、暗色的 --shiki-dark-bg）。 */
export function codeBackground(style: unknown): { light?: string; dark?: string } {
  const s = typeof style === "string" ? style : "";
  const pick = (re: RegExp) => re.exec(s)?.[1].trim() || undefined;
  return { light: pick(/(?:^|;)\s*background-color\s*:\s*([^;]+)/), dark: pick(/(?:^|;)\s*--shiki-dark-bg\s*:\s*([^;]+)/) };
}

/**
 * 整个代码块（有标题的连标题一起）外面再套一层 <code-block>：「自动换行」的开关放在这一层里（src/site/code-wrap.ts），
 * 盖在代码的右上角，底色要和代码的底色一样（代码横着滚过它底下时被它挡住，不和它叠在一起），所以把 pre 的底色抄到这一层上。
 */
export function wrapInCodeBlock(root: Root): void {
  const i = root.children.findIndex((c) => c.type === "element" && (c.tagName === "pre" || c.tagName === "figure"));
  const outer = root.children[i];
  if (!outer || outer.type !== "element") return;
  const pre = outer.tagName === "pre" ? outer : outer.children.find((c): c is Element => c.type === "element" && c.tagName === "pre");
  if (!pre) return;
  const bg = codeBackground(pre.properties.style);
  const style = [bg.light && `--code-bg:${bg.light}`, bg.dark && `--code-bg-dark:${bg.dark}`].filter(Boolean).join(";");
  root.children[i] = {
    type: "element",
    tagName: "code-block",
    properties: style ? { style } : {},
    children: [outer],
  };
}

export function transformerCodeMeta(): ShikiTransformer {
  return {
    name: "anchorite:code-meta",
    pre(node) {
      if (parseCodeMeta(this.options.meta?.__raw).lineNumbers) this.addClassToHast(node, "line-numbers");
    },
    root(root) {
      const { title } = parseCodeMeta(this.options.meta?.__raw);
      if (title) wrapWithTitle(root, title);
      wrapInCodeBlock(root);
    },
  };
}
