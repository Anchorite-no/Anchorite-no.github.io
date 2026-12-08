// ```stage 代码块：在文章里放一个日期舞台（src/demos/date-stage.ts）。用户要在 Typora 里编辑文章（2026-12-04），
// 所以文章是普通的 .md，舞台写成一个代码块，在 Typora、GitHub 里看源文件就是一小块「设定」，能看能改：
//
//   ```stage
//   round: 3
//   caption: 第 3 轮。文章页的日期挪到大标题上方……
//   measure: true
//   ```
//
// 一行一个设定，「名字: 值」，冒号用半角、全角都行（Typora 里打中文时容易打成全角）。
// - round：第几轮的做法，0 到 9（date-stage.ts 的 ROUNDS）。必须写。
// - caption：舞台下面那句图注。必须写。
// - measure：舞台下面写出每一程量到的帧数。默认 false。
// - quick：多一个「打开，第 5 帧就返回」。默认 false。
// - play：自己放什么，cycle（默认）或 turn（打开第 5 帧就返回）。
// - trace：轨迹默认开着；写 false 关掉。
// - compare：能切到上一轮；第 0 轮以外默认开着。
// 写错了（没有 round、round 不是 0 到 9、不认识的名字、值不对）就在原地说清楚：代码块原样留着，紧跟一句人话，
// 构建时终端里也提一句，带文件和行号（第 7 条：失败在原地说清楚）。
//
// 构建时换成舞台的 HTML（舞台的样子在 src/styles/date-stage.css，动起来的脚本由文章页加载）。没有 JS 时它就是一张
// 停在列表上的图，下面是图注。

import type { ElementContent } from "hast";
import { fromHtml } from "hast-util-from-html";
import type { Code, Nodes, Paragraph, Root } from "mdast";

/** 有几轮（round 的上限是这个减一）。和 date-stage.ts 的 ROUNDS 一样长。 */
export const ROUND_COUNT = 10;

export interface StageOptions {
  round: number;
  caption: string;
  measure: boolean;
  quick: boolean;
  play: "cycle" | "turn";
  trace: boolean;
  compare: boolean;
}

export interface StageNode {
  type: "stage";
  data: { hName: string; hProperties: Record<string, unknown>; hChildren: ElementContent[] };
}

declare module "mdast" {
  interface RootContentMap {
    stage: StageNode;
  }
  interface BlockContentMap {
    stage: StageNode;
  }
}

const YES = new Set(["true", "yes", "on", "是", "开"]);
const NO = new Set(["false", "no", "off", "否", "关"]);

/** 读代码块里的设定。成功给设定，失败给那句话。 */
export function parseStage(source: string): { options: StageOptions } | { error: string } {
  const known = ["round", "caption", "measure", "quick", "play", "trace", "compare"];
  // 没有原型的对象：「constructor」「toString」这类名字不会被当成已经写过。
  const raw: Record<string, string> = Object.create(null);
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*([A-Za-z]+)\s*[:：]\s*(.*?)\s*$/.exec(line);
    if (!m) return { error: `这个舞台没放出来：「${line.trim()}」这一行看不懂，每一行要写成「名字: 值」。` };
    const key = m[1].toLowerCase();
    // 先认名字，再查重：不认识的名字写了两次，一次就说中「不认识」。
    if (!known.includes(key)) return { error: `这个舞台没放出来：不认识「${key}」，能写的是 ${known.join("、")}。` };
    // 同一个名字写了两次：后一行会悄悄盖掉前一行，说出来。
    if (key in raw) return { error: `这个舞台没放出来：${key} 写了两次，留一行就行。` };
    raw[key] = m[2];
  }

  // 空着（「round:」后面没填）也算没写：Number("") 是 0，不拦的话会悄悄放成第 0 轮。只认纯数字。
  if (!raw.round) return { error: `这个舞台没放出来：要写 round，第几轮（0 到 ${ROUND_COUNT - 1}）。` };
  const round = /^\d+$/.test(raw.round) ? Number(raw.round) : NaN;
  if (!Number.isInteger(round) || round < 0 || round >= ROUND_COUNT) {
    return { error: `这个舞台没放出来：round 写的是「${raw.round}」，要写 0 到 ${ROUND_COUNT - 1} 之间的整数。` };
  }
  if (!raw.caption) return { error: "这个舞台没放出来：要写 caption，舞台下面那句图注。" };

  const flag = (key: string, fallback: boolean): boolean | string => {
    const v = raw[key];
    if (v === undefined || v === "") return fallback;
    const low = v.toLowerCase();
    if (YES.has(low)) return true;
    if (NO.has(low)) return false;
    return `这个舞台没放出来：${key} 写的是「${v}」，要写 true 或 false。`;
  };
  const flags = {
    measure: flag("measure", false),
    quick: flag("quick", false),
    trace: flag("trace", true),
    compare: flag("compare", round > 0),
  };
  for (const v of Object.values(flags)) if (typeof v === "string") return { error: v };
  const play = raw.play ? raw.play.toLowerCase() : "cycle";
  if (play !== "cycle" && play !== "turn") {
    return { error: `这个舞台没放出来：play 写的是「${raw.play}」，要写 cycle 或 turn。` };
  }
  return {
    options: {
      round,
      caption: raw.caption,
      measure: flags.measure as boolean,
      quick: flags.quick as boolean,
      trace: flags.trace as boolean,
      compare: (flags.compare as boolean) && round > 0,
      play,
    },
  };
}

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 舞台里的列表：一组「2026 年」，三行。 */
const YEAR = "2026 年";
const ROWS = [
  { title: "这个博客里的东西为什么这样动", md: "12 月 2 日" },
  { title: "代码和公式", md: "12 月 1 日" },
  { title: "Markdown 能写什么", md: "11 月 20 日" },
];

/**
 * 舞台的 HTML（figure 里面那一层：<date-stage> 和图注）。行和「文章」先是 disabled、不带 data-press：没有 JS 时
 * 不能聚焦、按不下去，不假装能点；有 JS 时 date-stage.ts 再接上。工具栏和量数那一块没有 JS 时藏起来（CSS）。
 */
export function stageInner(o: StageOptions): string {
  const rows = ROWS.map(
    (r) =>
      `<button type="button" class="row" data-row data-wide disabled>` +
      `<span class="home" data-home="list:title"><span class="part title" data-part="title">${esc(r.title)}</span></span>` +
      `<span class="home" data-home="list:md"><span class="part date" data-part="md">${esc(r.md)}</span></span>` +
      `</button>`,
  ).join("");
  const tools = [
    `<button type="button" class="toggle" data-auto data-press aria-pressed="true">自动播放</button>`,
    o.compare
      ? `<span class="switch" role="group" aria-label="和上一轮比">` +
        `<button type="button" data-r="${o.round - 1}" data-press aria-pressed="false">上一轮</button>` +
        `<button type="button" data-r="${o.round}" data-press aria-pressed="true">这一轮</button>` +
        `</span>`
      : "",
    `<button type="button" class="toggle" data-slow data-press aria-pressed="true">慢放 4 倍</button>`,
    o.round > 0 ? `<button type="button" class="toggle" data-trace data-press aria-pressed="${o.trace}">轨迹</button>` : "",
    o.quick ? `<button type="button" class="toggle" data-quick data-press>打开，第 5 帧就返回</button>` : "",
  ].join("");
  return (
    `<date-stage data-round="${o.round}" data-play="${o.play}">` +
    `<div class="stage" data-stage>` +
    `<div class="bar"><span class="site">Anchorite</span><button type="button" class="nav" data-back disabled>文章</button></div>` +
    `<div class="page list" data-page="list" data-on>` +
    `<p class="intro">关于界面、动效和计算机的笔记。</p>` +
    `<div class="group"><span class="home" data-home="list:year"><span class="part date" data-part="year">${YEAR}</span></span></div>` +
    `<div class="rows">${rows}</div>` +
    `</div>` +
    `<div class="page post" data-page="post" inert>` +
    `<div class="meta"><span class="home" data-home="post:year"></span><span class="home" data-home="post:md"></span></div>` +
    `<div class="ptitle"><span class="home" data-home="post:title"></span></div>` +
    `<div class="body" aria-hidden="true"><i></i><i></i><i></i></div>` +
    `</div>` +
    `<canvas class="trace" data-canvas aria-hidden="true"></canvas>` +
    `<div class="fly" data-fly></div>` +
    `</div>` +
    `<div class="tools">${tools}</div>` +
    (o.measure ? `<p class="say" data-say aria-live="polite"></p>` : "") +
    `</date-stage>` +
    `<figcaption>${esc(o.caption)}</figcaption>`
  );
}

export function remarkStage() {
  return (tree: Root, file: { path?: string }) => {
    const walk = (node: Nodes) => {
      if (!("children" in node)) return;
      const out: Nodes[] = [];
      for (const child of node.children as Nodes[]) {
        if (child.type === "code" && child.lang === "stage") {
          const got = parseStage((child as Code).value);
          if ("options" in got) {
            const hChildren = fromHtml(stageInner(got.options), { fragment: true }).children as ElementContent[];
            out.push({ type: "stage", data: { hName: "figure", hProperties: { className: ["date-demo"] }, hChildren } });
          } else {
            const where = `${file.path ?? "?"}:${child.position?.start.line ?? "?"}`;
            console.warn(`[stage] ${where} ${got.error}`);
            const note: Paragraph = {
              type: "paragraph",
              children: [{ type: "text", value: got.error }],
              data: { hProperties: { className: ["stage-failed"] } },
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
