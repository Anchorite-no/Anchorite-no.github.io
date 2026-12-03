// ```mermaid 代码块在构建时画成 SVG（beautiful-mermaid：纯 TypeScript，不用起浏览器），读者那边不跑脚本，
// 没有 JS、打印、Ctrl F 都照常（图里的字是真的字）。颜色是 CSS 变量（--paper、--ink），明暗主题跟着站点变。
// 只认流程图、状态图、时序图、类图、ER 图和 xychart；别的（pie、gantt……）画不了，原样留下代码，下面用一句话说清楚。
//
// 它吐出来的 SVG 要收拾三件事：
// - 开头 @import 了 Google Fonts：去掉，字用站点自己的（prose.css 里给 .diagram text 设字体），不向外网要东西。
// - 内嵌的 <style> 对整页生效（`svg { … }`、`text { … }`）：选择器全部限定到这张图自己身上。
// - 一页里几张图的 id 会撞（都叫 arrowhead）：id 和引用它的地方都加上这张图的前缀。

import { renderMermaidSVG } from "beautiful-mermaid";
import type { ElementContent } from "hast";
import { fromHtml } from "hast-util-from-html";
import type { Code, Nodes, Paragraph, Root } from "mdast";

export interface Diagram {
  type: "diagram";
  data: { hName: string; hProperties: Record<string, unknown>; hChildren: ElementContent[] };
}

declare module "mdast" {
  interface RootContentMap {
    diagram: Diagram;
  }
  interface BlockContentMap {
    diagram: Diagram;
  }
}

/** 把内嵌样式里的每条规则限定到 `#id` 这张图里；去掉字体声明（字体由站点给）。 */
function scopeCss(css: string, id: string): string {
  return css
    // 地址里本身带分号（wght@400;500、&amp;），按 url(…) 整个删，不能删到第一个分号就停。
    .replace(/@import\s+url\([^)]*\)[^;]*;/g, "")
    .replace(/([^{}]+)\{([^{}]*)\}/g, (_, selectors: string, body: string) => {
      const scoped = selectors
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => (s === "svg" ? `#${id}` : s.startsWith("svg ") ? `#${id} ${s.slice(4)}` : `#${id} ${s}`))
        .join(", ");
      const decls = body.replace(/font-family\s*:[^;}]*;?/g, "");
      // 只有字体的那几条（text、.mono）删完就空了，整条不要。
      return decls.trim() ? `\n${scoped} {${decls}}` : "";
    })
    .trim();
}

/** 收拾 beautiful-mermaid 吐出来的 SVG：根上挂 id，样式限定到这张图，里面的 id 加前缀。 */
export function scopeSvg(svg: string, id: string): string {
  return svg
    .replace(/<svg\b/, `<svg id="${id}"`)
    .replace(/<style>([\s\S]*?)<\/style>/g, (_, css: string) => `<style>${scopeCss(css, id)}</style>`)
    .replace(/(<(?!svg\b)[a-zA-Z][^>]*?\s)id="([^"]+)"/g, (_, head: string, v: string) => `${head}id="${id}-${v}"`)
    .replace(/url\(#([^)]+)\)/g, (_, v: string) => `url(#${id}-${v})`)
    .replace(/((?:xlink:)?href)="#([^"]+)"/g, (_, attr: string, v: string) => `${attr}="#${id}-${v}"`);
}

/** SVG 本来的宽（像素，一位小数）。 */
export function naturalWidth(svg: string): number | null {
  const m = /<svg\b[^>]*?\swidth="([\d.]+)"/.exec(svg);
  return m ? Math.round(Number(m[1]) * 10) / 10 : null;
}

/** 画不出来时给作者的那句话。 */
export function failureText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/Invalid mermaid header/i.test(msg)) {
    const head = /"([^"\s]+)/.exec(msg)?.[1];
    return `这张图没画出来：${head ? `「${head}」这种图` : "这种图"}还画不了，现在只认流程图、状态图、时序图、类图、ER 图和 xychart。`;
  }
  return `这张图没画出来：${msg}`;
}

/** 画一张图。成功给 SVG 字符串，失败给那句话。 */
export function drawMermaid(source: string, id: string): { svg: string } | { error: string } {
  try {
    const svg = renderMermaidSVG(source, { bg: "var(--paper)", fg: "var(--ink)", transparent: true });
    return { svg: scopeSvg(svg, id) };
  } catch (err) {
    return { error: failureText(err) };
  }
}

export function remarkMermaid() {
  return (tree: Root, file: { path?: string }) => {
    let n = 0;
    const walk = (node: Nodes) => {
      if (!("children" in node)) return;
      const out: Nodes[] = [];
      for (const child of node.children as Nodes[]) {
        if (child.type === "code" && child.lang === "mermaid") {
          const drawn = drawMermaid((child as Code).value, `diagram-${++n}`);
          if ("svg" in drawn) {
            const hChildren = fromHtml(drawn.svg, { fragment: true }).children as ElementContent[];
            // 图本来多宽交给 CSS（--w）：按这个宽放大一点、比栏宽就缩，见 prose.css 的 .diagram。
            const w = naturalWidth(drawn.svg);
            const hProperties = { className: ["diagram"], ...(w ? { style: `--w: ${w}px` } : {}) };
            out.push({ type: "diagram", data: { hName: "figure", hProperties, hChildren } });
          } else {
            // 失败在原地说：代码原样留着，紧跟着一句人话。构建时也在终端里提一句，带上文件和行号。
            const where = `${file.path ?? "?"}:${child.position?.start.line ?? "?"}`;
            console.warn(`[mermaid] ${where} ${drawn.error}`);
            const note: Paragraph = {
              type: "paragraph",
              children: [{ type: "text", value: drawn.error }],
              data: { hProperties: { className: ["diagram-failed"] } },
            };
            out.push(child, note);
          }
        } else {
          walk(child);
          out.push(child);
        }
      }
      (node as { children: Nodes[] }).children = out;
    };
    walk(tree);
  };
}
