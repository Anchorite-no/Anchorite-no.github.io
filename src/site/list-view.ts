// 首页两种排法（按时间 /、按文件夹 /folders/，src/components/ListSwitch.astro）：记住最后到过的是哪一种（每到一次列表
// 就记一次，不管是点切换、直接打开还是后退回来的），去列表的链接（站名、顶栏的「文章」、404 页的「回到文章列表」）
// 都去那一种。从哪种列表点进文章，回去就是那一种：身后那一条列表正是它，「身后有列表就退回去」
// （src/motion/route.ts）认得出，回到刚才的位置（来去同路）。没有 JS、本机存不了时就是按时间。只改链接，不拦点击。

import { onRoute } from "../motion/route.ts";
import { stored } from "./storage.ts";

const view = stored("anchorite:list-view");
const PATHS: Record<string, string> = { time: "/", folders: "/folders/" };

function preferred(): string {
  return PATHS[view.get() ?? ""] ?? "/";
}

/** 页面上去列表的链接（不算切换排法的那两个）指向选的那一种。 */
function apply(): void {
  const to = preferred();
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href="/"], a[href="/folders/"]')) {
    if (a.dataset.listView === undefined) a.setAttribute("href", to);
  }
}

/** 这一页是哪种列表（看切换里当前的那一个），记下来。不是列表就不动。 */
function remember(): void {
  const here = document.querySelector<HTMLAnchorElement>("main[data-swap][data-list] a[data-list-view][aria-current]");
  if (!here) return;
  // 存不了就不记，下次还是按时间。
  view.set(here.dataset.listView ?? "time");
}

export function initListView(): void {
  const update = () => {
    remember();
    apply();
  };
  update();
  onRoute(update);
}
