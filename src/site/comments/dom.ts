// 评论界面里搭 DOM 的小工具和两个图标。

type Attrs = Record<string, string | number | boolean | undefined | null>;

/** 造一个元素：attrs 里 false、null、undefined 不写，true 写成空字符串；children 里字符串当文字。 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, children: (Node | string | null | false)[] = []): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue;
    el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children) if (c !== null && c !== false) el.append(c);
  return el;
}

/** 自己画的图标（16 格），线条用字色。 */
function icon(path: string, cls: string): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", cls);
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", path);
  svg.append(p);
  return svg;
}

/** 气泡：一句话有几条评论。 */
export const bubble = () => icon("M3 3.25h10a1.25 1.25 0 0 1 1.25 1.25v6A1.25 1.25 0 0 1 13 11.75H7.5L4.5 14v-2.25H3A1.25 1.25 0 0 1 1.75 10.5v-6A1.25 1.25 0 0 1 3 3.25z", "cm-icon cm-icon-bubble");

/** 心：喜欢。点过的填满（CSS 按 aria-pressed）。 */
export const heart = () => icon("M8 13.6S2.25 10.2 2.25 6.1A2.85 2.85 0 0 1 8 4.9a2.85 2.85 0 0 1 5.75 1.2C13.75 10.2 8 13.6 8 13.6z", "cm-icon cm-icon-heart");

/** 相对 box 的矩形（box 是绝对定位的参照：.post-body）。 */
export function relRect(r: DOMRect | DOMRectReadOnly, box: DOMRect): { x: number; y: number; w: number; h: number } {
  return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
}
