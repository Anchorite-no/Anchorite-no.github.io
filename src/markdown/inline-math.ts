// 行内公式（$…$）：分数的分子分母和外面的字一样大，贴着分数线排；\left( \right) 一律按普通括号排。
//
// 一路试过来的（量数见 BUILD-LOG 5.11–5.16）：
// - TeX 默认：行内分数的分子分母只有七成大，挨着外面的字小好几号（用户：「cx/d 比外面的 d 至少小了几号」）。
// - 按独立公式的样式排（维基百科的做法）：满号，但分子分母离分数线远，带分数的那一行高出 10～15 像素。
// - 八成、按独立公式的样式排（nccmath 的 \mfrac）→ 八成、贴着分数线：分数放得进一行，可外面的 \left( \right)
//   按 TeX 的规矩长到 1.8～2.4 倍字高，比分数高一截，分数看着就小了（用户：「外面套了这种大括号，里面的分子、分母就会变小」）。
// - 现在：行内的 \left( \right) 一律按普通括号排（src/markdown/tex-rewrite.ts；用户：「在行内的话，不应该采用这种大括号。
//   可以在行外」），分子分母放回满号（用户：「改成小括号之后，可以把字体放成 100%」），仍然贴着分数线排
//   （\genfrac 第四个参数 1），比按独立公式的样式排矮。独立公式里括号照 TeX 的规矩长大。
//
// 只动作者写的、处在「行内文字」这一级的分数（\mathchoice 按此刻的样式选）：上下标里的分数照 TeX 的规矩小下去；
// 套在分数、\dfrac、\displaystyle 里面的分数也照 TeX 的规矩来。想要小的写 \tfrac，按独立公式的样式排写 \dfrac。
// 化学式 \ce、\pu 里的分数（系数 1/2 这种）不动：mhchem 自己用 \frac 拼出小分数，所以不把 \frac 整个换掉，
// 只把作者写的 \frac 改名成 \mfrac 再排，排完把公式里存的 TeX 源码换回作者写的那一句。
//
// 行内公式在这里自己排，独立公式（$$…$$）和标题里的行内公式留给后面的 rehype-katex 照常排：
// 标题不撑高，而且 Astro 用标题里所有的字（连 KaTeX 藏着的 TeX 源码）生成锚点和侧边轴上的字。

import type { Element, ElementContent, Root } from "hast";
import { fromHtml } from "hast-util-from-html";
import katex from "katex";
import { prepareInline } from "./tex-rewrite.ts";

/** 一组里把 \mfrac 换回 TeX 原来的 \frac（\genfrac 第四个参数空着 = 按此刻的样式）。 */
const RESTORE = String.raw`\def\mfrac##1##2{\genfrac{}{}{}{}{##1}{##2}}`;
const STANDARD = String.raw`\genfrac{}{}{}{}{#1}{#2}`;

export const INLINE_MACROS: Record<string, string> = {
  // 显示样式里（作者写了 \displaystyle）：照 TeX 的规矩；行内文字这一级：满号、贴着分数线；上下标里：照 TeX 的规矩。
  // \genfrac 第四个参数 1 = 行内文字样式的间距；分子分母里写 \textstyle，字号就和外面一样，不缩到七成。
  // 代价：分母不再按 TeX 的「紧排」走，分母里的上标（1/(1+e^{-x})）高约 1 像素。
  [String.raw`\mfrac`]: String.raw`\mathchoice{{${RESTORE}${STANDARD}}}{{${RESTORE}\genfrac{}{}{}{1}{\textstyle #1}{\textstyle #2}}}{${STANDARD}}{${STANDARD}}`,
  // \dfrac：按独立公式的样式排，里面的分数照 TeX 的规矩小下去。
  [String.raw`\dfrac`]: String.raw`{${RESTORE}\genfrac{}{}{}{0}{#1}{#2}}`,
};

/** 公式里存的 TeX 源码（复制、读屏用）换回作者写的那一句。 */
function restoreAnnotation(nodes: ElementContent[], tex: string): void {
  for (const n of nodes) {
    if (n.type !== "element") continue;
    if (n.tagName === "annotation") n.children = [{ type: "text", value: tex }];
    else restoreAnnotation(n.children, tex);
  }
}

/** 排一个行内公式。写错了不让整页失败：在原地显示红色的源码（作者写的那一句），构建时提一句。 */
export function renderInlineMath(tex: string, where = ""): ElementContent[] {
  const macros = () => ({ ...INLINE_MACROS });
  let html: string;
  try {
    html = katex.renderToString(prepareInline(tex), { displayMode: false, throwOnError: true, macros: macros() });
  } catch (err) {
    console.warn(`[math] ${where} ${err instanceof Error ? err.message : String(err)}`);
    html = katex.renderToString(tex, { displayMode: false, throwOnError: false, macros: macros() });
  }
  const nodes = fromHtml(html, { fragment: true }).children as ElementContent[];
  restoreAnnotation(nodes, tex);
  return nodes;
}

const isInlineMath = (el: Element): boolean => {
  const c: unknown = el.properties.className;
  const list = Array.isArray(c) ? c.map(String) : String(c ?? "").split(/\s+/);
  return el.tagName === "code" && list.includes("math-inline");
};

const isHeading = (el: Element): boolean => /^h[1-6]$/.test(el.tagName);

const textOf = (el: Element): string =>
  el.children.map((c) => (c.type === "text" ? c.value : c.type === "element" ? textOf(c) : "")).join("");

export function rehypeInlineMath() {
  return (tree: Root, file: { path?: string }) => {
    const walk = (parent: Root | Element): void => {
      for (let i = 0; i < parent.children.length; i++) {
        const child = parent.children[i];
        if (child.type !== "element" || isHeading(child)) continue;
        if (isInlineMath(child)) {
          const where = `${file.path ?? "?"}:${child.position?.start.line ?? "?"}`;
          const nodes = renderInlineMath(textOf(child), where);
          parent.children.splice(i, 1, ...nodes);
          i += nodes.length - 1;
        } else walk(child);
      }
    };
    walk(tree);
  };
}
