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

/** 写评论的工具栏上的图标（16 格的线条）。 */
export const TOOL_ICONS = {
  bold: "M4.5 3h4a2.5 2.5 0 0 1 0 5h-4zM4.5 8h4.8a2.6 2.6 0 0 1 0 5.2H4.5z",
  italic: "M7 3h5M4 13h5M10 3 6 13",
  code: "M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5",
  link: "M6.6 9.4a2.6 2.6 0 0 0 3.7 0l2-2a2.6 2.6 0 0 0-3.7-3.7l-.8.8M9.4 6.6a2.6 2.6 0 0 0-3.7 0l-2 2a2.6 2.6 0 0 0 3.7 3.7l.8-.8",
  quote: "M3 3.5v9M6 5h7M6 8h7M6 11h5",
  bullet: "M2.75 4.5h.01M2.75 8h.01M2.75 11.5h.01M6 4.5h7.5M6 8h7.5M6 11.5h7.5",
  ordered: "M2.5 3.5h1v3M2.5 9.5h2l-2 2.5h2M6.5 4.5h7M6.5 8h7M6.5 11.5h7",
  codeBlock: "M2.5 3h11v10h-11zM5 6.5 6.5 8 5 9.5M8 10h3",
  math: "M12 3H4l4 5-4 5h8",
} as const;

export const toolIcon = (name: keyof typeof TOOL_ICONS) => icon(TOOL_ICONS[name], "cm-icon cm-icon-tool");

/** 气泡：一句话有几条评论。 */
export const bubble = () => icon("M3 3.25h10a1.25 1.25 0 0 1 1.25 1.25v6A1.25 1.25 0 0 1 13 11.75H7.5L4.5 14v-2.25H3A1.25 1.25 0 0 1 1.75 10.5v-6A1.25 1.25 0 0 1 3 3.25z", "cm-icon cm-icon-bubble");

/** GitHub 的标（Octicons 的 mark-github，MIT）：「用 GitHub 登录」按钮上。填色，不是线条（cm-icon-fill）。 */
export const githubIcon = () =>
  icon(
    "M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z",
    "cm-icon cm-icon-fill cm-icon-github",
  );

/** 心：喜欢。点过的填满（CSS 按 aria-pressed）。 */
export const heart = () => icon("M8 13.6S2.25 10.2 2.25 6.1A2.85 2.85 0 0 1 8 4.9a2.85 2.85 0 0 1 5.75 1.2C13.75 10.2 8 13.6 8 13.6z", "cm-icon cm-icon-heart");

/** 选字菜单上的复制、搜索、复制好了（16 格的线条）。 */
export const copyIcon = () => icon("M5.75 5.75h7.5v7.5h-7.5zM10.25 5.75v-3h-7.5v7.5h3", "cm-icon cm-icon-copy");
export const searchIcon = () => icon("M7 11.75a4.75 4.75 0 1 0 0-9.5a4.75 4.75 0 0 0 0 9.5zM10.5 10.5l3.5 3.5", "cm-icon cm-icon-search");
export const checkIcon = () => icon("M3.5 8.5l3 3 6-7", "cm-icon cm-icon-check");

/** 相对 box 的矩形（box 是绝对定位的参照：.post-body）。 */
export function relRect(r: DOMRect | DOMRectReadOnly, box: DOMRect): { x: number; y: number; w: number; h: number } {
  return { x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height };
}
