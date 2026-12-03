import { Follower } from "../motion/follow.ts";
import { initPress } from "../motion/press.ts";
import { initRouter } from "../motion/route.ts";
import "./code-wrap.ts";
import { initFold } from "./fold.ts";
import { initGroups } from "./groups.ts";
import { initProgress } from "./progress.ts";
import { initListView } from "./list-view.ts";
import { initSeriesLine } from "./series-line.ts";
import { loadSavedFeel } from "./saved-feel.ts";

/**
 * 正文里手写的 <details>（Markdown 里的原始 HTML，构建时的插件碰不到）：标题和折叠的提示块一样，是能按的一整行
 * （按下的样子，src/motion/press.ts；展开收起的开关只浓不缩，data-flat）。要在 initPress 之前标上。
 */
function markSummaries(): void {
  for (const s of document.querySelectorAll<HTMLElement>(".prose summary:not([data-press])")) {
    s.dataset.press = "";
    s.dataset.flat = "";
  }
}

loadSavedFeel();
markSummaries();
initPress();
initRouter();
initFold();
initGroups();
initProgress();
initSeriesLine();
initListView();

// 折叠块的标题是开关：连着点几下（开、关、再开）浏览器会当成双击、三击去选字，三击选中整块，展开的内容一起变蓝。
// 在标题上连点不选字；单击照常开关，从标题拖着选字也照常。一组文章的那一行也一样。
document.addEventListener("mousedown", (e) => {
  if (e.detail > 1 && e.target instanceof Element && e.target.closest(".prose summary, details[data-group] > summary")) {
    e.preventDefault();
  }
});

// 打印时收着的也要印出来：打印前全打开，印完把刚才打开的收回去。文章页标题上面那一组的目录不算正文，照原样印。
let openedForPrint: HTMLDetailsElement[] = [];
addEventListener("beforeprint", () => {
  openedForPrint = [...document.querySelectorAll<HTMLDetailsElement>('details:not([open]):not([data-where="post"])')];
  for (const d of openedForPrint) d.open = true;
});
addEventListener("afterprint", () => {
  for (const d of openedForPrint) d.open = false;
  openedForPrint = [];
});

// 当前栏目下面的那条线：换栏目时是同一条线滑过去。这一页属于哪一栏，看 main 上的 data-section（Site.astro）。
const nav = document.querySelector<HTMLElement>("[data-nav]");
const ul = nav?.querySelector<HTMLElement>("[data-nav-ul]");
if (nav && ul) {
  const items = [...nav.querySelectorAll<HTMLAnchorElement>("a[data-section]")];
  const line = new Follower(ul, nav);
  const current = () => {
    const section = document.querySelector<HTMLElement>("main[data-swap]")?.dataset.section;
    return items.find((a) => a.dataset.section === section) ?? items[0];
  };
  line.place(current());
  addEventListener("route", () => {
    const now = current();
    for (const a of items) {
      if (a === now) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
    line.to(now);
  });
}

// 换进来的新内容里，按下的样子也要接上。
addEventListener("route", () => {
  markSummaries();
  initPress();
});
