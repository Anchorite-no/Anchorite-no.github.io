// 行内公式（$…$）：分数用中号。TeX 默认行内分数的分子分母只有七成大，挨着外面的字小好几号；按独立公式的样式排
// 又是满号，带分数的那一行高出 10 到 15 像素。取 LaTeX 的 nccmath 宏包里 \mfrac 的做法：按独立公式的样式排、
// 缩到八成（\footnotesize\dfrac），数字和正文的字差不多大，一个 1/2 只让那一行高出 3.5 像素。
//
// 只动作者写的、处在「行内文字」这一级的分数（\mathchoice 按此刻的样式选）：上下标里的分数照 TeX 的规矩小下去；
// 套在中号分数、\dfrac、\displaystyle 里面的分数也照 TeX 的规矩来。想要小的写 \tfrac，满号写 \dfrac。
// 化学式 \ce、\pu 里的分数（系数 1/2 这种）不动：mhchem 自己用 \frac 拼出小分数，所以不能把 \frac 整个换掉，
// 只把作者写的 \frac 改名成 \mfrac 再排（跳过 \ce{…}、\pu{…} 的参数），排完把公式里存的 TeX 源码换回作者写的那一句。
//
// 行内公式在这里自己排，独立公式（$$…$$）和标题里的行内公式留给后面的 rehype-katex 照常排：
// 标题不撑高，而且 Astro 用标题里所有的字（连 KaTeX 藏着的 TeX 源码）生成锚点和侧边轴上的字。

import type { Element, ElementContent, Root } from "hast";
import { fromHtml } from "hast-util-from-html";
import katex from "katex";

/** 一组里把 \mfrac 换回 TeX 原来的 \frac（\genfrac 第四个参数空着 = 按此刻的样式）。 */
const RESTORE = String.raw`\def\mfrac##1##2{\genfrac{}{}{}{}{##1}{##2}}`;
const STANDARD = String.raw`\genfrac{}{}{}{}{#1}{#2}`;

export const INLINE_MACROS: Record<string, string> = {
  // 显示样式里（作者写了 \displaystyle）：满号，里面的分数照 TeX 的规矩；行内文字这一级：中号；上下标里：照 TeX 的规矩。
  [String.raw`\mfrac`]: String.raw`\mathchoice{{${RESTORE}${STANDARD}}}{{\footnotesize\dfrac{#1}{#2}}}{${STANDARD}}{${STANDARD}}`,
  // \dfrac：满号的显示样式分数，里面的分数照 TeX 的规矩小下去。
  [String.raw`\dfrac`]: String.raw`{${RESTORE}\genfrac{}{}{}{0}{#1}{#2}}`,
};

/** 把作者写的 \frac 改名成 \mfrac；\ce{…}、\pu{…} 的参数原样跳过（mhchem 自己处理），\\ 这种控制符号整个跳过。 */
export function toMedium(tex: string): string {
  let out = "";
  let i = 0;
  while (i < tex.length) {
    if (tex[i] !== "\\") {
      out += tex[i++];
      continue;
    }
    const word = /^\\([a-zA-Z]+)/.exec(tex.slice(i));
    if (!word) {
      out += tex.slice(i, i + 2);
      i += 2;
      continue;
    }
    const name = word[1];
    i += word[0].length;
    if (name === "frac") {
      out += "\\mfrac";
    } else if (name === "ce" || name === "pu") {
      out += word[0];
      // 空白之后的那一组 {…} 原样抄过去（按花括号配对）。
      const space = /^\s*/.exec(tex.slice(i))![0];
      out += space;
      i += space.length;
      if (tex[i] === "{") {
        let depth = 0;
        const start = i;
        for (; i < tex.length; i++) {
          if (tex[i] === "\\") i++;
          else if (tex[i] === "{") depth++;
          else if (tex[i] === "}" && --depth === 0) {
            i++;
            break;
          }
        }
        out += tex.slice(start, i);
      }
    } else {
      out += word[0];
    }
  }
  return out;
}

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
    html = katex.renderToString(toMedium(tex), { displayMode: false, throwOnError: true, macros: macros() });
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
