// 顶栏上当前栏目下面的那条线：换栏目时是同一条线滑过去。这一页属于哪一栏，看 main 上的 data-section（Site.astro）。

import { Follower } from "../motion/follow.ts";
import { onRoute } from "../motion/route.ts";

export function initNavLine(): void {
  const nav = document.querySelector<HTMLElement>("[data-nav]");
  const ul = nav?.querySelector<HTMLElement>("[data-nav-ul]");
  if (!nav || !ul) return;
  const items = [...nav.querySelectorAll<HTMLAnchorElement>("a[data-section]")];
  const line = new Follower(ul, nav);
  const current = () => {
    const section = document.querySelector<HTMLElement>("main[data-swap]")?.dataset.section;
    return items.find((a) => a.dataset.section === section) ?? items[0];
  };
  line.place(current());
  onRoute(() => {
    const now = current();
    for (const a of items) {
      if (a === now) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    }
    line.to(now);
  });
}
