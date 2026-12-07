// 一组文章（src/components/GroupList.astro）开没开：记在这一条历史里，后退、前进、刷新回来还是原样；换页时按这一程摆好。
//
// 到一页时哪几组开着（新页面放进文档之前就摆好，配对、量位置都在这之后）：
// - 这一条历史记着开着的。
// - 到的是列表、刚离开的那一篇在某一组里：那组打开。标题要飞回组里它那一行（来去同路），那一行得先露出来。
// - 在文章页的目录里点了同一组的另一篇（目录开着、在画面上）：新的一页目录也开着。目录里的各行是同一个东西，原地不动，
//   只有点的那一行飞到大标题那里，原来的大标题落回它的空位。
// - 首页两种排法（按时间、按文件夹）之间切换：旧页上开着、看得见的组，新页上也开着；按文件夹时它外面那几层文件夹
//   跟着打开（第一层文件夹是一块，一直开着，看得见就算开着的）。组里那几行是同一些东西，要滑到新位置，得先露出来。
// 从列表打开一篇时，文章页的目录收着：来读文章的，目录不压在正文上面。列表上展开的那几行随列表淡掉，没有在新页面上
// 重新出现，不算换人。

import { onArrive } from "../motion/morph.ts";
import { pageKey } from "../motion/route.ts";
import { goalOf } from "./fold.ts";

/** 记在历史里的键：开着的组的 id。 */
const KEY = "open";

const groupsIn = (root: ParentNode) => [...root.querySelectorAll<HTMLDetailsElement>("details[data-group]")];

/** 这一条历史记着哪几组开着。 */
function saved(): Set<string> {
  const v = (history.state as Record<string, unknown> | null)?.[KEY];
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
}

/** 把此刻开着（或正在开）的组记进这一条历史。 */
function save(): void {
  const main = document.querySelector("main[data-swap]");
  if (!main) return;
  const open = groupsIn(main)
    .filter(goalOf)
    .map((d) => d.dataset.group ?? "");
  history.replaceState({ ...((history.state as object | null) ?? {}), [KEY]: open }, "");
}

export function initGroups(): void {
  // 刷新、从别的网站后退回来：照这一条历史记着的摆。
  const keep = saved();
  for (const d of groupsIn(document)) if (keep.has(d.dataset.group ?? "")) d.open = true;

  onArrive((main, { leaving, old }) => {
    const keep = saved();
    const list = main.hasAttribute("data-list");
    // 目录开着、而且在画面上（用户正看着那几行）才接着开：看不见的那几行不算「已经显示着的」，
    // 读到底点「下一篇」时目录早滚上去了，下一篇照常收着。
    const head = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const shown = (d: HTMLElement) => {
      const r = d.getBoundingClientRect();
      return r.bottom > head && r.top < document.documentElement.clientHeight;
    };
    const fromList = old.hasAttribute("data-list");
    const carried = new Set(
      groupsIn(old)
        .filter((d) => (list && fromList ? true : d.dataset.where === "post") && goalOf(d) && shown(d))
        .map((d) => d.dataset.group ?? ""),
    );
    // 按文件夹的列表上第一层文件夹是一块，一直开着（src/pages/folders.astro）：看得见的那一块，切到按时间时那边同一组也开着，
    // 里面直接放着的那几篇才有地方滑过去。
    if (list && fromList) {
      for (const s of old.querySelectorAll<HTMLElement>("[data-shelf]")) if (shown(s)) carried.add(s.dataset.shelf ?? "");
    }
    for (const d of groupsIn(main)) {
      const id = d.dataset.group ?? "";
      const home = list && [...d.querySelectorAll<HTMLAnchorElement>("a[href]")].some((a) => pageKey(new URL(a.href)) === leaving);
      const keepOpen = list ? carried.has(id) || groupsIn(d).some((c) => carried.has(c.dataset.group ?? "")) : d.dataset.where === "post" && carried.has(id);
      d.open = keep.has(id) || home || keepOpen;
    }
  });

  document.addEventListener("fold", (e) => {
    if (e.target instanceof HTMLDetailsElement && e.target.dataset.group !== undefined) save();
  });
  // 换好页：这一页此刻的样子记进新的这一条（往前开的那一条原来什么都没记）。
  addEventListener("route", save);
}
