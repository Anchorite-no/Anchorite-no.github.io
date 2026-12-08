// remark / rehype 插件共用的两件事：说出这是哪个文件第几行；把某种语言的代码块换成别的东西，换不成就在原地留一句话。

import type { Code, Nodes, Paragraph, Root } from "mdast";

/** 构建时在终端里提一句用的位置：「文件:行号」。 */
export function where(file: { path?: string }, node: { position?: { start: { line: number } } }): string {
  return `${file.path ?? "?"}:${node.position?.start.line ?? "?"}`;
}

/**
 * 把语言是 `lang` 的代码块逐个交给 `build`（按文档里的先后）。给回一个节点：换成它。给回 { error }：失败在原地说，
 * 代码原样留着，紧跟一段类名是 `failed` 的人话；构建时也在终端里提一句（`[lang] 文件:行号 那句话`）。
 * 别的节点照原样，往里走。
 */
export function replaceCode(tree: Root, file: { path?: string }, lang: string, failed: string, build: (code: Code) => Nodes | { error: string }): void {
  const walk = (node: Nodes) => {
    if (!("children" in node)) return;
    const out: Nodes[] = [];
    for (const child of node.children as Nodes[]) {
      if (child.type === "code" && child.lang === lang) {
        const got = build(child);
        if ("error" in got) {
          console.warn(`[${lang}] ${where(file, child)} ${got.error}`);
          const note: Paragraph = {
            type: "paragraph",
            children: [{ type: "text", value: got.error }],
            data: { hProperties: { className: [failed] } },
          };
          out.push(child, note);
        } else out.push(got);
      } else {
        walk(child);
        out.push(child);
      }
    }
    (node as { children: Nodes[] }).children = out;
  };
  walk(tree);
}
